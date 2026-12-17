import { access, mkdir, writeFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { resolveMedia, safeFilename } from '@infra/media/media.js'
import { instagramWebGraphqlUrl } from '@shared/instagram-links.js'
import type { HttpClientPort } from '@application/ports/http-client.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { isRecord } from '@utils/record.js'
import { asArray } from '@shared/utils.js'
import {
    clipMusicExtraData,
    type MusicExtraDataOptions,
    type MusicTrackInput
} from './music-extra-data.js'
import {
    asJsonRecord,
    asJsonRecords,
    boolFromStatus,
    extractItems,
    get,
    mediaIdToPk,
    post,
    postWithDefaults,
    randomUuid,
    withSessionDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

/** Dependencies for the media, live, crossposting and download helpers. */
type MediaUploadApi = PrivateApiPort & {
    readonly context: { readonly domain: string; readonly fetchImpl: HttpClientPort }
}

export interface MediaExtrasCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
}

/** Normalized cross-post destination accepted by the configure helpers. */
export interface CrosspostOptions {
    readonly config?: JsonRecord
    readonly destinationId?: string | number
    readonly destinationType?: string
    readonly validationBypass?: ReadonlyArray<string> | string | boolean
    readonly attemptId?: string
}

export interface FbCrosspostOptions extends CrosspostOptions {
    readonly audienceType?: string
    readonly xpostSurface?: string
}

/** Options for the download-by-pk helpers. */
export interface DownloadByPkOptions {
    /** When false, an existing target file is kept and returned as-is. */
    readonly overwrite?: boolean
}

/** Optional cursors accepted by the generic search-tab endpoint. */
export interface FbSearchItemOptions {
    readonly count?: number
    readonly timezoneOffset?: number
    readonly reelsPageIndex?: number
    readonly hasMoreReels?: string
    readonly reelsMaxId?: string
    readonly nextMaxId?: string
    readonly rankToken?: string
    readonly pageIndex?: number
    readonly pageToken?: string
    readonly pagingToken?: string
}

/** Device capabilities echoed by the Reel creation preflight endpoint. */
export const DEFAULT_CLIP_DEVICE_STATUS: JsonRecord = {
    hw_av1_dec: false,
    hw_vp9_dec: false,
    hw_avc_dec: false,
    '10bit_hw_av1_dec': false,
    '10bit_hw_vp9_dec': false,
    is_hlg_supported: false,
    chip_vendor: 'others',
    chip_name: 'unknown',
    core_count: 0,
    max_ghz_sum: 0,
    min_ghz_sum: 0
}

const FB_UNIFIED_CONFIG_DOC_ID = '216179630714134719310007237117'
const FB_UNIFIED_CONFIG_QUERY = 'CrosspostingUnifiedConfigsQuery'
const FB_UNIFIED_CONFIG_ROOT = 'xcxp_unified_crossposting_configs_root'
const FB_SERVICES_DOC_ID = '21631519911413744205623093060'
const FB_SERVICES_QUERY = 'FxIgConnectedServicesInfoQuery'
const FB_SERVICES_ROOT = 'fx_service_cache'
const THREADS_PROFILE_DOC_ID = '1294688273527445410149299611'
const THREADS_PROFILE_QUERY = 'LinkedBarcelonaProfileQuery'
const THREADS_PROFILE_ROOT = 'xcxp_fetch_linked_threads_profile'

const FB_SURFACES: JsonRecord[] = [
    { source_surface: 'STORY', destination_app: 'FB', destination_surface: 'STORY' },
    { source_surface: 'FEED', destination_app: 'FB', destination_surface: 'FEED' },
    { source_surface: 'REELS', destination_app: 'FB', destination_surface: 'REELS' }
]

const stringValue = (record: JsonRecord, keys: readonly string[]): string | undefined => {
    for (const key of keys) {
        const value = record[key]
        if (typeof value === 'string' && value) return value
        if (typeof value === 'number' || typeof value === 'bigint') return String(value)
    }
    return undefined
}

const stringList = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(String)
    if (typeof value !== 'string' || !value) return []
    try {
        const parsed: unknown = JSON.parse(value)
        return Array.isArray(parsed) ? parsed.map(String) : [value]
    } catch {
        return [value]
    }
}

const walkRecords = (value: unknown): JsonRecord[] => {
    if (Array.isArray(value)) return value.flatMap((item) => walkRecords(item))
    if (!isRecord(value)) return []
    return [value, ...Object.values(value).flatMap((item) => walkRecords(item))]
}

const graphQl = async (
    deps: MediaExtrasCoordinatorDependencies,
    friendlyName: string,
    variables: JsonRecord,
    docId: string,
    rootField: string
): Promise<JsonRecord> => {
    const response = await post(
        deps.api,
        '/graphql',
        {
            method: 'post',
            pretty: 'false',
            format: 'json',
            server_timestamps: 'true',
            locale: 'user',
            fb_api_req_friendly_name: friendlyName,
            enable_canonical_naming: 'true',
            enable_canonical_variable_overrides: 'true',
            enable_canonical_naming_ambiguous_type_prefixing: 'true',
            variables: JSON.stringify(variables),
            client_doc_id: docId
        },
        {
            url: instagramWebGraphqlUrl(deps.context.domain),
            signed: false,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-FB-Friendly-Name': friendlyName,
                'X-Root-Field-Name': rootField,
                'X-Client-Doc-Id': docId,
                'X-IG-App-ID': '936619743392459',
                'X-ASBD-ID': '129477',
                Priority: 'u=3, i',
                'X-FB-RMD': 'state=URL_ELIGIBLE'
            }
        }
    )
    return { ...response, status: typeof response.status === 'string' ? response.status : 'ok' }
}

const isSurfaceEligible = (record: JsonRecord, surface?: string): boolean => {
    if (!surface) return true
    for (const candidate of asJsonRecords(record.surface_to_xpost_eligibilities)) {
        const candidateSurface = stringValue(candidate, ['surface'])?.toUpperCase()
        if (candidateSurface === surface.toUpperCase() && candidate.is_eligible === false) {
            return false
        }
    }
    return true
}

const matchesSurface = (record: JsonRecord, surface?: string): boolean => {
    if (!surface) return true
    const expected = surface.toUpperCase()
    const surfaces = [record.source_surface, record.destination_surface]
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
        .map((value) => value.toUpperCase())
    if (!surfaces.length) return true
    if (surfaces.includes(expected)) return true
    return expected === 'REELS' && surfaces.includes('CLIPS')
}

const normalizeFbDestination = (record: JsonRecord, surface?: string): JsonRecord | undefined => {
    if (!matchesSurface(record, surface) || !isSurfaceEligible(record, surface)) return undefined
    const id = stringValue(record, [
        'destination_id',
        'share_to_fb_destination_id',
        'obfuscated_identity_id',
        'identity_id',
        'feed_destination_id',
        'reels_destination_id',
        'crosspost_destination_id',
        'crossposting_destination_id',
        'xpost_destination_id'
    ])
    const type = stringValue(record, [
        'destination_type',
        'share_to_fb_destination_type',
        'identity_type',
        'posting_type',
        'crosspost_destination_type',
        'crossposting_destination_type',
        'xpost_destination_type'
    ])
    const audience = stringValue(record, [
        'destination_audience_type',
        'share_to_fb_destination_audience_type',
        'reels_destination_audience_type',
        'audience_type'
    ])
    const bypassValue =
        record.share_to_facebook_validation_bypass ??
        record.reels_cross_app_share_fb_validation_check_bypass ??
        record.cross_app_share_fb_validation_check_bypass ??
        record.validation_check_bypass ??
        record.validation_bypass
    const bypass = stringList(bypassValue)

    if (!id && !type && !audience && !bypass.length) return undefined
    const destination: JsonRecord = {}
    if (id) destination.destination_id = id
    if (type) destination.destination_type = type.toUpperCase().replace(/^FB_/, '')
    if (audience) destination.destination_audience_type = audience
    if (bypass.length) destination.validation_bypass = bypass
    const destinationSurface = stringValue(record, ['destination_surface', 'source_surface'])
    if (destinationSurface) destination.destination_surface = destinationSurface.toUpperCase()
    return destination
}

const extractFbDestinations = (config: JsonRecord, surface?: string): JsonRecord[] => {
    const destinations: JsonRecord[] = []
    const seen = new Set<string>()
    for (const record of walkRecords(config)) {
        const nested = Array.isArray(record.destination_identities)
            ? asJsonRecords(record.destination_identities)
            : []
        for (const item of [...nested, record]) {
            const destination = normalizeFbDestination(item, surface)
            if (!destination || typeof destination.destination_id !== 'string') continue
            const key = `${destination.destination_id}:${String(destination.destination_type ?? '')}`
            if (seen.has(key)) continue
            seen.add(key)
            destinations.push(destination)
        }
    }
    return destinations
}

const extractThreadsDestinations = (config: JsonRecord): JsonRecord[] => {
    const destinations: JsonRecord[] = []
    const seen = new Set<string>()
    for (const record of walkRecords(config)) {
        const id = stringValue(record, [
            'destination_id',
            'strong_id__',
            'obfuscated_identity_id',
            'id'
        ])
        if (!id || seen.has(id)) continue
        seen.add(id)
        const destination: JsonRecord = { destination_id: id }
        for (const key of ['username', 'profile_pic_url']) {
            if (typeof record[key] === 'string' && record[key]) destination[key] = record[key]
        }
        destinations.push(destination)
    }
    return destinations
}

/** Media, live, cross-posting, clip, highlight and download helpers. */
export class MediaExtrasCoordinator {
    public constructor(private readonly deps: MediaExtrasCoordinatorDependencies) {}

    /** Create an RTMP live broadcast and expose the normalized stream fields. */
    public async createLivestream(title = 'Instagram Live'): Promise<JsonRecord> {
        const response = await postWithDefaults(this.deps, 'live/create/', {
            _uid: this.deps.session.userId ?? '0',
            _csrftoken: this.deps.session.token ?? '',
            preview_height: 1920,
            preview_width: 1080,
            broadcast_message: title,
            broadcast_type: 'RTMP',
            internal_only: 0
        })
        const broadcastId = response.broadcast_id
        const uploadUrl = response.upload_url
        if (broadcastId === undefined || typeof uploadUrl !== 'string') return response
        const parts = uploadUrl.split(String(broadcastId))
        if (parts.length < 2) return response
        return {
            ...response,
            broadcast_id: String(broadcastId),
            stream_server: parts[0],
            stream_key: `${String(broadcastId)}${parts.slice(1).join(String(broadcastId))}`
        }
    }

    public async startLivestream(broadcastId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `live/${String(broadcastId)}/start/`, {
                _uid: this.deps.session.userId ?? '0',
                _csrftoken: this.deps.session.token ?? '',
                should_send_notifications: 1
            })
        )
    }

    public async endLivestream(broadcastId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `live/${String(broadcastId)}/end_broadcast/`, {
                _uid: this.deps.session.userId ?? '0',
                _csrftoken: this.deps.session.token ?? ''
            })
        )
    }

    public livestreamInfo(broadcastId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `live/${String(broadcastId)}/info/`)
    }

    public async livestreamComments(
        broadcastId: string | number,
        amount?: number
    ): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `live/${String(broadcastId)}/get_comment/`)
        const comments = extractItems(response, ['comments'])
        return amount === undefined ? comments : comments.slice(0, Math.max(0, amount))
    }

    public async livestreamViewers(broadcastId: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `live/${String(broadcastId)}/get_viewer_list/`)
        return extractItems(response, ['users'])
    }

    /** Facebook connected-services cache used to discover linked identities. */
    public shareToFbConfig(): Promise<JsonRecord> {
        return graphQl(
            this.deps,
            FB_SERVICES_QUERY,
            {
                service_names: ['CROSS_POSTING_SETTING'],
                custom_partner_params: [
                    { value: 'FB', key: 'CROSSPOSTING_DESTINATION_APP' },
                    { value: '', key: 'CROSSPOSTING_SHARE_TO_SURFACE' },
                    {
                        value: 'true',
                        key: 'OVERRIDE_USER_VALIDATION_WITH_CXP_ELIGIBILITY_RULE'
                    }
                ],
                client_caller_name: 'ig_android_service_cache_crossposting_setting',
                caller_name: 'fx_product_foundation_client_FXOnline_client_cache'
            },
            FB_SERVICES_DOC_ID,
            FB_SERVICES_ROOT
        )
    }

    /** Android unified cross-posting configuration for Facebook destinations. */
    public shareToFbUnifiedConfig(
        surfaces: ReadonlyArray<JsonRecord> = FB_SURFACES
    ): Promise<JsonRecord> {
        return graphQl(
            this.deps,
            FB_UNIFIED_CONFIG_QUERY,
            { configs_request: { source_app: 'IG', crosspost_app_surface_list: surfaces } },
            FB_UNIFIED_CONFIG_DOC_ID,
            FB_UNIFIED_CONFIG_ROOT
        )
    }

    /** Resolve Facebook Feed destinations from a config or by querying both configs. */
    public async shareToFbDestinations(config?: JsonRecord): Promise<JsonRecord[]> {
        if (config !== undefined) return extractFbDestinations(config, 'FEED')
        const unified = await this.shareToFbUnifiedConfig()
        const fromUnified = extractFbDestinations(unified, 'FEED')
        if (fromUnified.length) return fromUnified
        return extractFbDestinations(await this.shareToFbConfig(), 'FEED')
    }

    /** Private GraphQL response for the Threads profile linked to this account. */
    public shareToThreadsConfig(): Promise<JsonRecord> {
        return graphQl(
            this.deps,
            THREADS_PROFILE_QUERY,
            {},
            THREADS_PROFILE_DOC_ID,
            THREADS_PROFILE_ROOT
        )
    }

    /** Resolve linked Threads profile ids from a config or from the profile query. */
    public async shareToThreadsDestinations(config?: JsonRecord): Promise<JsonRecord[]> {
        const source = config ?? (await this.shareToThreadsConfig())
        return extractThreadsDestinations(source)
    }

    /** Build feed configure fields for sharing to Facebook. */
    public async shareToFbExtraData(
        mediaId?: string | number,
        options: CrosspostOptions = {}
    ): Promise<JsonRecord> {
        const destination =
            (options.destinationId !== undefined
                ? {
                      destination_id: String(options.destinationId),
                      destination_type: options.destinationType
                  }
                : undefined) ??
            (options.config
                ? extractFbDestinations(options.config, 'FEED')[0]
                : (await this.shareToFbDestinations())[0]) ??
            {}
        const data: JsonRecord = {
            share_to_facebook: '1',
            no_token_crosspost: '1',
            attempt_id:
                options.attemptId ?? (mediaId === undefined ? randomUuid() : `media-${mediaId}`)
        }
        if (destination.destination_id) data.share_to_fb_destination_id = destination.destination_id
        const type = options.destinationType ?? destination.destination_type
        if (type) data.share_to_fb_destination_type = String(type).toUpperCase().replace(/^FB_/, '')
        const bypass = stringList(
            options.validationBypass === undefined
                ? destination.validation_bypass
                : options.validationBypass
        )
        if (bypass.length) data.share_to_facebook_validation_bypass = bypass
        return data
    }

    /** Build configure fields for sharing a post or Reel to Threads. */
    public async shareToThreadsExtraData(
        mediaId?: string | number,
        options: CrosspostOptions = {}
    ): Promise<JsonRecord> {
        const destination =
            (options.destinationId !== undefined
                ? { destination_id: String(options.destinationId) }
                : undefined) ??
            (options.config
                ? extractThreadsDestinations(options.config)[0]
                : (await this.shareToThreadsDestinations())[0]) ??
            {}
        const data: JsonRecord = {
            share_to_threads: '1',
            attempt_id:
                options.attemptId ?? (mediaId === undefined ? randomUuid() : `media-${mediaId}`)
        }
        if (destination.destination_id) {
            data.share_to_threads_destination_id = destination.destination_id
        }
        const bypass =
            options.validationBypass === undefined
                ? undefined
                : stringList(options.validationBypass)
        if (bypass && bypass.length) data.share_to_threads_validation_bypass = bypass
        return data
    }

    public clipMashupInfo(mediaPk: string | number): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'clips/get_mashup_info_for_media/', {
            _uid: this.deps.session.userId ?? '0',
            media_id: mediaIdToPk(mediaPk)
        })
    }

    public async clipSeen(
        mediaIds: ReadonlyArray<string | number>,
        blendMediaIds: ReadonlyArray<string | number> = [],
        options: { progress?: ReadonlyArray<{ mediaId: string | number; positionMs: number }> } = {}
    ): Promise<boolean> {
        const mediaPks = mediaIds.map((id) => mediaIdToPk(id))
        const blendPks = blendMediaIds.map((id) => mediaIdToPk(id))
        const data: Record<string, unknown> = {
            impressions: JSON.stringify(mediaPks),
            _uid: this.deps.session.userId ?? '0',
            _uuid: this.deps.session.uuids.uuid,
            blend_impressions: JSON.stringify(blendPks)
        }
        if (options.progress && options.progress.length) {
            const positions: Record<string, number> = {}
            for (const item of options.progress) {
                const mid = String(item.mediaId)
                const pos = Math.max(0, Math.floor(item.positionMs))
                positions[mid] = Math.min(pos, 2147483647)
            }
            const updatedAtMs = Date.now()
            data.progress_impressions = JSON.stringify(
                Object.entries(positions).map(([media_id, position_ms]) => ({
                    media_id,
                    position_ms,
                    updated_at_ms: updatedAtMs
                }))
            )
        }
        const result = await postWithDefaults(this.deps, 'clips/write_seen_state/', data)
        return result.status === 'ok'
    }

    public async clipChangeCover(
        mediaPk: string | number,
        coverPath: string | Uint8Array | ArrayBuffer
    ): Promise<boolean> {
        const data =
            typeof coverPath === 'string'
                ? await (await import('node:fs/promises')).readFile(coverPath)
                : Buffer.from(
                      coverPath instanceof ArrayBuffer
                          ? new Uint8Array(coverPath)
                          : (coverPath as Uint8Array)
                  )
        const uploadId = Date.now().toString()
        const uploadName = `${uploadId}_0_${Math.floor(Math.random() * 1_000_000_000)}`
        const { instagramRuploadUrl } = await import('@shared/instagram-links.js')
        const { generateUuid } = await import('@shared/utils.js')
        const api = this.deps.api as MediaUploadApi
        const url = instagramRuploadUrl('photo', uploadName, api.context.domain)
        const ruploadParams = {
            retry_context: '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}',
            media_type: '1',
            upload_id: uploadId,
            image_compression: JSON.stringify({
                lib_name: 'moz',
                lib_version: '3.1.m',
                quality: '80'
            })
        }
        const response = await api.context.fetchImpl(url, {
            method: 'POST',
            headers: {
                ...api.headers(url),
                'Accept-Encoding': 'gzip',
                'X-Instagram-Rupload-Params': JSON.stringify(ruploadParams),
                X_FB_PHOTO_WATERFALL_ID: generateUuid(),
                'X-Entity-Type': 'image/jpeg',
                Offset: '0',
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(data.length),
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(data.length)
            },
            body: data as unknown as BodyInit
        })
        if (!response.ok) {
            const text = await response.text().catch(() => '')
            throw new Error(
                `clipChangeCover rupload failed: ${response.status} ${text.slice(0, 256)}`
            )
        }
        const result = await postWithDefaults(this.deps, 'media/configure_to_clips_cover_image/', {
            upload_id: uploadId,
            clips_media_id: String(mediaPk)
        })
        return result.success === true || result.status === 'ok'
    }

    /** Reel creation preflight. An upload id is accepted for request correlation. */
    public clipInfoForCreation(uploadId?: string | number): Promise<JsonRecord> {
        const params: Record<string, string | number | boolean> = {
            device_status: JSON.stringify(DEFAULT_CLIP_DEVICE_STATUS)
        }
        if (uploadId !== undefined) params.upload_id = String(uploadId)
        return get(this.deps.api, 'clips/clips_info_for_creation/', params)
    }

    public async clipInterestTopics(): Promise<JsonRecord[]> {
        const response = await get(
            this.deps.api,
            'interest_nux/list_all/',
            { caller: 'INTEREST_NUX' },
            { signed: false }
        )
        return extractItems(response, ['sub_interests'])
    }

    public async clipTrialEligible(): Promise<boolean> {
        const response = await this.clipInfoForCreation()
        return asJsonRecord(response.trial_config).is_enabled === true
    }

    public clipShareToFbConfig(
        deviceStatus: JsonRecord = DEFAULT_CLIP_DEVICE_STATUS
    ): Promise<JsonRecord> {
        return get(this.deps.api, 'clips/user/share_to_fb_config/', {
            device_status: JSON.stringify(deviceStatus)
        })
    }

    public clipShareToFbUnifiedConfig(
        surfaces: ReadonlyArray<JsonRecord> = FB_SURFACES
    ): Promise<JsonRecord> {
        return this.shareToFbUnifiedConfig(surfaces)
    }

    public async clipShareToFbUnifiedDestination(config?: JsonRecord): Promise<JsonRecord> {
        const configs: JsonRecord[] = []
        if (config !== undefined) {
            configs.push(config)
        } else {
            configs.push(await this.clipShareToFbUnifiedConfig())
            configs.push(
                await this.clipShareToFbUnifiedConfig([
                    { source_surface: 'REELS', destination_app: 'FB', destination_surface: 'REELS' }
                ])
            )
            configs.push(await this.shareToFbConfig())
        }
        for (const source of configs) {
            const destination = extractFbDestinations(source, 'REELS')[0]
            if (destination) return destination
        }
        throw new Error('Facebook Reel unified config has no confirmed destination')
    }

    public async clipShareToFbDestination(config?: JsonRecord): Promise<JsonRecord> {
        const source = config ?? (await this.clipShareToFbConfig())
        if (source.enabled === false || source.is_account_linked === false) {
            throw new Error('Facebook Reel sharing is not enabled or no Facebook account is linked')
        }
        const destination =
            extractFbDestinations(source, 'REELS')[0] ??
            (await this.clipShareToFbUnifiedDestination().catch(() => undefined))
        if (!destination) throw new Error('Facebook Reel sharing configuration has no destination')
        return destination
    }

    /** Build Reel configure fields for Facebook cross-posting. */
    public async clipShareToFbExtraData(
        mediaId?: string | number,
        options: FbCrosspostOptions = {}
    ): Promise<JsonRecord> {
        const destination =
            (options.destinationId !== undefined
                ? {
                      destination_id: String(options.destinationId),
                      destination_type: options.destinationType
                  }
                : undefined) ??
            (options.config
                ? extractFbDestinations(options.config, 'REELS')[0]
                : await this.clipShareToFbDestination().catch(() => undefined)) ??
            {}
        const data: JsonRecord = {
            share_to_facebook: '1',
            is_reel_shared_to_fb: true,
            share_to_facebook_reels: true,
            cross_app_share_type: '2',
            xpost_surface: options.xpostSurface ?? 'IG_REELS_COMPOSER',
            no_token_crosspost: '1',
            attempt_id:
                options.attemptId ?? (mediaId === undefined ? randomUuid() : `media-${mediaId}`)
        }
        if (destination.destination_id) data.share_to_fb_destination_id = destination.destination_id
        const type = options.destinationType ?? destination.destination_type
        if (type) data.share_to_fb_destination_type = String(type).toUpperCase().replace(/^FB_/, '')
        const audience = options.audienceType ?? destination.destination_audience_type
        if (audience) data.share_to_fb_destination_audience_type = audience
        const bypass = stringList(
            options.validationBypass === undefined
                ? destination.validation_bypass
                : options.validationBypass
        )
        if (bypass.length) {
            data.share_to_facebook_validation_bypass = JSON.stringify(bypass)
        }
        return data
    }

    private editHighlight(highlightPk: string | number, data: JsonRecord): Promise<JsonRecord> {
        return postWithDefaults(
            this.deps,
            `highlights/highlight:${String(highlightPk)}/edit_reel/`,
            {
                source: 'self_profile',
                supported_capabilities_new: JSON.stringify([
                    {
                        value: '119.0,120.0,121.0,122.0,123.0,124.0,125.0,126.0,127.0,128.0',
                        name: 'SUPPORTED_SDK_VERSIONS'
                    },
                    { value: '14', name: 'FACE_TRACKER_VERSION' },
                    { value: 'ETC2_COMPRESSION', name: 'COMPRESSION' },
                    { value: 'gyroscope_enabled', name: 'gyroscope' }
                ]),
                ...data
            }
        )
    }

    public async highlightChangeTitle(
        highlightPk: string | number,
        title: string
    ): Promise<JsonRecord> {
        const response = await this.editHighlight(highlightPk, { title })
        return asJsonRecord(response.reel ?? response)
    }

    public async highlightChangeCover(
        highlightPk: string | number,
        mediaId: string | number
    ): Promise<JsonRecord> {
        const response = await this.editHighlight(highlightPk, {
            cover: JSON.stringify({
                media_id: String(mediaId),
                crop_rect: '[0.0,0.0,1.0,1.0]'
            })
        })
        return asJsonRecord(response.reel ?? response)
    }

    public async highlightAddStories(
        highlightPk: string | number,
        mediaIds: ReadonlyArray<string | number>
    ): Promise<JsonRecord> {
        const response = await this.editHighlight(highlightPk, {
            added_media_ids: JSON.stringify(mediaIds.map(String))
        })
        return asJsonRecord(response.reel ?? response)
    }

    public async highlightRemoveStories(
        highlightPk: string | number,
        mediaIds: ReadonlyArray<string | number>
    ): Promise<JsonRecord> {
        const response = await this.editHighlight(highlightPk, {
            removed_media_ids: JSON.stringify(mediaIds.map(String))
        })
        return asJsonRecord(response.reel ?? response)
    }

    /** Read the reel linked to a media item, or link a target reel explicitly. */
    public linkReel(mediaPk: string | number): Promise<JsonRecord>
    public linkReel(
        mediaPk: string | number,
        targetMediaId: string | number,
        linkName?: string
    ): Promise<boolean>
    public async linkReel(
        mediaPk: string | number,
        targetMediaId?: string | number,
        linkName = 'Watch Next'
    ): Promise<JsonRecord | boolean> {
        const pk = mediaIdToPk(mediaPk)
        if (targetMediaId !== undefined) {
            return boolFromStatus(
                await postWithDefaults(this.deps, `media/${pk}/edit_media/`, {
                    linked_media_info: JSON.stringify({
                        media_id: String(targetMediaId),
                        link_name: linkName
                    })
                })
            )
        }
        const response = await get(this.deps.api, `media/${pk}/info/`)
        const media = extractItems(response)[0] ?? response
        return asJsonRecord(media.linked_media_info ?? media)
    }

    public async mediaUser(mediaPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, `media/${mediaIdToPk(mediaPk)}/info/`)
        const media = extractItems(response)[0] ?? response
        return asJsonRecord(media.user)
    }

    /**
     * Link a target reel ("Watch Next") from a media item; dedicated name
     * for the two-argument form of {@link linkReel}.
     */
    public mediaLinkReel(
        mediaId: string | number,
        targetMediaId: string | number,
        linkName = 'Watch Next'
    ): Promise<boolean> {
        return this.linkReel(mediaId, targetMediaId, linkName)
    }

    /**
     * Build the `extra_data` payload that attaches a music track to a clip
     * upload. Pure builder; see `music-extra-data.ts` for the shape.
     */
    public clipMusicExtraData(
        track: MusicTrackInput,
        options: MusicExtraDataOptions = {}
    ): JsonRecord {
        return clipMusicExtraData(track, options)
    }

    public async pinnedMedias(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        const response = await get(
            this.deps.api,
            `feed/user/${String(userId)}/`,
            {
                exclude_comment: 'true',
                only_fetch_first_carousel_media: 'false'
            },
            {
                headers: {
                    'X-IG-Nav-Chain':
                        'MainFeedFragment:feed_timeline:12:main_home::,UserDetailFragment:profile:13:button::'
                }
            }
        )
        const pinned = extractItems(response).filter((item) => {
            const ids = Array.isArray(item.timeline_pinned_user_ids)
                ? item.timeline_pinned_user_ids.map(String)
                : []
            return ids.includes(String(userId))
        })
        return amount === undefined ? pinned : pinned.slice(0, Math.max(0, amount))
    }

    public async templateMedia(templateId: string | number, amount?: number): Promise<JsonRecord> {
        const response = await postWithDefaults(this.deps, 'clips/template/', {
            should_show_friends_media_at_top: 'false',
            template_clips_media_id: String(templateId)
        })
        if (amount === undefined) return response
        return {
            ...response,
            clips: extractItems(response, ['clips', 'items']).slice(0, Math.max(0, amount))
        }
    }

    public refreshVideoResources(
        videoPk: string | number,
        allLanguageVariants = false
    ): Promise<JsonRecord> {
        return get(this.deps.api, `video/refresh_resources/${mediaIdToPk(videoPk)}/`, {
            should_fetch_all_language_variants: String(allLanguageVariants).toLowerCase()
        })
    }

    private async saveUrl(
        url: string,
        folder?: string,
        filename?: string,
        overwrite = true
    ): Promise<string> {
        const name = safeFilename(filename ?? 'media.bin')
        const target = folder ? join(folder, name) : name
        if (!overwrite && filename) {
            try {
                await access(target)
                return target
            } catch {
                // Target does not exist yet; download below.
            }
        }
        const resolved = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        const finalName = basename(safeFilename(filename ?? resolved.filename ?? 'media.bin'))
        if (!finalName || finalName === '.' || finalName === '..') {
            throw new Error('Invalid download filename')
        }
        const finalTarget = folder ? join(folder, finalName) : finalName
        if (folder) {
            await mkdir(folder, { recursive: true })
            const root = resolve(folder)
            if (!resolve(finalTarget).startsWith(root + sep)) {
                throw new Error('Invalid download filename')
            }
        }
        await writeFile(finalTarget, resolved.data)
        return finalTarget
    }

    public photoDownloadByUrl(url: string, folder?: string): Promise<string> {
        return this.saveUrl(url, folder)
    }

    public videoDownloadByUrl(url: string, folder?: string): Promise<string> {
        return this.saveUrl(url, folder)
    }

    public clipDownloadByUrl(url: string, filename = '', folder = ''): Promise<string> {
        return this.saveUrl(url, folder, filename || undefined)
    }

    private async mediaInfoByPk(mediaPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, `media/${mediaIdToPk(mediaPk)}/info/`)
        const media = extractItems(response)[0] ?? response
        if (Object.keys(media).length === 0) {
            throw new Error(`Media not found: ${mediaIdToPk(mediaPk)}`)
        }
        return media
    }

    private static bestVersionUrl(versions: unknown): string | undefined {
        const records = asArray(versions).map((item) => asJsonRecord(item))
        records.sort(
            (a, b) =>
                Number(b.width ?? 0) * Number(b.height ?? 0) -
                Number(a.width ?? 0) * Number(a.height ?? 0)
        )
        for (const record of records) {
            if (typeof record.url === 'string' && record.url) return record.url
        }
        return undefined
    }

    private static photoUrl(media: JsonRecord): string | undefined {
        if (typeof media.thumbnail_url === 'string' && media.thumbnail_url) {
            return media.thumbnail_url
        }
        return MediaExtrasCoordinator.bestVersionUrl(asJsonRecord(media.image_versions2).candidates)
    }

    private static videoUrl(media: JsonRecord): string | undefined {
        if (typeof media.video_url === 'string' && media.video_url) return media.video_url
        return MediaExtrasCoordinator.bestVersionUrl(media.video_versions)
    }

    private static downloadFilename(media: JsonRecord, pk: string, url: string): string {
        const username = asJsonRecord(media.user).username
        const base = typeof username === 'string' && username ? `${username}_${pk}` : pk
        const extension = /\.([A-Za-z0-9]+)(?:\?|$)/.exec(new URL(url).pathname)?.[1]
        return extension ? `${base}.${extension}` : base
    }

    /**
     * Download a photo by media pk into `folder` as `{username}_{pk}.jpg`
     * (extension taken from the media URL). Throws when the media is not a
     * photo or has no image URL.
     */
    public async photoDownload(
        mediaPk: string | number,
        folder = '',
        options: DownloadByPkOptions = {}
    ): Promise<string> {
        const pk = mediaIdToPk(mediaPk)
        const media = await this.mediaInfoByPk(pk)
        if (Number(media.media_type) !== 1) throw new Error('Must be a photo')
        const url = MediaExtrasCoordinator.photoUrl(media)
        if (!url) throw new Error('Photo thumbnail URL is empty')
        return this.saveUrl(
            url,
            folder || undefined,
            MediaExtrasCoordinator.downloadFilename(media, pk, url),
            options.overwrite ?? true
        )
    }

    /**
     * Download a video by media pk into `folder` as `{username}_{pk}.mp4`
     * (extension taken from the media URL). Throws when the media is not a
     * video or has no video URL.
     */
    public async videoDownload(
        mediaPk: string | number,
        folder = '',
        options: DownloadByPkOptions = {}
    ): Promise<string> {
        const pk = mediaIdToPk(mediaPk)
        const media = await this.mediaInfoByPk(pk)
        if (Number(media.media_type) !== 2) throw new Error('Must be a video')
        const url = MediaExtrasCoordinator.videoUrl(media)
        if (!url) throw new Error('Video URL is empty')
        return this.saveUrl(
            url,
            folder || undefined,
            MediaExtrasCoordinator.downloadFilename(media, pk, url),
            options.overwrite ?? true
        )
    }

    /** Download a clip (reel) by media pk; same route as {@link videoDownload}. */
    public clipDownload(
        mediaPk: string | number,
        folder = '',
        options: DownloadByPkOptions = {}
    ): Promise<string> {
        return this.videoDownload(mediaPk, folder, options)
    }

    /** Download an IGTV video by media pk; same route as {@link videoDownload}. */
    public igtvDownload(
        mediaPk: string | number,
        folder = '',
        options: DownloadByPkOptions = {}
    ): Promise<string> {
        return this.videoDownload(mediaPk, folder, options)
    }

    /**
     * Download every album (carousel) resource by media pk into `folder`,
     * named `{username}_{resourcePk}` with the URL extension.
     */
    public async albumDownload(
        mediaPk: string | number,
        folder = '',
        options: DownloadByPkOptions = {}
    ): Promise<string[]> {
        const media = await this.mediaInfoByPk(mediaPk)
        if (Number(media.media_type) !== 8) throw new Error('Must be an album')
        const resources = extractItems(media, ['resources', 'carousel_media'])
        if (!resources.length) throw new Error('Media is not an album')
        const paths: string[] = []
        for (const resource of resources) {
            const type = Number(resource.media_type)
            const url =
                type === 2
                    ? MediaExtrasCoordinator.videoUrl(resource)
                    : type === 1
                      ? MediaExtrasCoordinator.photoUrl(resource)
                      : undefined
            if (!url) {
                throw new Error(`Unknown album resource media type: ${String(resource.media_type)}`)
            }
            const resourcePk = mediaIdToPk(String(resource.pk ?? resource.id ?? ''))
            const owner = Object.keys(asJsonRecord(resource.user)).length
                ? resource
                : { ...resource, user: media.user }
            paths.push(
                await this.saveUrl(
                    url,
                    folder || undefined,
                    MediaExtrasCoordinator.downloadFilename(owner, resourcePk, url),
                    options.overwrite ?? true
                )
            )
        }
        return paths
    }

    public async albumDownloadByUrls(
        urls: ReadonlyArray<string>,
        folder?: string
    ): Promise<string[]> {
        const paths: string[] = []
        for (const url of urls) {
            const extension = new URL(url).pathname.toLowerCase()
            if (/\.(jpe?g|png|webp|heic)$/.test(extension)) {
                paths.push(await this.photoDownloadByUrl(url, folder))
            } else if (/\.(mp4|mov|m4v)$/.test(extension)) {
                paths.push(await this.videoDownloadByUrl(url, folder))
            } else {
                throw new Error(`Unsupported album media format: ${url}`)
            }
        }
        return paths
    }

    public async albumDownloadOrigin(mediaPk: string | number, folder?: string): Promise<string[]> {
        const response = await get(this.deps.api, `media/${mediaIdToPk(mediaPk)}/info/`)
        const media = extractItems(response)[0] ?? response
        const resources = extractItems(media, ['resources', 'carousel_media'])
        if (!resources.length) throw new Error('Media is not an album')
        const paths: string[] = []
        for (const resource of resources) {
            const url =
                resource.media_type === 2 || resource.media_type === '2'
                    ? MediaExtrasCoordinator.videoUrl(resource)
                    : MediaExtrasCoordinator.photoUrl(resource)
            if (!url) {
                throw new Error('Album resource has no downloadable URL')
            }
            paths.push(await this.saveUrl(url, folder))
        }
        return paths
    }

    public trackDownloadByUrl(url: string, folder?: string): Promise<string> {
        return this.saveUrl(url, folder)
    }

    public async musicBookmarked(amount?: number): Promise<JsonRecord> {
        const response = await post(
            this.deps.api,
            'music/playlist/bookmarked/',
            withSessionDefaults(this.deps.session),
            { signed: false }
        )
        if (amount === undefined) return response
        return { ...response, items: asJsonRecords(response.items).slice(0, Math.max(0, amount)) }
    }

    /**
     * Bookmark (save) or unbookmark a music track by audio asset id
     * (`music/bookmark_music/`). Returns whether the server confirmed.
     */
    public async bookmarkMusic(audioAssetId: string | number, revert = false): Promise<boolean> {
        const response = await postWithDefaults(this.deps, 'music/bookmark_music/', {
            _uid: String(this.deps.session.userId ?? ''),
            audio_asset_id: String(audioAssetId),
            is_bookmarked: revert ? '0' : '1'
        })
        return boolFromStatus(response)
    }

    /** Remove a music bookmark; alias for `bookmarkMusic(id, true)`. */
    public unbookmarkMusic(audioAssetId: string | number): Promise<boolean> {
        return this.bookmarkMusic(audioAssetId, true)
    }

    public async verifyOriginalAudioTitle(title: string): Promise<boolean> {
        const response = await post(
            this.deps.api,
            'music/verify_original_audio_title/',
            { _uuid: this.deps.session.uuids.uuid, original_audio_name: title },
            { signed: false }
        )
        return response.is_valid === true
    }

    public async fbsearchPlaces(query: string, lat = 40.74, lng = -73.94): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'fbsearch/places/', {
            search_surface: 'places_search_page',
            timezone_offset: this.deps.context.timezoneOffset,
            lat,
            lng,
            count: 30,
            query
        })
        return extractItems(response).map((item) => asJsonRecord(item.location))
    }

    public async fbsearchTopsearchFlat(query: string): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'fbsearch/topsearch_flat/', {
            search_surface: 'top_search_page',
            timezone_offset: this.deps.context.timezoneOffset,
            count: 30,
            query
        })
        return asJsonRecords(response.list)
    }

    public async fbsearchSuggestedProfiles(userId: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'fbsearch/accounts_recs/', {
            target_user_id: String(userId),
            include_friendship_status: 'true'
        })
        return asJsonRecords(response.users)
    }

    public fbsearchItem(
        itemId: string,
        searchSurface: string,
        query: string,
        options: FbSearchItemOptions = {}
    ): Promise<JsonRecord> {
        const params: Record<string, string | number> = {
            search_surface: searchSurface,
            query,
            ...((options.timezoneOffset ?? this.deps.context.timezoneOffset) !== 0
                ? { timezone_offset: options.timezoneOffset ?? this.deps.context.timezoneOffset }
                : {}),
            ...((options.count ?? 30) ? { count: options.count ?? 30 } : {}),
            ...(options.reelsPageIndex !== undefined
                ? { reels_page_index: options.reelsPageIndex }
                : {}),
            ...(options.hasMoreReels ? { has_more_reels: options.hasMoreReels } : {}),
            ...(options.reelsMaxId ? { reels_max_id: options.reelsMaxId } : {}),
            ...(options.nextMaxId ? { next_max_id: options.nextMaxId } : {}),
            ...(options.rankToken ? { rank_token: options.rankToken } : {}),
            ...(options.pageIndex !== undefined ? { page_index: options.pageIndex } : {}),
            ...(options.pageToken ? { page_token: options.pageToken } : {}),
            ...(options.pagingToken ? { paging_token: options.pagingToken } : {})
        }
        return get(this.deps.api, `fbsearch/${itemId}/`, params)
    }

    public fbsearchKeywordTypeahead(query: string, count = 30): Promise<JsonRecord> {
        const params: Record<string, string | number> = {
            search_surface: 'typeahead_search_page',
            query,
            context: 'blended'
        }
        if (this.deps.context.timezoneOffset) {
            params.timezone_offset = this.deps.context.timezoneOffset
        }
        if (count) params.count = count
        return get(this.deps.api, 'fbsearch/keyword_typeahead/', params)
    }

    public async fbsearchRecent(): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'fbsearch/recent_searches/')
        return asJsonRecords(response.recent)
    }

    public fbsearchAccountsV2(query: string, pageToken?: string): Promise<JsonRecord> {
        const params: Record<string, string | number> = {
            search_surface: 'account_serp',
            timezone_offset: this.deps.context.timezoneOffset,
            query
        }
        if (pageToken) params.page_token = pageToken
        return get(this.deps.api, 'fbsearch/account_serp/', params)
    }

    public fbsearchReelsV2(
        query: string,
        reelsMaxId?: string,
        rankToken?: string
    ): Promise<JsonRecord> {
        const params: Record<string, string | number> = {
            search_surface: 'clips_search_page',
            timezone_offset: this.deps.context.timezoneOffset,
            query
        }
        if (reelsMaxId) params.reels_max_id = reelsMaxId
        if (rankToken) params.rank_token = rankToken
        return get(this.deps.api, 'fbsearch/reels_serp/', params)
    }

    public fbsearchTopsearchV2(
        query: string,
        nextMaxId?: string,
        reelsMaxId?: string,
        rankToken?: string
    ): Promise<JsonRecord> {
        const params: Record<string, string | number> = {
            search_surface: 'top_serp',
            timezone_offset: this.deps.context.timezoneOffset,
            query
        }
        if (nextMaxId) params.next_max_id = nextMaxId
        if (reelsMaxId) params.reels_max_id = reelsMaxId
        if (rankToken) params.rank_token = rankToken
        return get(this.deps.api, 'fbsearch/top_serp/', params)
    }
}
