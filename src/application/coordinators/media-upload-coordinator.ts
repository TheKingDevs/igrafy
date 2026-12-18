import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SessionData } from '@domain/types/session.js'
import { instagramRuploadUrl } from '@shared/instagram-links.js'
import type { RequestContext } from '@infra/http/private-api.js'
import {
    parseImageDimensions,
    parseMp4CoverArt,
    parseMp4Metadata,
    resolveMedia,
    safeFilename,
    sniffMimeType,
    validateCoverImage,
    type ResolvedMedia
} from '@infra/media/media.js'
import { MediaResolver } from '@infra/media/media-resolver.js'
import { asRecord } from '@utils/json.js'
import type { JsonRecord } from '@utils/record.js'
import { generateUuid } from '@utils/random.js'
import { withDefaultData, type PrivateApiPort } from '@application/ports/private-api.js'
import { safeMerge } from '@shared/url-guard.js'
import {
    devicePayload,
    publishFields,
    serializeLocation,
    type PublishOptions
} from './content-shared.js'

export type { CrosspostDestination, PublishOptions } from './content-shared.js'

export type { JsonRecord } from '@utils/record.js'

/** A local path, an http(s) URL, or in-memory media bytes. */
export type MediaUploadSource = string | Uint8Array | ArrayBuffer

export interface MediaUsertag {
    readonly userId: string | number
    readonly x: number
    readonly y: number
}

/** Options shared by uploads and configure requests. */
export interface MediaUploadOptions extends PublishOptions {
    readonly uploadId?: string
    readonly caption?: string
    readonly usertags?: ReadonlyArray<MediaUsertag>
    readonly location?: Record<string, unknown>
    readonly hideFromFeed?: boolean
    readonly extraData?: Record<string, unknown>
    readonly width?: number
    readonly height?: number
    readonly duration?: number
    readonly title?: string
    readonly mimeType?: string
    readonly filename?: string
    readonly mediaType?: 'photo' | 'video'
    readonly toAlbum?: boolean
    readonly toStory?: boolean
    /**
     * Publish a Reel as a trial Reel (shown to non-followers first).
     * `true` and `'manual'` graduate manually from the app; `'auto'`
     * graduates automatically when the Reel performs well. Check
     * eligibility first with `clipTrialEligible()`; omitted means a
     * regular Reel. Only applies to `clipUpload` / `clipConfigure`.
     */
    readonly trial?: boolean | 'manual' | 'auto'
    /**
     * Cover/thumbnail image for video, clip, IGTV and story-video uploads.
     * Required unless the MP4 carries embedded cover art; validated by
     * header (JPEG/PNG/WebP/GIF) and uploaded under the same upload id
     * before every configure attempt. No resizing/cropping is performed:
     * send an image already at the intended size.
     */
    readonly cover?: MediaUploadSource
    /** Alias for {@link MediaUploadOptions.cover}. */
    readonly thumbnail?: MediaUploadSource
    /** Per-source covers for `albumUpload`, aligned with the sources. */
    readonly covers?: ReadonlyArray<MediaUploadSource | undefined>
    /** Per-child metadata for `albumConfigure`, aligned with the ids. */
    readonly children?: ReadonlyArray<AlbumChildMetadata>
    /** Pacing between configure retries in milliseconds (default 1000). */
    readonly configureRetryDelayMs?: number
    readonly signal?: AbortSignal
}

/** Real per-child metadata carried into an album configure payload. */
export interface AlbumChildMetadata {
    readonly width: number
    readonly height: number
    readonly duration?: number
    readonly mediaType?: 'photo' | 'video'
}

export interface MediaUploadDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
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
    readonly response: JsonRecord
}

const RETRY_CONTEXT = '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}'
const VIDEO_CONFIGURE_ATTEMPTS = 50
const PHOTO_CONFIGURE_ATTEMPTS = 10

/** Single-source upload pipelines: kind + rupload purpose + configure step. */
type MediaUploadPipelineId = 'photo' | 'video' | 'clip' | 'igtv' | 'story-photo' | 'story-video'

interface MediaUploadPipeline {
    /** Media kind: selects the rupload primitive and the configure merge. */
    readonly kind: 'photo' | 'video'
    /** Rupload purpose: selects the rupload params (album sidecar, IGTV flag, story flags). */
    readonly purpose: 'feed' | 'story' | 'album' | 'igtv' | 'clip'
    /** Configure step applied to the uploaded media. */
    readonly configure:
        'photoConfigure' | 'videoConfigure' | 'clipConfigure' | 'igtvConfigure' | 'storyConfigure'
    /** Forced `mediaType` for the story configure step. */
    readonly storyMediaType?: 'photo' | 'video'
}

const MEDIA_UPLOAD_PIPELINES: Record<MediaUploadPipelineId, MediaUploadPipeline> = {
    photo: { kind: 'photo', purpose: 'feed', configure: 'photoConfigure' },
    video: { kind: 'video', purpose: 'feed', configure: 'videoConfigure' },
    clip: { kind: 'video', purpose: 'clip', configure: 'clipConfigure' },
    igtv: { kind: 'video', purpose: 'igtv', configure: 'igtvConfigure' },
    'story-photo': {
        kind: 'photo',
        purpose: 'story',
        configure: 'storyConfigure',
        storyMediaType: 'photo'
    },
    'story-video': {
        kind: 'video',
        purpose: 'story',
        configure: 'storyConfigure',
        storyMediaType: 'video'
    }
}

const readJson = async (response: Response): Promise<JsonRecord> => {
    try {
        return asRecord(await response.json())
    } catch {
        return {}
    }
}

const uploadError = async (response: Response, phase = 'upload'): Promise<Error> => {
    const text = await response.text().catch(() => '')
    return new Error(`rupload ${phase} failed: ${response.status} ${text.slice(0, 512)}`)
}

const serializeUsertags = (tags: ReadonlyArray<MediaUsertag> | undefined): string =>
    JSON.stringify({
        in: (tags ?? []).map((tag) => ({
            user_id: String(tag.userId),
            position: [tag.x, tag.y]
        }))
    })

/** Coordinates media rupload and configuration without wrapping the JSON responses. */
export class MediaUploadCoordinator {
    public constructor(private readonly deps: MediaUploadDependencies) {}

    public photoUpload(
        source: MediaUploadSource,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.runUploadPipeline('photo', source, options)
    }

    public videoUpload(
        source: MediaUploadSource,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.runUploadPipeline('video', source, options)
    }

    public clipUpload(
        source: MediaUploadSource,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.runUploadPipeline('clip', source, options)
    }

    public igtvUpload(
        source: MediaUploadSource,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.runUploadPipeline('igtv', source, options)
    }

    public async albumUpload(
        sources: ReadonlyArray<MediaUploadSource>,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        if (sources.length === 0) throw new Error('Album upload requires at least one source')
        const uploadedChildren: UploadedMedia[] = []
        for (const [index, source] of sources.entries()) {
            const childOptions: MediaUploadOptions = {
                ...options,
                uploadId: undefined,
                width: undefined,
                height: undefined,
                duration: undefined,
                cover: options.covers?.[index],
                thumbnail: undefined
            }
            uploadedChildren.push(
                await this.rupload(
                    this.isVideoSource(source, options) ? 'video' : 'photo',
                    source,
                    childOptions,
                    'album'
                )
            )
        }
        const children: AlbumChildMetadata[] = uploadedChildren.map((child) => ({
            width: child.width,
            height: child.height,
            duration: child.kind === 'video' ? child.duration : undefined,
            mediaType: child.kind
        }))
        const attempts = uploadedChildren.some((child) => child.kind === 'video')
            ? VIDEO_CONFIGURE_ATTEMPTS
            : PHOTO_CONFIGURE_ATTEMPTS
        return this.configureWithRetry(attempts, uploadedChildren, options, () =>
            this.albumConfigure(
                uploadedChildren.map((child) => child.uploadId),
                { ...options, children }
            )
        )
    }

    public photoConfigure(uploadId: string, options: MediaUploadOptions = {}): Promise<JsonRecord> {
        const { width, height } = this.size(options)
        return this.configure('media/configure/', {
            ...this.commonData(options),
            upload_id: uploadId,
            creation_logger_session_id: this.deps.session.uuids.clientSessionId,
            source_type: '4',
            edits: {
                crop_original_size: [width, height],
                crop_center: [0.0, 0.0],
                crop_zoom: 1.0
            },
            extra: { source_width: width, source_height: height }
        })
    }

    public videoConfigure(uploadId: string, options: MediaUploadOptions = {}): Promise<JsonRecord> {
        const { width, height } = this.size(options)
        const duration = this.duration(options)
        return this.configure('media/configure/?video=1', {
            ...this.commonData(options),
            upload_id: uploadId,
            length: duration,
            audio_muted: false,
            filter_type: '0',
            poster_frame_index: 0,
            clips: [{ length: duration, source_type: '4' }],
            extra: { source_width: width, source_height: height }
        })
    }

    public albumConfigure(
        mediaIds: ReadonlyArray<string>,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        const sidecarId = options.uploadId ?? this.newUploadId()
        const timezoneOffset = String(this.deps.context.timezoneOffset)
        const children = mediaIds.map((id, index) => {
            const meta = options.children?.[index]
            const width = meta?.width ?? options.width
            const height = meta?.height ?? options.height
            if (!width || !height || width <= 0 || height <= 0) {
                throw new TypeError(
                    'albumConfigure requires real width/height per child (options.children) or for the album'
                )
            }
            const child: JsonRecord = {
                source_type: '4',
                timezone_offset: timezoneOffset,
                device: JSON.stringify(devicePayload(this.deps.context.device)),
                upload_id: id,
                edits: JSON.stringify({
                    crop_original_size: [width, height],
                    crop_center: [0.0, -0.0],
                    crop_zoom: 1.0
                }),
                extra: JSON.stringify({ source_width: width, source_height: height }),
                scene_capture_type: '',
                scene_type: null
            }
            if (meta?.mediaType === 'video') {
                const duration = meta.duration ?? options.duration
                if (!duration || duration <= 0) {
                    throw new TypeError('albumConfigure video children require a real duration')
                }
                child.length = duration
                child.clips = [{ length: duration, source_type: '4' }]
            }
            return child
        })
        return this.configure('media/configure_sidecar/', {
            ...this.commonData(options),
            upload_id: sidecarId,
            client_sidecar_id: sidecarId,
            suggested_venue_position: -1,
            is_suggested_venue: false,
            children_metadata: children
        })
    }

    public storyConfigure(uploadId: string, options: MediaUploadOptions = {}): Promise<JsonRecord> {
        const { width, height } = this.size(options)
        const video = options.mediaType === 'video'
        const duration = video ? this.duration(options) : 0
        const timestamp = Math.floor(Date.now() / 1000)
        const data: JsonRecord = {
            ...this.commonData(options),
            upload_id: uploadId,
            configure_mode: '1',
            source_type: video ? '3' : '4',
            original_media_type: video ? 'video' : 'photo',
            camera_session_id: this.deps.session.uuids.clientSessionId,
            composition_id: generateUuid(),
            client_timestamp: String(timestamp),
            client_shared_at: String(timestamp - 5),
            media_transformation_info: JSON.stringify({
                width: String(width),
                height: String(height),
                x_transform: '0',
                y_transform: '0',
                zoom: '1.0',
                rotation: '0.0',
                background_coverage: '0.0'
            }),
            extra: { source_width: width, source_height: height }
        }
        if (video) {
            safeMerge(data, {
                length: duration,
                audio_muted: false,
                poster_frame_index: 0,
                video_result: '',
                clips: [{ length: duration, source_type: '3', camera_position: 'back' }]
            })
        } else {
            data.edits = { crop_original_size: [width, height], filter_type: 0, filter_strength: 1 }
        }
        return this.configure(
            video ? 'media/configure_to_story/?video=1' : 'media/configure_to_story/',
            data
        )
    }

    public igtvConfigure(uploadId: string, options: MediaUploadOptions = {}): Promise<JsonRecord> {
        const { width, height } = this.size(options)
        const duration = this.duration(options)
        return this.configure('media/configure_to_igtv/?video=1', {
            ...this.commonData(options),
            upload_id: uploadId,
            title: options.title ?? '',
            length: duration,
            audio_muted: false,
            poster_frame_index: 70,
            igtv_ads_toggled_on: '0',
            igtv_share_preview_to_feed: '1',
            media_folder: 'ScreenRecorder',
            igtv_composer_session_id: generateUuid(),
            filter_type: '0',
            clips: [{ length: duration, source_type: '4' }],
            extra: { source_width: width, source_height: height }
        })
    }

    public clipConfigure(uploadId: string, options: MediaUploadOptions = {}): Promise<JsonRecord> {
        const { width, height } = this.size(options)
        const duration = this.duration(options)
        const hidden = options.hideFromFeed === true
        return this.configure('media/configure_to_clips/?video=1', {
            ...this.commonData(options),
            upload_id: uploadId,
            length: duration,
            filter_type: '0',
            audio_muted: false,
            poster_frame_index: 70,
            clips_share_preview_to_feed: hidden ? '0' : '1',
            hide_from_profile_grid: hidden ? 'true' : 'false',
            // Trial Reels carry `trial_params` with a graduation strategy:
            // manual graduation (`true`/`'manual'`) or automatic graduation
            // on performance (`'auto'`). Absent for regular Reels.
            ...(options.trial === undefined || options.trial === false
                ? {}
                : {
                      trial_params: JSON.stringify({
                          graduation_strategy:
                              options.trial === 'auto' ? 'ss_performance' : 'manual'
                      })
                  }),
            clips_segments_metadata: {
                num_segments: 1,
                clips_segments: [
                    {
                        index: 0,
                        face_effect_id: null,
                        speed: 100,
                        source_type: 4,
                        duration_ms: Math.round(duration * 1000),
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
            clips_audio_metadata: { original: { volume_level: 1.0 } },
            additional_audio_info: { has_voiceover_attribution: 0 },
            edits: { filter_type: 0, filter_strength: 1.0 },
            capture_type: 'clips_v2',
            clips_creation_entry_point: 'clips',
            camera_entry_point: '71',
            audience: 'default',
            include_e2ee_mentioned_user_list: '1',
            original_width: width,
            original_height: height,
            extra: { source_width: width, source_height: height }
        })
    }

    public photoUploadToStory(
        source: MediaUploadSource,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.runUploadPipeline('story-photo', source, options)
    }

    public videoUploadToStory(
        source: MediaUploadSource,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.runUploadPipeline('story-video', source, options)
    }

    public photoConfigureToStory(
        uploadId: string,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.storyConfigure(uploadId, { ...options, mediaType: 'photo' })
    }

    public videoConfigureToStory(
        uploadId: string,
        options: MediaUploadOptions = {}
    ): Promise<JsonRecord> {
        return this.storyConfigure(uploadId, { ...options, mediaType: 'video' })
    }

    /** Download media through the injected fetch implementation and save it to `folder`. */
    public async download(url: string, folder = ''): Promise<string> {
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        const filename = safeFilename(media.filename, 'media.bin')
        const destination = join(folder, filename)
        // `filename` is reduced to a single segment by `safeFilename`.
        await writeFile(destination, media.data)
        return destination
    }

    /**
     * Run a single-source pipeline: rupload the source, then configure it
     * with the real header dimensions (and fractional duration for video).
     * Configure is retried while the server transcodes — up to 50 attempts
     * for video, 10 for photo, paced by `configureRetryDelayMs` — and a
     * video cover is re-uploaded under the same upload id before every
     * attempt, as the app does.
     */
    private async runUploadPipeline(
        pipelineId: MediaUploadPipelineId,
        source: MediaUploadSource,
        options: MediaUploadOptions
    ): Promise<JsonRecord> {
        const pipeline = MEDIA_UPLOAD_PIPELINES[pipelineId]
        const uploaded = await this.rupload(pipeline.kind, source, options, pipeline.purpose)
        const merged: MediaUploadOptions = {
            ...options,
            width: uploaded.width,
            height: uploaded.height,
            ...(pipeline.kind === 'video' ? { duration: uploaded.duration } : {}),
            ...(pipeline.storyMediaType ? { mediaType: pipeline.storyMediaType } : {})
        }
        const attempts =
            pipeline.kind === 'video' ? VIDEO_CONFIGURE_ATTEMPTS : PHOTO_CONFIGURE_ATTEMPTS
        return this.configureWithRetry(attempts, [uploaded], options, () =>
            this[pipeline.configure](uploaded.uploadId, merged)
        )
    }

    private async configureWithRetry(
        attempts: number,
        uploaded: ReadonlyArray<UploadedMedia>,
        options: MediaUploadOptions,
        configure: () => Promise<JsonRecord>
    ): Promise<JsonRecord> {
        const delayMs = options.configureRetryDelayMs ?? 1000
        let lastError: unknown
        for (let attempt = 1; attempt <= attempts; attempt += 1) {
            for (const media of uploaded) {
                if (media.cover) await this.coverRupload(media, options)
            }
            try {
                return await configure()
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

    /** Upload a validated cover image under the video's own upload id. */
    private async coverRupload(media: UploadedMedia, options: MediaUploadOptions): Promise<void> {
        const cover = media.cover
        if (!cover) return
        const uploadName = this.uploadName(media.uploadId)
        const url = instagramRuploadUrl('photo', uploadName)
        const params: JsonRecord = {
            retry_context: RETRY_CONTEXT,
            media_type: '1',
            xsharing_user_ids: '[]',
            upload_id: media.uploadId,
            image_compression: '{"lib_name":"moz","lib_version":"3.1.m","quality":"80"}'
        }
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers: this.ruploadHeaders(url, {
                'Accept-Encoding': 'gzip',
                'X-Instagram-Rupload-Params': JSON.stringify(params),
                X_FB_PHOTO_WATERFALL_ID: generateUuid(),
                'X-Entity-Type': cover.mimeType,
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(cover.data.length),
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(cover.data.length),
                Offset: '0'
            }),
            body: cover.data as unknown as BodyInit,
            signal: options.signal
        })
        if (!response.ok) throw await uploadError(response, 'cover')
    }

    /**
     * Resolve and validate the mandatory video cover: the explicit
     * `cover`/`thumbnail` source, or cover art embedded in the MP4.
     * Fails before any upload when neither yields a valid image.
     */
    private async resolveCover(
        resolved: ResolvedMedia,
        options: MediaUploadOptions
    ): Promise<CoverMedia> {
        const source = options.cover ?? options.thumbnail
        if (source !== undefined) {
            const cover = await this.resolveSource(source, {})
            const dimensions = validateCoverImage(cover.data)
            if (!dimensions) {
                throw new TypeError(
                    'Cover must be a JPEG, PNG, WebP or GIF image with readable dimensions'
                )
            }
            return { data: cover.data, ...dimensions }
        }
        const embedded = parseMp4CoverArt(resolved.data)
        if (embedded) {
            const dimensions = validateCoverImage(embedded.data)
            if (dimensions) return { data: embedded.data, ...dimensions }
        }
        throw new TypeError(
            'Video upload requires a cover image (options.cover) or embedded MP4 cover art'
        )
    }

    /** Dispatch to the photo/video rupload primitive for a pipeline purpose. */
    private rupload(
        kind: 'photo' | 'video',
        source: MediaUploadSource,
        options: MediaUploadOptions,
        purpose: 'feed' | 'story' | 'album' | 'igtv' | 'clip'
    ): Promise<UploadedMedia> {
        return kind === 'photo'
            ? this.photoRupload(source, options, purpose)
            : this.videoRupload(source, options, purpose)
    }

    private async photoRupload(
        source: MediaUploadSource,
        options: MediaUploadOptions,
        purpose: 'feed' | 'story' | 'album' | 'igtv' | 'clip'
    ): Promise<UploadedMedia> {
        const resolved = await this.resolveSource(source, options)
        const meta = this.photoMetadata(resolved, options)
        const uploadId = options.uploadId ?? this.newUploadId()
        const uploadName = this.uploadName(uploadId)
        const url = instagramRuploadUrl('photo', uploadName)
        const params: JsonRecord = {
            retry_context: RETRY_CONTEXT,
            media_type: '1',
            xsharing_user_ids: '[]',
            upload_id: uploadId,
            image_compression: '{"lib_name":"moz","lib_version":"3.1.m","quality":"80"}'
        }
        if (purpose === 'album') params.is_sidecar = '1'
        const headers = this.ruploadHeaders(url, {
            'Accept-Encoding': 'gzip',
            'X-Instagram-Rupload-Params': JSON.stringify(params),
            X_FB_PHOTO_WATERFALL_ID: generateUuid(),
            'X-Entity-Type': meta.mimeType,
            'X-Entity-Name': uploadName,
            'X-Entity-Length': String(resolved.data.length),
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(resolved.data.length),
            Offset: '0'
        })
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers,
            body: resolved.data as unknown as BodyInit,
            signal: options.signal
        })
        if (!response.ok) throw await uploadError(response)
        return {
            uploadId,
            uploadName,
            width: meta.width,
            height: meta.height,
            duration: 0,
            kind: 'photo',
            response: await readJson(response)
        }
    }

    private async videoRupload(
        source: MediaUploadSource,
        options: MediaUploadOptions,
        purpose: 'feed' | 'story' | 'album' | 'igtv' | 'clip'
    ): Promise<UploadedMedia> {
        const resolved = await this.resolveSource(source, options)
        const meta = this.videoMetadata(resolved, options)
        const cover = await this.resolveCover(resolved, options)
        const uploadId = options.uploadId ?? this.newUploadId()
        const uploadName = this.uploadName(uploadId)
        const url = instagramRuploadUrl('video', uploadName)
        const params: JsonRecord = {
            retry_context: RETRY_CONTEXT,
            media_type: '2',
            xsharing_user_ids: JSON.stringify([this.deps.session.userId ?? '0']),
            upload_id: uploadId,
            upload_media_duration_ms: String(Math.round(meta.duration * 1000)),
            upload_media_width: String(meta.width),
            upload_media_height: String(meta.height)
        }
        if (purpose === 'album') params.is_sidecar = '1'
        if (purpose === 'igtv') params.is_igtv_video = '1'
        if (purpose === 'story') {
            params.extract_cover_frame = '1'
            params.content_tags = 'has-overlay'
            params.for_album = '1'
        }
        const baseHeaders: Record<string, string> = {
            'Accept-Encoding': 'gzip, deflate',
            'X-Instagram-Rupload-Params': JSON.stringify(params),
            X_FB_VIDEO_WATERFALL_ID: generateUuid(),
            ...(purpose === 'album' ? { 'Segment-Start-Offset': '0', 'Segment-Type': '3' } : {})
        }
        const probe = await this.deps.context.fetchImpl(url, {
            method: 'GET',
            headers: this.ruploadHeaders(url, baseHeaders),
            signal: options.signal
        })
        if (!probe.ok) throw await uploadError(probe, 'probe')
        const probeJson = await readJson(probe)
        const rawOffset = Number(probeJson.offset ?? 0)
        const offset = Number.isFinite(rawOffset)
            ? Math.min(Math.max(0, Math.floor(rawOffset)), resolved.data.length)
            : 0
        const body = resolved.data.subarray(offset)
        const response = await this.deps.context.fetchImpl(url, {
            method: 'POST',
            headers: this.ruploadHeaders(url, {
                ...baseHeaders,
                Offset: String(offset),
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(body.length),
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(body.length),
                'X-Entity-Type': resolved.mimeType
            }),
            body: body as unknown as BodyInit,
            signal: options.signal
        })
        if (!response.ok) throw await uploadError(response)
        return {
            uploadId,
            uploadName,
            width: meta.width,
            height: meta.height,
            duration: meta.duration,
            kind: 'video',
            cover,
            response: await readJson(response)
        }
    }

    /**
     * Resolve an upload source through the shared {@link MediaResolver}.
     * URL sources are downloaded with redirect handling, a size cap and the
     * private-host guard; local paths keep the historical `image/jpeg`
     * fallback for unidentified files.
     */
    private resolveSource(
        source: MediaUploadSource,
        options: MediaUploadOptions
    ): Promise<ResolvedMedia> {
        return new MediaResolver(this.deps.context.fetchImpl).resolve(source, {
            mimeType: options.mimeType,
            filename: options.filename
        })
    }

    private isVideoSource(source: MediaUploadSource, options: MediaUploadOptions): boolean {
        if (options.mimeType) return options.mimeType.startsWith('video/')
        if (typeof source === 'string') return /\.(mp4|mov|m4v)(?:[?#]|$)/i.test(source)
        const bytes = source instanceof Uint8Array ? source : new Uint8Array(source)
        return sniffMimeType(bytes)?.startsWith('video/') ?? false
    }

    /** Real photo dimensions from the image header (explicit fallback). */
    private photoMetadata(
        resolved: ResolvedMedia,
        options: MediaUploadOptions
    ): { width: number; height: number; mimeType: string } {
        const header = parseImageDimensions(resolved.data)
        const width = header?.width ?? options.width
        const height = header?.height ?? options.height
        if (!width || !height || width <= 0 || height <= 0) {
            throw new TypeError(
                'Photo upload requires real dimensions: a JPEG, PNG, WebP or GIF header, or explicit width/height'
            )
        }
        return {
            width: Math.floor(width),
            height: Math.floor(height),
            mimeType: header?.mimeType ?? resolved.mimeType
        }
    }

    /** Real video dimensions/duration from the MP4 header (explicit fallback). */
    private videoMetadata(
        resolved: ResolvedMedia,
        options: MediaUploadOptions
    ): { width: number; height: number; duration: number } {
        const video = parseMp4Metadata(resolved.data)
        const width = video.width ?? options.width
        const height = video.height ?? options.height
        const duration =
            video.durationMs !== undefined && video.durationMs > 0
                ? video.durationMs / 1000
                : options.duration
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
        return { width: Math.floor(width), height: Math.floor(height), duration }
    }

    /**
     * Real dimensions are mandatory: they come from the media header on
     * upload, or must be supplied explicitly to a configure call. There
     * is no invented default size.
     */
    private size(options: MediaUploadOptions): { width: number; height: number } {
        const { width, height } = options
        if (
            width === undefined ||
            height === undefined ||
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width <= 0 ||
            height <= 0
        ) {
            throw new TypeError(
                'Real width and height are required (read from the media header on upload, or passed explicitly)'
            )
        }
        return { width: Math.floor(width), height: Math.floor(height) }
    }

    /** Real duration in seconds; fractional values are preserved. */
    private duration(options: MediaUploadOptions): number {
        const { duration } = options
        if (duration === undefined || !Number.isFinite(duration) || duration <= 0) {
            throw new TypeError(
                'A real duration is required (read from the MP4 header on upload, or passed explicitly)'
            )
        }
        return duration
    }

    private ruploadHeaders(url: string, extra: Record<string, string>): Record<string, string> {
        return { ...this.deps.api.headers(url), ...extra }
    }

    private newUploadId(): string {
        return `${Date.now()}${Math.floor(Math.random() * 1000)}`
    }

    private uploadName(uploadId: string): string {
        return `${uploadId}_0_${generateUuid().replace(/-/g, '').slice(0, 10)}`
    }

    private commonData(options: MediaUploadOptions): JsonRecord {
        const device = this.deps.context.device
        const data: JsonRecord = {
            timezone_offset: String(this.deps.context.timezoneOffset),
            camera_model: device.model,
            camera_make: device.manufacturer,
            source_type: '4',
            caption: options.caption ?? '',
            usertags: serializeUsertags(options.usertags),
            location: serializeLocation(options.location),
            device: devicePayload(device),
            ...publishFields(options),
            ...(options.extraData ?? {})
        }
        if (options.hideFromFeed !== undefined)
            data.hide_from_feed = options.hideFromFeed ? '1' : '0'
        return data
    }

    private configureData(data: JsonRecord): JsonRecord {
        const { uuid, androidDeviceId } = this.deps.session.uuids
        const userId = this.deps.session.userId
        const withUser = userId ? { _uid: String(userId), ...data } : data
        return withDefaultData(withUser, uuid, androidDeviceId)
    }

    private configure(endpoint: string, data: JsonRecord): Promise<JsonRecord> {
        return this.deps.api
            .request(endpoint, { method: 'POST', data: this.configureData(data) })
            .then(asRecord)
    }
}
