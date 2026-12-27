import { randomUUID } from 'node:crypto'
import type { InstantFeed, InstantHistory, InstantPublishResult } from '@domain/types/instants.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import { compactJson } from '@utils/json.js'
import { parseImageDimensions, resolveMedia, type MediaSource } from '@infra/media/media.js'
import {
    INSTAGRAM_WEB_HOST,
    instagramRuploadUrl,
    instagramWebGraphqlUrl
} from '@shared/instagram-links.js'
import { post, type ContentCoordinatorDependencies, type JsonRecord } from './content-shared.js'

export interface InstantsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
    readonly context: RequestContext
}

export interface InstantSendOptions {
    readonly audience?: string
    readonly uploadId?: string
    readonly signal?: AbortSignal
}

const QUICKSNAP_HISTORY_CLIENT_DOC_ID = '202528380816979569862257718136'
const QUICKSNAP_FEED_FRIENDLY_NAME = 'IGQuickSnapGetQuickSnapsQuery'
// Persisted doc ids are version-dependent: web-verified first, then the
// Moonshot iOS bundle id. A missing feed root tries the next candidate.
const QUICKSNAP_FEED_CLIENT_DOC_IDS = [
    '13779138904809319315782061537',
    '13779138909820036502671334714'
]
// The active feed only returns items under the Instants/Moonshot app id;
// the regular app id answers 200 with an empty feed.
const QUICKSNAP_APP_ID = '124024574287414'
const QUICKSNAP_HISTORY_FRIENDLY_NAME = 'IGQuickSnapGetHistoryPaginatedQuery'
const QUICKSNAP_CLIENT_ENDPOINT = 'InsightsHostImpl:quick_snap_audience_picker'
const QUICKSNAP_GRAPHQL_DOMAIN = INSTAGRAM_WEB_HOST
const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded; charset=UTF-8'

const quickSnapNavChain = (): string => {
    const timestamp = Date.now() / 1000
    return [
        `DirectInboxFragment:direct_inbox:2:main_direct:${(timestamp - 55).toFixed(3)}:::${(timestamp - 55).toFixed(3)}`,
        `QuickSnapUnifiedFragment:quicksnap_unified_fragment:3:button:${(timestamp - 20).toFixed(3)}:::${(timestamp - 20).toFixed(3)}`,
        `ConstAnalyticsModule:quick_snap_camera:4:button:${(timestamp - 19).toFixed(3)}:::${(timestamp - 19).toFixed(3)}`,
        `${QUICKSNAP_CLIENT_ENDPOINT}:6:button:${(timestamp - 5).toFixed(3)}:::${(timestamp - 5).toFixed(3)}`
    ].join(',')
}

const extractFeed = (result: JsonRecord): JsonRecord | null => {
    // Canonical naming aliases the root field, e.g.
    // `1$xdt_get_quick_snaps(request:$request)`.
    for (const [key, value] of Object.entries(asRecord(result.data))) {
        if (!key.includes('xdt_get_quick_snaps')) continue
        const feed = asRecord(value)
        if (Array.isArray(feed.items_ordered_by_time)) return feed
    }
    return null
}

const extractHistory = (result: JsonRecord): JsonRecord => {
    const viewer = asRecord(asRecord(result.data).viewer)
    for (const [key, value] of Object.entries(viewer)) {
        if (
            key.includes('quick_snap_paginated_history') &&
            value &&
            typeof value === 'object' &&
            !Array.isArray(value)
        ) {
            return value as JsonRecord
        }
    }
    throw new Error('Failed to retrieve Instants/QuickSnap history')
}

/** Extract the published media id from an Instants configure response. */
export const instantMediaId = (result: InstantPublishResult): string | undefined => {
    for (const post of asArray(result.posts).map(asRecord)) {
        for (const id of asArray(post.media_ids)) {
            if (typeof id === 'string' && id) return id
        }
        const id = post.media_id ?? post.id
        if (typeof id === 'string' && id) return id
    }
    for (const media of asArray(result.medias).map(asRecord)) {
        const node = asRecord(media.media_dict ?? media)
        const id = node.id ?? media.id
        if (typeof id === 'string' && id) return id
    }
    return undefined
}

/** Experimental Instants (QuickSnaps) helpers. Instagram rollout/private API may change. */
export class InstantsCoordinator {
    public constructor(private readonly deps: InstantsCoordinatorDependencies) {}

    public async history(amount = 20, endCursor?: string): Promise<InstantHistory> {
        const variables: JsonRecord = { first: amount }
        if (endCursor) variables.after = endCursor
        const result = await post(
            this.deps.api,
            'graphql/query',
            {
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: QUICKSNAP_HISTORY_FRIENDLY_NAME,
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                purpose: 'fetch',
                variables: compactJson(variables),
                client_doc_id: QUICKSNAP_HISTORY_CLIENT_DOC_ID
            },
            {
                url: instagramWebGraphqlUrl(QUICKSNAP_GRAPHQL_DOMAIN),
                signed: false,
                headers: {
                    'Content-Type': FORM_CONTENT_TYPE,
                    Host: QUICKSNAP_GRAPHQL_DOMAIN,
                    'X-FB-Friendly-Name': QUICKSNAP_HISTORY_FRIENDLY_NAME,
                    'X-Client-Doc-Id': QUICKSNAP_HISTORY_CLIENT_DOC_ID
                }
            }
        )
        return extractHistory(result)
    }

    /**
     * Active Instants from friends (`xdt_get_quick_snaps`), newest first.
     * This is the received surface: `history()` is only the viewer's own
     * archive and Direct threads only carry mentions/raven items. Fetching
     * the feed does not mark anything seen.
     */
    public async feed(): Promise<InstantFeed> {
        let lastError: unknown = null
        for (const clientDocId of QUICKSNAP_FEED_CLIENT_DOC_IDS) {
            try {
                const result = await post(
                    this.deps.api,
                    'graphql/query',
                    {
                        method: 'post',
                        pretty: 'false',
                        format: 'json',
                        server_timestamps: 'true',
                        locale: 'user',
                        fb_api_req_friendly_name: QUICKSNAP_FEED_FRIENDLY_NAME,
                        enable_canonical_naming: 'true',
                        enable_canonical_variable_overrides: 'true',
                        enable_canonical_naming_ambiguous_type_prefixing: 'true',
                        purpose: 'fetch',
                        variables: compactJson({ request: {} }),
                        client_doc_id: clientDocId
                    },
                    {
                        url: instagramWebGraphqlUrl(QUICKSNAP_GRAPHQL_DOMAIN),
                        signed: false,
                        headers: {
                            'Content-Type': FORM_CONTENT_TYPE,
                            Host: QUICKSNAP_GRAPHQL_DOMAIN,
                            'X-FB-Friendly-Name': QUICKSNAP_FEED_FRIENDLY_NAME,
                            'X-Client-Doc-Id': clientDocId,
                            'X-IG-App-ID': QUICKSNAP_APP_ID
                        }
                    }
                )
                const feed = extractFeed(result)
                if (feed) return feed
                // Shape only, never values: which keys came back tells a
                // stale doc id (errors) from an empty/gated feed (data).
                const dataKeys = Object.keys(asRecord(result.data)).join(',')
                const errorCount = asArray(result.errors).length
                lastError = new Error(
                    `Failed to retrieve Instants/QuickSnap feed (data:${dataKeys || '-'} errors:${errorCount})`
                )
            } catch (error) {
                lastError = error
            }
        }
        throw lastError instanceof Error
            ? lastError
            : new Error('Failed to retrieve Instants/QuickSnap feed')
    }

    public async send(
        source: MediaSource,
        options: InstantSendOptions = {}
    ): Promise<InstantPublishResult> {
        const media = await resolveMedia(source, this.deps.context.fetchImpl)
        if (!media.mimeType.startsWith('image/')) {
            throw new TypeError('Instants/QuickSnaps currently support image sources only')
        }
        const dimensions = parseImageDimensions(media.data)
        if (!dimensions) {
            throw new TypeError(
                'Instants/QuickSnaps require a JPEG, PNG, WebP or GIF image with readable dimensions'
            )
        }
        const uploadId = options.uploadId ?? String(Date.now())
        const uploadName = `${uploadId}_0_${Math.floor(1000000000 + Math.random() * 8999999999)}`
        const url = instagramRuploadUrl('photo', uploadName, this.deps.context.domain)
        const ruploadParams = {
            retry_context: '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}',
            media_type: '1',
            upload_id: uploadId,
            image_compression: compactJson({ lib_name: 'moz', lib_version: '3.1.m', quality: '80' })
        }
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers: {
                ...this.deps.api.headers(url),
                'Accept-Encoding': 'gzip',
                'X-Instagram-Rupload-Params': compactJson(ruploadParams),
                X_FB_PHOTO_WATERFALL_ID: randomUUID(),
                'X-Entity-Type': media.mimeType,
                Offset: '0',
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(media.data.length),
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(media.data.length)
            },
            body: media.data as unknown as BodyInit,
            signal: options.signal
        })
        if (!response.ok) {
            const text = await response.text().catch(() => '')
            throw new Error(
                `Instants/QuickSnap upload failed: ${response.status} ${text.slice(0, 300)}`
            )
        }

        const navChain = quickSnapNavChain()
        return post(
            this.deps.api,
            'media/configure_to_quick_snap/',
            {
                original_height: String(dimensions.height),
                original_width: String(dimensions.width),
                include_e2ee_mentioned_user_list: '1',
                hide_from_profile_grid: 'false',
                timezone_offset: String(this.deps.context.timezoneOffset),
                source_type: '3',
                _uid: String(this.deps.session.userId ?? '0'),
                async_publish: '1',
                device_id: this.deps.context.uuids.androidDeviceId,
                _uuid: this.deps.session.uuids.uuid,
                nav_chain: navChain,
                audience: options.audience ?? 'mutual_followers',
                upload_id: uploadId,
                bottom_camera_dial_selected: '11',
                publish_id: '1',
                product_type: 'quick_snap',
                device: {
                    manufacturer: this.deps.session.deviceSettings.manufacturer,
                    model: this.deps.session.deviceSettings.model,
                    android_version: this.deps.session.deviceSettings.androidVersion,
                    android_release: this.deps.session.deviceSettings.androidRelease
                },
                quick_snap_data: {}
            },
            {
                headers: {
                    'X-IG-Client-Endpoint': QUICKSNAP_CLIENT_ENDPOINT,
                    'X-IG-Nav-Chain': navChain
                },
                signal: options.signal
            }
        )
    }

    public async delete(mediaId: string | number): Promise<boolean> {
        const id = String(mediaId)
        const result = await post(this.deps.api, `media/${id}/soft_delete/`, {
            media_id: id,
            _uuid: this.deps.session.uuids.uuid
        })
        return result.did_delete === true
    }
}
