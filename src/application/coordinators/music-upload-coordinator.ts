import { randomBytes, randomUUID } from 'node:crypto'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import {
    parseImageDimensions,
    parseMp4CoverArt,
    parseMp4Metadata,
    resolveMedia,
    validateCoverImage,
    type MediaSource
} from '@infra/media/media.js'
import {
    devicePayload,
    publishFields,
    serializeLocation,
    type PublishOptions
} from './content-shared.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { isRecord } from '@utils/record.js'

/** Dependencies used by the music-aware upload helpers. */
export interface MusicUploadCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
}

/** Normalized music track fields used by the configure payloads. */
export interface MusicTrack {
    readonly id?: string | number
    readonly audio_asset_id?: string | number
    readonly audio_cluster_id?: string | number
    readonly music_canonical_id?: string | number
    readonly title?: string
    readonly track_name?: string
    readonly display_artist?: string
    readonly artist_name?: string
    readonly alacorn_session_id?: string
    readonly highlight_start_times_in_ms?: ReadonlyArray<string | number>
    readonly [key: string]: unknown
}

/** A decoded track, or a source that resolves to serialized track metadata. */
export type MusicTrackSource = MusicTrack | MediaSource

/** A person tag in the usual normalized form. */
export interface MusicUsertag {
    readonly userId: string | number
    readonly x: number
    readonly y: number
}

/** Options accepted by the music upload helpers. */
export interface MusicUploadExtra extends PublishOptions {
    readonly caption?: string
    readonly uploadId?: string
    readonly usertags?: ReadonlyArray<MusicUsertag>
    readonly location?: Record<string, unknown>
    readonly hideFromFeed?: boolean
    readonly extraData?: Record<string, unknown>
    readonly width?: number
    readonly height?: number
    readonly duration?: number
    readonly startTimeMs?: number
    readonly overlapDurationMs?: number
    readonly browseSessionId?: string
    readonly alacornSessionId?: string
    readonly originalVolume?: number
    readonly musicVolume?: number
    readonly product?: string
    readonly manualBox?: readonly [number, number, number, number]
    readonly useAiDetection?: boolean
    readonly sourceType?: string
    /** Cover image for Reel uploads; embedded MP4 cover art is the fallback. */
    readonly cover?: MediaSource
    readonly thumbnail?: MediaSource
    readonly covers?: ReadonlyArray<MediaSource | undefined>
    readonly configureRetryDelayMs?: number
    readonly signal?: AbortSignal
}

/** Injected delay hook and ranges for the no-network pacing helpers. */
export interface MusicUploadTimingOptions {
    readonly delay?: (milliseconds: number) => Promise<void>
    readonly smallDelayRange?: readonly [number, number]
    readonly verySmallDelayRange?: readonly [number, number]
}

interface NormalizedTrack {
    readonly audioAssetId: string
    readonly audioClusterId: string
    readonly musicCanonicalId?: string
    readonly startTimeMs: number
    readonly songName: string
    readonly artistName: string
    readonly alacornSessionId: string
}

interface CoverMedia {
    readonly data: Uint8Array
    readonly mimeType: string
    readonly width: number
    readonly height: number
}

interface UploadedMedia {
    readonly uploadId: string
    readonly uploadName: string
    readonly width: number
    readonly height: number
    readonly duration: number
    readonly kind: 'photo' | 'video'
    readonly cover?: CoverMedia
}

type UploadPurpose = 'feed' | 'story' | 'album' | 'clip'

const RETRY_CONTEXT = '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}'
const IMAGE_COMPRESSION = '{"lib_name":"moz","lib_version":"3.1.m","quality":"80"}'
const DEFAULT_OVERLAP_MS = 30_000
const STORY_PRODUCT = 'story_camera_music_overlay_post_capture'
const CLIP_PRODUCT = 'story_camera_clips_v2'
const SMALL_DELAY_RANGE: readonly [number, number] = [750, 3750]
const VERY_SMALL_DELAY_RANGE: readonly [number, number] = [175, 875]
const TRACK_KEYS: readonly string[] = [
    'audio_asset_id',
    'audio_cluster_id',
    'music_canonical_id',
    'highlight_start_times_in_ms',
    'display_artist',
    'alacorn_session_id',
    'id',
    'title',
    'track_name'
]
const TRACK_WRAPPERS: readonly string[] = [
    'music_asset_info',
    'music_info',
    'metadata',
    'track',
    'media',
    'item'
]

const isTrack = (value: unknown): value is MusicTrack =>
    isRecord(value) && TRACK_KEYS.some((key) => key in value)

const findTrack = (value: unknown, depth = 0): MusicTrack | undefined => {
    if (depth > 4 || value === null || typeof value !== 'object') return undefined
    if (Array.isArray(value)) return value.length > 0 ? findTrack(value[0], depth + 1) : undefined
    if (isTrack(value)) return value
    for (const key of TRACK_WRAPPERS) {
        const found = findTrack(isRecord(value) ? value[key] : undefined, depth + 1)
        if (found) return found
    }
    return undefined
}

const firstString = (
    record: Record<string, unknown>,
    keys: ReadonlyArray<string>
): string | undefined => {
    for (const key of keys) {
        const value = record[key]
        if (typeof value === 'string' && value.length > 0) return value
        if (typeof value === 'number' || typeof value === 'bigint') return String(value)
    }
    return undefined
}

const readJson = async (response: Response): Promise<Record<string, unknown>> => {
    try {
        const value: unknown = await response.json()
        return isRecord(value) ? value : {}
    } catch {
        return {}
    }
}

const uploadError = async (response: Response, phase: string): Promise<Error> => {
    const text = await response.text().catch(() => '')
    return new Error(`rupload ${phase} failed: ${response.status} ${text.slice(0, 512)}`)
}

/** Coordinates music metadata with Instagram photo, story, album and Reel uploads. */
export class MusicUploadCoordinator {
    private readonly delay: (milliseconds: number) => Promise<void>
    private readonly smallDelayRange: readonly [number, number]
    private readonly verySmallDelayRange: readonly [number, number]

    public constructor(
        private readonly deps: MusicUploadCoordinatorDependencies,
        timings: MusicUploadTimingOptions = {}
    ) {
        this.delay = timings.delay ?? (async () => undefined)
        this.smallDelayRange = timings.smallDelayRange ?? SMALL_DELAY_RANGE
        this.verySmallDelayRange = timings.verySmallDelayRange ?? VERY_SMALL_DELAY_RANGE
    }

    /** Pace between requests without performing any network call or real timer wait. */
    public async smallDelay(): Promise<void> {
        await this.delay(this.randomMilliseconds(this.smallDelayRange))
    }

    /** Shorter pacing helper using the injected delay function. */
    public async verySmallDelay(): Promise<void> {
        await this.delay(this.randomMilliseconds(this.verySmallDelayRange))
    }

    /** Upload a feed photo and configure it with feed music metadata. */
    public async photoUploadWithMusic(
        photoPath: MediaSource,
        audioPath: MusicTrackSource,
        extra: MusicUploadExtra = {}
    ): Promise<Record<string, unknown>> {
        const track = await this.resolveTrack(audioPath, extra)
        const uploaded = await this.uploadMedia(photoPath, extra, 'feed')
        return this.configure(
            'media/configure/',
            {
                ...this.configureBase(extra),
                upload_id: uploaded.uploadId,
                creation_logger_session_id: this.deps.session.uuids.clientSessionId,
                source_type: '4',
                edits: this.photoEdits(uploaded),
                extra: this.sourceSize(uploaded),
                music_params: this.feedMusicParams(track, extra)
            },
            extra.signal,
            { attempts: 10, uploaded: [uploaded], extra }
        )
    }

    /** Upload a photo as a story with music sticker and overlay metadata. */
    public async photoUploadToStoryWithMusic(
        photoPath: MediaSource,
        audioPath: MusicTrackSource,
        extra: MusicUploadExtra = {}
    ): Promise<Record<string, unknown>> {
        const track = await this.resolveTrack(audioPath, extra)
        const uploaded = await this.uploadMedia(photoPath, extra, 'story')
        const music = this.storyMusicExtra(track, extra)
        const edits = isRecord(music.edits) ? music.edits : {}
        const timestamp = Math.floor(Date.now() / 1000)
        return this.configure(
            'media/configure_to_story/',
            {
                ...this.configureBase(extra),
                ...music,
                upload_id: uploaded.uploadId,
                configure_mode: '1',
                source_type: '4',
                original_media_type: 'photo',
                camera_session_id: this.deps.session.uuids.clientSessionId,
                composition_id: this.uniqueId(),
                client_timestamp: String(timestamp),
                client_shared_at: String(timestamp - 5),
                media_transformation_info: JSON.stringify({
                    width: String(uploaded.width),
                    height: String(uploaded.height),
                    x_transform: '0',
                    y_transform: '0',
                    zoom: '1.0',
                    rotation: '0.0',
                    background_coverage: '0.0'
                }),
                edits: {
                    crop_original_size: [uploaded.width, uploaded.height],
                    filter_type: 0,
                    filter_strength: 1,
                    ...edits
                },
                extra: this.sourceSize(uploaded)
            },
            extra.signal,
            { attempts: 10, uploaded: [uploaded], extra }
        )
    }

    /** Upload a video and configure the result as a cutout sticker. */
    public async videoUploadToCutoutSticker(
        videoPath: MediaSource,
        extra: MusicUploadExtra = {}
    ): Promise<Record<string, unknown>> {
        const uploaded = await this.uploadMedia(videoPath, extra, 'clip', true, false)
        const data: Record<string, unknown> = {
            upload_id: uploaded.uploadId,
            source_type: extra.sourceType ?? 'library',
            sticker_type: 'cutout_sticker',
            _uuid: this.deps.session.uuids.uuid,
            _uid: this.deps.session.userId ?? '0',
            ...(extra.extraData ?? {})
        }
        const box = extra.manualBox ?? (extra.useAiDetection ? undefined : [0, 0, 1, 1])
        if (box) data.cutout_sticker_data = JSON.stringify({ manual_mask: { box } })
        else if (extra.useAiDetection) data.detect_subject = 'true'
        return this.configure('media/configure_to_cutout_sticker/', data)
    }

    /** Upload an album/carousel and configure every child with feed music metadata. */
    public async albumUploadWithMusic(
        paths: ReadonlyArray<MediaSource>,
        audioPath: MusicTrackSource,
        extra: MusicUploadExtra = {}
    ): Promise<Record<string, unknown>> {
        if (paths.length === 0) throw new Error('Album upload requires at least one source')
        const track = await this.resolveTrack(audioPath, extra)
        const children: Record<string, unknown>[] = []
        const uploadedChildren: UploadedMedia[] = []
        for (const [index, path] of paths.entries()) {
            const uploaded = await this.uploadMedia(
                path,
                {
                    ...extra,
                    uploadId: undefined,
                    width: undefined,
                    height: undefined,
                    duration: undefined,
                    cover: extra.covers?.[index],
                    thumbnail: undefined
                },
                'album'
            )
            uploadedChildren.push(uploaded)
            children.push({
                source_type: '4',
                timezone_offset: String(this.deps.context.timezoneOffset),
                device: JSON.stringify(devicePayload(this.deps.context.device)),
                upload_id: uploaded.uploadId,
                edits: JSON.stringify({
                    crop_original_size: [uploaded.width, uploaded.height],
                    crop_center: [0.0, -0.0],
                    crop_zoom: 1.0
                }),
                extra: JSON.stringify(this.sourceSize(uploaded)),
                scene_capture_type: '',
                scene_type: null,
                ...(uploaded.kind === 'video'
                    ? {
                          length: uploaded.duration,
                          clips: [{ length: uploaded.duration, source_type: '4' }]
                      }
                    : {})
            })
        }
        const sidecarId = extra.uploadId ?? this.newId()
        return this.configure(
            'media/configure_sidecar/',
            {
                ...this.configureBase(extra),
                upload_id: sidecarId,
                client_sidecar_id: sidecarId,
                suggested_venue_position: -1,
                is_suggested_venue: false,
                children_metadata: children,
                music_params: this.feedMusicParams(track, extra)
            },
            extra.signal,
            {
                attempts: uploadedChildren.some((child) => child.kind === 'video') ? 50 : 10,
                uploaded: uploadedChildren,
                extra
            }
        )
    }

    /** Upload a Reel with music metadata and no local audio muxing. */
    public async clipUploadWithMusic(
        videoPath: MediaSource,
        audioPath: MusicTrackSource,
        extra: MusicUploadExtra = {}
    ): Promise<Record<string, unknown>> {
        const track = await this.resolveTrack(audioPath, extra)
        const uploaded = await this.uploadMedia(videoPath, extra, 'clip', true)
        const hidden = extra.hideFromFeed === true
        return this.configure(
            'media/configure_to_clips/?video=1',
            {
                ...this.configureBase(extra),
                ...this.clipMusicExtra(track, extra),
                upload_id: uploaded.uploadId,
                length: uploaded.duration,
                filter_type: '0',
                audio_muted: false,
                poster_frame_index: 70,
                clips_share_preview_to_feed: hidden ? '0' : '1',
                hide_from_profile_grid: hidden ? 'true' : 'false',
                clips_segments_metadata: {
                    num_segments: 1,
                    clips_segments: [
                        {
                            index: 0,
                            face_effect_id: null,
                            speed: 100,
                            source_type: 4,
                            duration_ms: Math.round(uploaded.duration * 1000),
                            audio_type: 'original',
                            from_draft: 0,
                            camera_position: -1,
                            media_folder: null,
                            media_type: 'video',
                            original_media_type: 2,
                            original_segment_hash: null,
                            is_remix: false,
                            has_reusable_template_asset: false
                        }
                    ]
                },
                additional_audio_info: { has_voiceover_attribution: 0 },
                edits: { filter_type: 0, filter_strength: 1 },
                capture_type: 'clips_v2',
                clips_creation_entry_point: 'clips',
                camera_entry_point: '71',
                audience: 'default',
                include_e2ee_mentioned_user_list: '1',
                original_width: uploaded.width,
                original_height: uploaded.height,
                extra: this.sourceSize(uploaded)
            },
            extra.signal,
            { attempts: 50, uploaded: [uploaded], extra }
        )
    }

    /** Upload a Reel whose original audio is replaced by the selected music. */
    public clipUploadAsReelWithMusic(
        videoPath: MediaSource,
        audioPath: MusicTrackSource,
        extra: MusicUploadExtra = {}
    ): Promise<Record<string, unknown>> {
        return this.clipUploadWithMusic(videoPath, audioPath, { originalVolume: 0, ...extra })
    }

    private async resolveTrack(
        source: MusicTrackSource,
        extra: MusicUploadExtra
    ): Promise<NormalizedTrack> {
        const record = isTrack(source) ? source : await this.readTrack(source)
        const audioAssetId = firstString(record, ['audio_asset_id', 'id'])
        const audioClusterId = firstString(record, ['audio_cluster_id'])
        if (!audioAssetId)
            throw new TypeError('Music upload requires track.audio_asset_id or track.id')
        if (!audioClusterId) throw new TypeError('Music upload requires track.audio_cluster_id')
        const alacornSessionId =
            extra.alacornSessionId ??
            firstString(record, ['alacorn_session_id']) ??
            (await this.fetchAlacornSession(extra))
        const highlights = Array.isArray(record.highlight_start_times_in_ms)
            ? record.highlight_start_times_in_ms
            : []
        const start = extra.startTimeMs ?? Number(highlights[0] ?? 0)
        return {
            audioAssetId,
            audioClusterId,
            musicCanonicalId: firstString(record, ['music_canonical_id']),
            startTimeMs: Number.isFinite(start) ? Math.max(0, Math.floor(start)) : 0,
            songName: firstString(record, ['title', 'track_name']) ?? '',
            artistName: firstString(record, ['display_artist', 'artist_name']) ?? '',
            alacornSessionId
        }
    }

    private async readTrack(source: MusicTrackSource): Promise<MusicTrack> {
        const media = await resolveMedia(source as MediaSource, this.deps.context.fetchImpl)
        let parsed: unknown
        try {
            parsed = JSON.parse(media.data.toString('utf8'))
        } catch {
            throw new TypeError('Music track source must contain JSON track metadata')
        }
        const track = findTrack(parsed)
        if (!track) throw new TypeError('Music track metadata is missing the required audio ids')
        return track
    }

    private async fetchAlacornSession(extra: MusicUploadExtra): Promise<string> {
        const browseSessionId = extra.browseSessionId ?? this.uniqueId()
        const response = await this.deps.api.request('music/music_in_feed_audio_browser/', {
            method: 'POST',
            signed: false,
            data: {
                product: 'music_in_feed',
                _uuid: this.deps.session.uuids.uuid,
                browse_session_id: browseSessionId
            }
        })
        const sessionId = firstString(response, ['alacorn_session_id'])
        if (!sessionId) throw new Error('Music browser did not return an alacorn session id')
        return sessionId
    }

    private feedMusicParams(
        track: NormalizedTrack,
        extra: MusicUploadExtra
    ): Record<string, unknown> {
        const params: Record<string, unknown> = {
            audio_asset_id: track.audioAssetId,
            audio_cluster_id: track.audioClusterId,
            audio_asset_start_time_in_ms: extra.startTimeMs ?? track.startTimeMs,
            derived_content_start_time_in_ms: 0,
            overlap_duration_in_ms: extra.overlapDurationMs ?? DEFAULT_OVERLAP_MS,
            browse_session_id: extra.browseSessionId ?? null,
            product: extra.product ?? 'music_in_feed',
            song_name: track.songName,
            artist_name: track.artistName,
            alacorn_session_id: track.alacornSessionId,
            audio_apply_source: 0
        }
        if (track.musicCanonicalId) params.music_canonical_id = track.musicCanonicalId
        return params
    }

    private storyMusicExtra(
        track: NormalizedTrack,
        extra: MusicUploadExtra
    ): Record<string, unknown> {
        const start = extra.startTimeMs ?? track.startTimeMs
        const overlap = extra.overlapDurationMs ?? DEFAULT_OVERLAP_MS
        const originalVolume = extra.originalVolume ?? 0
        const musicVolume = extra.musicVolume ?? 1
        const existing = isRecord(extra.extraData?.edits) ? extra.extraData.edits : {}
        const overlay = isRecord(existing.media_audio_overlay_info)
            ? existing.media_audio_overlay_info
            : {}
        const musicParams: Record<string, unknown> = {
            audio_asset_id: track.audioAssetId,
            audio_cluster_id: track.audioClusterId,
            audio_asset_start_time_in_ms: start,
            overlap_duration_in_ms: overlap,
            product: extra.product ?? STORY_PRODUCT,
            song_name: track.songName,
            artist_name: track.artistName,
            alacorn_session_id: track.alacornSessionId
        }
        if (track.musicCanonicalId) musicParams.music_canonical_id = track.musicCanonicalId
        return {
            ...(extra.extraData ?? {}),
            music_burnin_params: JSON.stringify({
                asset_fbid: track.audioAssetId,
                offset_ms: start
            }),
            audio_muted: false,
            has_original_sound: originalVolume === 0 ? '0' : '1',
            music_params: musicParams,
            edits: {
                ...existing,
                audio_state_edits: {
                    has_music_sticker: true,
                    is_music_burned_into_video: true,
                    is_video_muted: false,
                    did_user_mute_audio: false,
                    force_play_video_audio: true
                },
                media_audio_overlay_info: {
                    ...overlay,
                    audio_mix_burned_in: true,
                    video_volume: originalVolume,
                    media_audio_overlays: [
                        {
                            audio_asset_id: track.audioAssetId,
                            audio_overlay_uuid: this.uniqueId(),
                            audio_volume: musicVolume,
                            seek_time_ms: start,
                            start_at_time_ms: 0,
                            audio_duration_ms: overlap,
                            media_audio_overlay_type: 'audio_track'
                        }
                    ]
                }
            }
        }
    }

    private clipMusicExtra(
        track: NormalizedTrack,
        extra: MusicUploadExtra
    ): Record<string, unknown> {
        const song: Record<string, unknown> = {
            volume_level: extra.musicVolume ?? 1,
            is_saved: '0',
            artist_name: track.artistName,
            audio_asset_id: track.audioAssetId,
            audio_cluster_id: track.audioClusterId,
            track_name: track.songName,
            is_picked_precapture: '1'
        }
        const params: Record<string, unknown> = {
            audio_asset_id: track.audioAssetId,
            audio_cluster_id: track.audioClusterId,
            audio_asset_start_time_in_ms: extra.startTimeMs ?? track.startTimeMs,
            derived_content_start_time_in_ms: 0,
            overlap_duration_in_ms: extra.overlapDurationMs ?? DEFAULT_OVERLAP_MS,
            product: extra.product ?? CLIP_PRODUCT,
            song_name: track.songName,
            artist_name: track.artistName,
            alacorn_session_id: track.alacornSessionId
        }
        if (track.musicCanonicalId) {
            song.music_canonical_id = track.musicCanonicalId
            params.music_canonical_id = track.musicCanonicalId
        }
        return {
            ...(extra.extraData ?? {}),
            clips_audio_metadata: {
                original: { volume_level: extra.originalVolume ?? 1 },
                song
            },
            music_params: params
        }
    }

    private async uploadMedia(
        source: MediaSource,
        extra: MusicUploadExtra,
        purpose: UploadPurpose,
        forceVideo = false,
        requireCover = true
    ): Promise<UploadedMedia> {
        const media = await resolveMedia(source, this.deps.context.fetchImpl)
        if (forceVideo || media.mimeType.startsWith('video/')) {
            const cover = requireCover ? await this.resolveCover(media.data, extra) : undefined
            return this.videoRupload(media.data, media.mimeType, extra, purpose, cover)
        }
        return this.photoRupload(media.data, media.mimeType, extra, purpose)
    }

    /** Mandatory validated cover: explicit source or embedded MP4 art. */
    private async resolveCover(data: Uint8Array, extra: MusicUploadExtra): Promise<CoverMedia> {
        const source = extra.cover ?? extra.thumbnail
        if (source !== undefined) {
            const cover = await resolveMedia(source, this.deps.context.fetchImpl)
            const dimensions = validateCoverImage(cover.data)
            if (!dimensions) {
                throw new TypeError(
                    'Cover must be a JPEG, PNG, WebP or GIF image with readable dimensions'
                )
            }
            return { data: cover.data, ...dimensions }
        }
        const embedded = parseMp4CoverArt(data)
        if (embedded) {
            const dimensions = validateCoverImage(embedded.data)
            if (dimensions) return { data: embedded.data, ...dimensions }
        }
        throw new TypeError(
            'Video upload requires a cover image (extra.cover) or embedded MP4 cover art'
        )
    }

    private async photoRupload(
        data: Uint8Array,
        mimeType: string,
        extra: MusicUploadExtra,
        purpose: UploadPurpose
    ): Promise<UploadedMedia> {
        const header = parseImageDimensions(data)
        const width = header?.width ?? extra.width
        const height = header?.height ?? extra.height
        if (!width || !height || width <= 0 || height <= 0) {
            throw new TypeError(
                'Photo upload requires real dimensions: a JPEG, PNG, WebP or GIF header, or explicit width/height'
            )
        }
        const uploadId = extra.uploadId ?? this.newId()
        const uploadName = `${uploadId}_0_${this.newId(10)}`
        const url = `https://${this.deps.context.domain}/rupload_igphoto/${uploadName}`
        const params: Record<string, unknown> = {
            retry_context: RETRY_CONTEXT,
            media_type: '1',
            xsharing_user_ids: '[]',
            upload_id: uploadId,
            image_compression: IMAGE_COMPRESSION
        }
        if (purpose === 'album') params.is_sidecar = '1'
        const headers: Record<string, string> = {
            ...this.deps.api.headers(url),
            'Accept-Encoding': 'gzip',
            'X-Instagram-Rupload-Params': JSON.stringify(params),
            X_FB_PHOTO_WATERFALL_ID: this.uniqueId(),
            'X-Entity-Type': header?.mimeType ?? mimeType,
            'X-Entity-Name': uploadName,
            'X-Entity-Length': String(data.length),
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(data.length),
            Offset: '0'
        }
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers,
            body: data as unknown as BodyInit,
            signal: extra.signal
        })
        if (!response.ok) throw await uploadError(response, 'photo')
        return {
            uploadId,
            uploadName,
            width: Math.floor(width),
            height: Math.floor(height),
            duration: 0,
            kind: 'photo'
        }
    }

    private async videoRupload(
        data: Uint8Array,
        mimeType: string,
        extra: MusicUploadExtra,
        purpose: UploadPurpose,
        cover?: CoverMedia
    ): Promise<UploadedMedia> {
        const video = parseMp4Metadata(data)
        const width = video.width ?? extra.width
        const height = video.height ?? extra.height
        const duration =
            video.durationMs !== undefined && video.durationMs > 0
                ? video.durationMs / 1000
                : extra.duration
        if (!width || !height || width <= 0 || height <= 0) {
            throw new TypeError(
                'Video upload requires real dimensions from the MP4 header or explicit width/height'
            )
        }
        if (!duration || !Number.isFinite(duration) || duration <= 0) {
            throw new TypeError(
                'Video upload requires a real duration from the MP4 header or explicit duration'
            )
        }
        const uploadId = extra.uploadId ?? this.newId()
        const uploadName = `${uploadId}_0_${this.newId(10)}`
        const url = `https://${this.deps.context.domain}/rupload_igvideo/${uploadName}`
        const params: Record<string, unknown> = {
            retry_context: RETRY_CONTEXT,
            media_type: '2',
            xsharing_user_ids: JSON.stringify([this.deps.session.userId ?? '0']),
            upload_id: uploadId,
            upload_media_duration_ms: String(Math.round(duration * 1000)),
            upload_media_width: String(Math.floor(width)),
            upload_media_height: String(Math.floor(height))
        }
        if (purpose === 'album') params.is_sidecar = '1'
        if (purpose === 'story') {
            params.extract_cover_frame = '1'
            params.content_tags = 'has-overlay'
        }
        const baseHeaders: Record<string, string> = {
            ...this.deps.api.headers(url),
            'Accept-Encoding': 'gzip, deflate',
            'X-Instagram-Rupload-Params': JSON.stringify(params),
            X_FB_VIDEO_WATERFALL_ID: this.uniqueId(),
            video_type: 'FILE_ATTACHMENT'
        }
        const probe = await this.deps.context.fetchImpl(url, {
            method: 'GET',
            headers: baseHeaders,
            signal: extra.signal
        })
        if (!probe.ok) throw await uploadError(probe, 'probe')
        const rawOffset = Number((await readJson(probe)).offset ?? 0)
        const offset = Number.isFinite(rawOffset)
            ? Math.min(Math.max(0, Math.floor(rawOffset)), data.length)
            : 0
        const body = data.subarray(offset)
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers: {
                ...baseHeaders,
                Offset: String(offset),
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(body.length),
                'X-Entity-Type': mimeType,
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(body.length)
            },
            body: body as unknown as BodyInit,
            signal: extra.signal
        })
        if (!response.ok) throw await uploadError(response, 'video')
        return {
            uploadId,
            uploadName,
            width: Math.floor(width),
            height: Math.floor(height),
            duration,
            kind: 'video',
            cover
        }
    }

    private async configure(
        endpoint: string,
        data: Record<string, unknown>,
        signal?: AbortSignal,
        retry?: {
            readonly attempts: number
            readonly uploaded: ReadonlyArray<UploadedMedia>
            readonly extra: MusicUploadExtra
        }
    ): Promise<Record<string, unknown>> {
        const payload: Record<string, unknown> = {
            _uuid: this.deps.session.uuids.uuid,
            device_id: this.deps.session.uuids.androidDeviceId,
            ...(this.deps.session.userId ? { _uid: String(this.deps.session.userId) } : {}),
            ...data
        }
        const attempts = retry?.attempts ?? 1
        const delayMs = retry?.extra.configureRetryDelayMs ?? 1000
        let lastError: unknown
        for (let attempt = 1; attempt <= attempts; attempt += 1) {
            for (const media of retry?.uploaded ?? []) {
                if (media.cover) await this.coverRupload(media, retry?.extra ?? {})
            }
            try {
                const value = await this.deps.api.request(endpoint, {
                    method: 'POST',
                    data: payload,
                    signal
                })
                return isRecord(value) ? value : {}
            } catch (error) {
                lastError = error
                if (attempt === attempts) break
                if (delayMs > 0) {
                    await new Promise((resolve) => setTimeout(resolve, delayMs))
                }
            }
        }
        throw lastError
    }

    /** Upload a validated cover under the video's own upload id. */
    private async coverRupload(media: UploadedMedia, extra: MusicUploadExtra): Promise<void> {
        const cover = media.cover
        if (!cover) return
        const uploadName = `${media.uploadId}_0_${this.newId(10)}`
        const url = `https://${this.deps.context.domain}/rupload_igphoto/${uploadName}`
        const params: Record<string, unknown> = {
            retry_context: RETRY_CONTEXT,
            media_type: '1',
            xsharing_user_ids: '[]',
            upload_id: media.uploadId,
            image_compression: IMAGE_COMPRESSION
        }
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers: {
                ...this.deps.api.headers(url),
                'Accept-Encoding': 'gzip',
                'X-Instagram-Rupload-Params': JSON.stringify(params),
                X_FB_PHOTO_WATERFALL_ID: this.uniqueId(),
                'X-Entity-Type': cover.mimeType,
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(cover.data.length),
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(cover.data.length),
                Offset: '0'
            },
            body: cover.data as unknown as BodyInit,
            signal: extra.signal
        })
        if (!response.ok) throw await uploadError(response, 'cover')
    }

    private configureBase(extra: MusicUploadExtra): Record<string, unknown> {
        const device = this.deps.context.device
        const data: Record<string, unknown> = {
            timezone_offset: String(this.deps.context.timezoneOffset),
            camera_model: device.model,
            camera_make: device.manufacturer,
            source_type: '4',
            caption: extra.caption ?? '',
            usertags: JSON.stringify({
                in: (extra.usertags ?? []).map((tag) => ({
                    user_id: String(tag.userId),
                    position: [tag.x, tag.y]
                }))
            }),
            location: serializeLocation(extra.location),
            device: devicePayload(device),
            ...publishFields(extra),
            ...(extra.extraData ?? {})
        }
        if (extra.hideFromFeed !== undefined) data.hide_from_feed = extra.hideFromFeed ? '1' : '0'
        return data
    }

    private photoEdits(uploaded: UploadedMedia): Record<string, unknown> {
        return {
            crop_original_size: [uploaded.width, uploaded.height],
            crop_center: [0.0, 0.0],
            crop_zoom: 1.0
        }
    }

    private sourceSize(uploaded: UploadedMedia): Record<string, unknown> {
        return { source_width: uploaded.width, source_height: uploaded.height }
    }

    private randomMilliseconds(range: readonly [number, number]): number {
        const [min, max] = range
        return Math.floor(min + Math.random() * Math.max(0, max - min))
    }

    private newId(length = 13): string {
        const stamp = String(Date.now()).slice(-6)
        const random = randomBytes(8).toString('hex')
        return `${stamp}${random}`.slice(0, length)
    }

    private uniqueId(): string {
        return `${Date.now().toString(36)}${randomUUID().replace(/-/g, '')}`
    }
}
