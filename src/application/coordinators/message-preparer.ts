import { randomBytes, randomInt } from 'node:crypto'
import { basename } from 'node:path'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { withDefaultData } from '@application/ports/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import type {
    IGSendMessageContent,
    IGSendMessageOptions,
    IGMediaUploadResult,
    IGMediaViewMode,
    IGNativeVoiceEffectContext,
    IGRecipient,
    IGRecordingEffect
} from '@domain/types/message.js'
import { IGMessage } from '@domain/entities/message.js'
import { asRecord, compactJson } from '@utils/json.js'
import { IG_API_CONSTANTS } from '@infra/config/constants.js'
import {
    computeWaveform,
    defaultWaveform,
    extensionForMime,
    parseImageDimensions,
    parseMp4Metadata,
    resolveMedia,
    type ResolvedMedia
} from '@infra/media/media.js'
import { applyRecordingEffect } from '@infra/media/recording-effect.js'
import { devicePayload } from './content-shared.js'
import type { RuploadClient } from '@infra/media/rupload-client.js'

export interface MessagePreparerDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger: Logger
    readonly uploader: RuploadClient
    resolveThreadId(userIds: ReadonlyArray<string | number>): Promise<string | null>
}

export interface RecipientData {
    readonly data: Record<string, unknown>
    readonly threadId: string | null
    readonly userIds: string[]
}

export interface PreparedSend {
    readonly endpoint: string
    readonly data: Record<string, unknown>
    readonly signed: boolean
    readonly params?: Record<string, string | number | boolean | undefined | null>
    readonly clientContext: string
    readonly threadId: string | null
}

/**
 * Builds the request for a Direct send: recipient resolution, content
 * preparation (text, reaction, share, attachment upload) and visual-media
 * URL extraction. Extracted from `MessageCoordinator`; the sender owns the
 * retry/execute loop and the public `send*` surface, the facade keeps the
 * public API.
 */
export class MessagePreparer {
    public constructor(private readonly deps: MessagePreparerDependencies) {}

    public async prepare(
        to: IGRecipient,
        content: IGSendMessageContent,
        options: IGSendMessageOptions
    ): Promise<PreparedSend> {
        const resolved =
            typeof content === 'string' ? { type: 'text' as const, text: content } : content
        if (options.mentions?.length) {
            throw new TypeError(
                'Direct mentions are not supported by the current typed send flow; include mentions in message text when appropriate'
            )
        }
        const clientContext = options.clientContext ?? options.id ?? generateUuidLike()
        const navChain = options.navChain ?? IG_API_CONSTANTS.defaultDirectNavChain
        assertValidNavChain(navChain)
        const sendAttribute = options.sendAttribute ?? defaultSendAttribute(resolved.type)
        if (
            (resolved.type === 'text' || resolved.type === 'reply' || resolved.type === 'link') &&
            !TEXT_SEND_ATTRIBUTES.includes(sendAttribute)
        ) {
            throw new TypeError(
                `Unsupported sendAttribute="${sendAttribute}" for text messages; expected one of ${TEXT_SEND_ATTRIBUTES.join(', ')}`
            )
        }

        if (resolved.type === 'revoke') {
            const recipient = await this.resolveRecipient(to, true)
            if (!recipient.threadId) throw new TypeError('A thread is required to revoke a message')
            return {
                endpoint: `direct_v2/threads/${recipient.threadId}/items/${resolved.target}/delete/`,
                data: { _uuid: this.deps.session.uuids.uuid },
                signed: true,
                clientContext,
                threadId: recipient.threadId
            }
        }

        if (
            resolved.type === 'media_share' ||
            resolved.type === 'story_share' ||
            resolved.type === 'profile_share'
        ) {
            return this.prepareShare(resolved, to, options, clientContext, navChain)
        }

        if (resolved.type === 'sticker') {
            const recipient = await this.resolveRecipient(to, false)
            return {
                endpoint: 'direct_v2/threads/broadcast/generic_share/',
                data: {
                    ...this.baseData(recipient.data, sendAttribute, navChain, clientContext),
                    embedded_ent_type: '101',
                    json_params: compactJson({
                        sticker_id: `cutout_photo_${resolved.stickerPk}`,
                        embedded_ent_type: 101
                    })
                },
                signed: false,
                clientContext,
                threadId: recipient.threadId
            }
        }

        if (resolved.type === 'reels_audio_card') {
            const recipient = await this.resolveRecipient(to, false)
            return {
                endpoint: 'direct_v2/threads/broadcast/reels_audio_share/',
                data: {
                    ...this.baseData(recipient.data, sendAttribute, navChain, clientContext),
                    audio_id: String(resolved.audioId),
                    audio_cluster_id: String(resolved.audioId),
                    ...(resolved.audioAssetId
                        ? { audio_asset_id: String(resolved.audioAssetId) }
                        : {})
                },
                signed: false,
                clientContext,
                threadId: recipient.threadId
            }
        }

        const requireThread = resolved.type !== 'text' && resolved.type !== 'reply'
        const recipient = await this.resolveRecipient(to, requireThread)
        const base = this.baseData(recipient.data, sendAttribute, navChain, clientContext)

        if (resolved.type === 'reaction') {
            const target = normalizeQuote(resolved.target)
            const data: Record<string, unknown> = {
                ...base,
                item_type: 'reaction',
                reaction_type: resolved.reactionType ?? 'like',
                reaction_status: resolved.action ?? 'created',
                node_type: 'item',
                item_id: target?.id ?? String(resolved.target),
                emoji: resolved.emoji,
                reaction_action_source: options.actionSource ?? 'double_tap',
                send_attribution: 'message_reaction'
            }
            if (target?.clientContext) data.original_message_client_context = target.clientContext
            if (options.targetItemType) data.target_item_type = options.targetItemType
            return {
                endpoint: 'direct_v2/threads/broadcast/reaction/',
                data,
                signed: false,
                clientContext,
                threadId: recipient.threadId
            }
        }

        if (resolved.type === 'text' || resolved.type === 'reply' || resolved.type === 'link') {
            const text = resolved.text
            const explicitLinks =
                resolved.type === 'link' ? (resolved.links?.map(String) ?? []) : []
            const links = explicitLinks.length
                ? explicitLinks
                : (text.match(/https?:\/\/[^\s]+/g) ?? [])
            const isLink = links.length > 0 || text.includes('http')
            const data: Record<string, unknown> = { ...base }
            if (isLink) {
                data.link_text = text
                data.link_urls = JSON.stringify(links)
            } else {
                data.text = text
            }
            if (resolved.type === 'reply') {
                const quote = normalizeQuote(resolved.quote)
                data.replied_to_action_source = 'swipe'
                data.replied_to_item_id = quote?.id ?? ''
                data.replied_to_client_context = quote?.clientContext ?? ''
            }
            return {
                endpoint: `direct_v2/threads/broadcast/${isLink ? 'link' : 'text'}/`,
                data,
                signed: false,
                clientContext,
                threadId: recipient.threadId
            }
        }

        if (!recipient.threadId) throw new TypeError('A thread is required for media attachments')
        if (!('media' in resolved)) throw new TypeError('Unsupported Direct message content')
        return this.prepareAttachment(
            resolved,
            recipient.threadId,
            options,
            clientContext,
            navChain
        )
    }

    /** Extracts the best downloadable URL from a Direct visual/raven media payload when present. */
    public getVisualMediaUrl(message: IGMessage | Record<string, unknown>): string | null {
        if (message instanceof IGMessage) return message.getVisualMediaUrl()
        const raw = asRecord(message)
        const vm = asRecord(raw.visual_media ?? raw.raven_media)
        const media = asRecord(vm.media)
        const video = (Array.isArray(media.video_versions) ? media.video_versions : []).map(
            asRecord
        )
        video.sort(
            (a, b) =>
                Number(asRecord(a).width ?? 0) * Number(asRecord(a).height ?? 0) -
                Number(asRecord(b).width ?? 0) * Number(asRecord(b).height ?? 0)
        )
        for (const v of video) {
            const url = v.url
            if (typeof url === 'string' && url) return url
        }
        const candidates = asRecord(media.image_versions2).candidates
        const images = (Array.isArray(candidates) ? candidates : []).map(asRecord)
        images.sort(
            (a, b) =>
                Number(asRecord(a).width ?? 0) * Number(asRecord(a).height ?? 0) -
                Number(asRecord(b).width ?? 0) * Number(asRecord(b).height ?? 0)
        )
        for (const img of images) {
            const url = img.url
            if (typeof url === 'string' && url) return url
        }
        return null
    }

    /**
     * Uploads media through the Direct uploader and returns the attachment
     * identifiers. Shared by `prepareAttachment` and the sender's `upload()`.
     */
    public async uploadMedia(
        kind: 'image' | 'video' | 'audio' | 'document',
        media: ResolvedMedia,
        options: IGSendMessageOptions & { readonly viewMode?: IGMediaViewMode }
    ): Promise<{
        readonly result: IGMediaUploadResult
        readonly width?: number
        readonly height?: number
        readonly durationMs?: number
    }> {
        const data = media.data
        const now = Date.now()
        let entityName: string
        let uploadId: string

        if (kind === 'image') {
            entityName = `fb_uploader_${now}`
            uploadId = String(now)
        } else if (kind === 'video') {
            const hex = randomBytes(16).toString('hex')
            entityName = `${hex}-0-${data.length}-${now}-${now}`
            uploadId = String(randomInt(100_000_000_000, 999_999_999_999))
        } else if (kind === 'document') {
            entityName = documentEntityName(media.filename, media.mimeType, now)
            uploadId = String(now)
        } else {
            uploadId = String(now)
            entityName = `${uploadId}_0_${randomInt(-(2 ** 31), 2 ** 31)}`
        }

        const attachmentFbid = await this.deps.uploader.upload(kind, data, entityName, {
            mimeType: media.mimeType,
            signal: options.signal,
            ephemeralMediaViewMode: ephemeralMediaViewModeFor(options.viewMode)
        })
        const metadata: { width?: number; height?: number; durationMs?: number } =
            kind === 'video'
                ? parseMp4Metadata(data)
                : kind === 'image'
                  ? (parseImageDimensions(data) ?? {})
                  : {}
        const waveform =
            kind === 'audio'
                ? options.waveform
                    ? [...options.waveform]
                    : computeWaveform(data).length
                      ? computeWaveform(data)
                      : defaultWaveform()
                : undefined

        const result: IGMediaUploadResult = {
            attachmentFbid,
            uploadId,
            entityName,
            type: kind,
            mimeType: media.mimeType,
            width: options.width ?? metadata.width,
            height: options.height ?? metadata.height,
            durationMs: options.durationMs ?? metadata.durationMs,
            waveform
        }
        this.deps.logger.debug('direct media uploaded', { kind, entityName, attachmentFbid })
        return { result, width: result.width, height: result.height, durationMs: result.durationMs }
    }

    /** Applies a local recording effect to audio media in place. Shared with the sender's `upload()`. */
    public async applyEffect(
        media: ResolvedMedia,
        kind: 'image' | 'video' | 'audio' | 'document',
        effect?: IGRecordingEffect
    ): Promise<void> {
        if (kind !== 'audio' || !effect) return
        const processed = await applyRecordingEffect(effect, {
            data: media.data,
            mimeType: media.mimeType
        })
        media.data = Buffer.from(processed.data)
        if (processed.mimeType) media.mimeType = processed.mimeType
        if (processed.fileName) media.filename = processed.fileName
    }

    public async resolveRecipient(to: IGRecipient, requireThread: boolean): Promise<RecipientData> {
        let data: Record<string, unknown> = {}
        let threadId: string | null = null
        let userIds: string[] = []

        if (typeof to === 'string' || typeof to === 'number') {
            const value = String(to)
            if (value.startsWith('thread:')) threadId = value.slice(7)
            else if (value.startsWith('user:')) userIds = [value.slice(5)]
            else userIds = [value]
        } else if ('threadId' in to && to.threadId !== undefined) {
            threadId = String(to.threadId)
        } else if ('userId' in to) {
            userIds = [String(to.userId)]
        } else if ('userIds' in to) {
            userIds = to.userIds.map(String)
        } else if ('id' in to) {
            threadId = to.threadId ? String(to.threadId) : null
            if (!threadId) throw new TypeError('Message is not bound to a thread')
        }

        // A bare string/number recipient is a user id. Direct thread ids
        // are far longer than any user pk, so a thread id passed bare (or
        // as userId) would reach the server as a nonexistent recipient
        // and fail with a generic status error. Fail locally instead,
        // naming the explicit thread form.
        for (const userId of userIds) {
            if (/^\d{25,}$/.test(userId)) {
                throw new TypeError(
                    'Recipient looks like a Direct thread id, not a user id; ' +
                        'pass { threadId } (or "thread:<id>") to send to a thread'
                )
            }
        }

        if (threadId) data = { thread_ids: jsonIds([threadId]) }
        else if (userIds.length) data = { recipient_users: `[${jsonIds(userIds)}]` }

        if (requireThread && !threadId && userIds.length) {
            const resolved = await this.deps.resolveThreadId(userIds)
            if (!resolved) throw new TypeError('No Direct thread exists for these participants')
            threadId = String(resolved)
            data = { thread_ids: jsonIds([threadId]) }
        }

        return {
            data,
            threadId,
            userIds: threadId ? [] : userIds
        }
    }

    private async prepareAttachment(
        content: Extract<
            IGSendMessageContent,
            { readonly type: 'image' | 'video' | 'audio' | 'document' }
        >,
        threadId: string,
        options: IGSendMessageOptions,
        clientContext: string,
        navChain: string
    ): Promise<PreparedSend> {
        const media = await resolveMedia(content.media, this.deps.context.fetchImpl)
        if (content.mimetype) media.mimeType = content.mimetype
        if (content.fileName) media.filename = content.fileName
        const kind: 'image' | 'video' | 'audio' | 'document' = content.type
        const nativeEffect = options.nativeVoiceEffect ?? content.nativeVoiceEffect
        if (nativeEffect && kind !== 'audio') {
            throw new TypeError('Native voice effects are only supported for audio messages')
        }
        await this.applyEffect(
            media,
            kind,
            resolveRecordingEffect(
                options,
                content.recordingEffect ?? content.voiceEffect,
                nativeEffect
            )
        )
        const viewMode = resolveMediaViewMode(options, content.viewOnce, content.viewMode)
        if (viewMode !== 'permanent' && kind !== 'image' && kind !== 'video') {
            throw new TypeError(
                'Disappearing view modes are only supported for image and video media'
            )
        }
        const upload = await this.uploadMedia(kind, media, { ...options, viewMode })
        const { attachmentFbid, uploadId, waveform } = upload.result
        const recipientData = { thread_ids: jsonIds([threadId]) }

        if (kind === 'image') {
            if (viewMode !== 'permanent') {
                const data = {
                    ...this.baseData(recipientData, 'inbox', navChain, clientContext),
                    attachment_fbid: attachmentFbid,
                    allow_full_aspect_ratio: 'true',
                    view_mode: viewMode,
                    original_media_type: '1',
                    upload_id: uploadId
                }
                return {
                    endpoint: 'direct_v2/threads/broadcast/raven_attachment/',
                    data,
                    signed: false,
                    clientContext,
                    threadId
                }
            }
            const data = {
                ...this.baseData(recipientData, 'inbox', navChain, clientContext),
                attachment_fbid: attachmentFbid,
                allow_full_aspect_ratio: 'true'
            }
            return {
                endpoint: 'direct_v2/threads/broadcast/photo_attachment/',
                data,
                signed: false,
                clientContext,
                threadId
            }
        }

        if (kind === 'video') {
            const width = options.width ?? upload.width
            const height = options.height ?? upload.height
            const durationMs = options.durationMs ?? upload.durationMs
            if (!width || !height || !durationMs) {
                throw new TypeError(
                    'Direct video requires real width, height and duration (from the MP4 header or explicit options)'
                )
            }
            const duration = Math.max(0.1, durationMs / 1000)
            const data = {
                ...this.baseData(recipientData, 'direct_composer', navChain, clientContext),
                recipient_users: '[]',
                view_mode: viewMode,
                has_camera_metadata: '1',
                camera_entry_point: '3',
                reshare_mode: 'allow_reshare',
                original_media_type: '2',
                camera_session_id: generateUuidLike(),
                attachment_fbid: attachmentFbid,
                include_e2ee_mentioned_user_list: '1',
                hide_from_profile_grid: 'false',
                timezone_offset: String(this.deps.context.timezoneOffset),
                client_shared_at: String(Math.floor(Date.now() / 1000)),
                configure_mode: '2',
                source_type: '3',
                camera_position: 'back',
                video_result: attachmentFbid,
                _uid: this.deps.session.userId ?? '0',
                composition_id: generateUuidLike(),
                creation_surface: 'camera',
                has_ig_camera_edits: 'false',
                capture_type: 'normal',
                audience: 'default',
                upload_id: uploadId,
                client_timestamp: String(Math.floor(Date.now() / 1000)),
                media_transformation_info: JSON.stringify({
                    width: String(width),
                    height: String(height),
                    x_transform: '0',
                    y_transform: '0',
                    zoom: '1.0',
                    rotation: '0',
                    background_coverage: '0'
                }),
                clips: [{ length: duration, source_type: '3', camera_position: 'back' }],
                poster_frame_index: 0,
                length: duration,
                audio_muted: false,
                edits: { filter_type: 0, filter_strength: 1.0 },
                extra: { source_width: width, source_height: height },
                device: devicePayload(this.deps.session.deviceSettings)
            }
            return {
                endpoint: 'direct_v2/threads/broadcast/raven_attachment/?video=1',
                data,
                signed: true,
                clientContext,
                threadId
            }
        }

        if (kind === 'document') {
            // Experimental: the file_attachment wire shape is not yet
            // confirmed against a live account; ids here are the real
            // upload ids so a live check only has to confirm the shape.
            const data = {
                ...this.baseData(recipientData, 'inbox', navChain, clientContext),
                attachment_fbid: attachmentFbid,
                allow_full_aspect_ratio: 'true',
                upload_id: uploadId
            }
            return {
                endpoint: 'direct_v2/threads/broadcast/file_attachment/',
                data,
                signed: false,
                clientContext,
                threadId
            }
        }

        const context: IGNativeVoiceEffectContext = {
            effect: nativeEffect?.effect ?? 'chipmunk',
            threadId,
            attachmentFbid,
            uploadId
        }
        const nativeFields = nativeEffect ? await nativeEffect.mapper.map(context) : {}
        const data = {
            ...this.baseData(recipientData, 'inbox', navChain, clientContext),
            attachment_fbid: attachmentFbid,
            waveform: JSON.stringify(waveform ?? defaultWaveform()),
            waveform_sampling_frequency_hz: '10',
            upload_id: uploadId,
            offline_threading_id: clientContext,
            ...nativeFields
        }
        return {
            endpoint: 'direct_v2/threads/broadcast/voice_attachment/',
            data,
            signed: false,
            clientContext,
            threadId
        }
    }

    private prepareShare(
        content: Extract<
            IGSendMessageContent,
            { readonly type: 'media_share' | 'story_share' | 'profile_share' }
        >,
        to: IGRecipient,
        options: IGSendMessageOptions,
        clientContext: string,
        navChain: string
    ): Promise<PreparedSend> {
        // Shares accept either a thread or a list of user recipients.
        return this.resolveRecipient(to, false).then((recipient) => {
            const threadId = recipient.threadId
            const recipientData = recipient.data
            const data = this.baseData(
                recipientData,
                options.sendAttribute ?? 'feed_timeline',
                navChain,
                clientContext
            )
            const target = String(content.target)

            if (content.type === 'media_share') {
                data.media_id = target
                data.inventory_source =
                    options.sendAttribute === 'inbox' ? 'media_or_ad' : 'media_or_ad'
                return {
                    endpoint: `direct_v2/threads/broadcast/media_share/?media_type=${content.mediaType ?? 'photo'}`,
                    data,
                    signed: false,
                    clientContext,
                    threadId
                }
            }
            if (content.type === 'story_share') {
                data.send_attribution = 'reel_feed_timeline'
                data.reel_id = numericId(target)
                data.containermodule = 'reel_feed_timeline'
                data.story_media_id = target
                return {
                    endpoint: 'direct_v2/threads/broadcast/story_share/',
                    data,
                    signed: false,
                    clientContext,
                    threadId
                }
            }
            data.profile_user_id = target
            data.send_attribution = 'profile'
            return {
                endpoint: 'direct_v2/threads/broadcast/profile/',
                data,
                signed: false,
                clientContext,
                threadId
            }
        })
    }

    private baseData(
        recipient: Record<string, unknown>,
        sendAttribute: string,
        navChain: string,
        clientContext: string
    ): Record<string, unknown> {
        return withDefaultData(
            {
                action: 'send_item',
                is_x_transport_forward: 'false',
                send_silently: 'false',
                is_shh_mode: '0',
                send_attribution: sendAttribute,
                client_context: clientContext,
                mutation_token: clientContext,
                btt_dual_send: 'false',
                nav_chain: navChain,
                is_ae_dual_send: 'false',
                offline_threading_id: clientContext,
                ...recipient
            },
            this.deps.session.uuids.uuid,
            this.deps.session.uuids.androidDeviceId
        )
    }
}

/** Normalize a quote/reaction target to the id (and client context) it refers to. */
export const normalizeQuote = (
    value: unknown
): { readonly id: string; readonly clientContext?: string } | null => {
    if (value === undefined || value === null) return null
    if (value instanceof IGMessage) return { id: value.id, clientContext: value.clientContext }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
        return { id: String(value) }
    }
    if (typeof value === 'object' && 'id' in value) {
        const record = value as Record<string, unknown>
        return {
            id: String(record.id ?? ''),
            clientContext:
                record.clientContext === undefined ? undefined : String(record.clientContext)
        }
    }
    return null
}

/** Resolve the local effect while rejecting ambiguous local/native combinations. */
export const resolveRecordingEffect = (
    options: IGSendMessageOptions,
    fallback?: IGRecordingEffect,
    nativeEffect?: IGSendMessageOptions['nativeVoiceEffect']
): IGRecordingEffect | undefined => {
    if (nativeEffect && (options.recordingEffect || options.voiceEffect || fallback)) {
        throw new TypeError('Native and local voice effects cannot be combined')
    }
    return options.recordingEffect ?? options.voiceEffect ?? fallback
}

/** Normalize disappearing media options and reject unsupported combinations. */
const resolveMediaViewMode = (
    options: IGSendMessageOptions,
    contentViewOnce?: boolean,
    contentViewMode?: IGMediaViewMode
): IGMediaViewMode => {
    const viewOnce = options.viewOnce ?? contentViewOnce
    const viewMode = options.viewMode ?? contentViewMode
    if (viewOnce && viewMode && viewMode !== 'once') {
        throw new TypeError('viewOnce conflicts with viewMode')
    }
    const resolved = viewMode ?? (viewOnce ? 'once' : 'permanent')
    if (resolved !== 'permanent' && resolved !== 'once' && resolved !== 'replayable') {
        throw new TypeError('Unsupported viewMode')
    }
    return resolved
}

const ephemeralMediaViewModeFor = (
    viewMode: IGMediaViewMode | undefined
): '0' | '1' | '2' | undefined => {
    if (!viewMode || viewMode === 'permanent') return undefined
    return viewMode === 'once' ? '0' : '1'
}

const TEXT_SEND_ATTRIBUTES: readonly string[] = ['message_button', 'inbox_search', 'inbox']

const assertValidNavChain = (navChain: string): void => {
    if (
        typeof navChain !== 'string' ||
        navChain.length === 0 ||
        navChain !== navChain.trim() ||
        [...navChain].some((char) => {
            const code = char.codePointAt(0) ?? 0
            return code < 32 || code > 126
        })
    ) {
        throw new TypeError(
            'navChain must be non-empty printable ASCII without leading or trailing whitespace'
        )
    }
}

const defaultSendAttribute = (type: string): string => {
    if (type === 'reaction') return 'message_reaction'
    if (type === 'text' || type === 'reply') return 'message_button'
    if (type === 'video') return 'direct_composer'
    return 'inbox'
}

export const generateUuidLike = (): string => {
    const bytes = randomBytes(16)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = bytes.toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Emit numeric IDs as raw JSON numbers without losing precision for large thread IDs. */
const jsonIds = (ids: ReadonlyArray<string | number>): string =>
    `[${ids.map((id) => jsonId(String(id))).join(',')}]`

const jsonId = (value: string): string =>
    /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : JSON.stringify(value)

const numericId = (value: string): string | number =>
    /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : value

export const mediaTypeFromMime = (mimeType: string): 'image' | 'video' | 'audio' | 'document' => {
    if (mimeType.startsWith('image/')) return 'image'
    if (mimeType.startsWith('video/')) return 'video'
    if (mimeType.startsWith('audio/')) return 'audio'
    return 'document'
}

/** Build a display-safe attachment name, preserving or inferring the extension. */
const documentEntityName = (filename: string, mimeType: string, now: number): string => {
    const base = basename(filename || '')
        .replace(/[^\w.\-() ]+/g, '_')
        .trim()
    const extension = extensionForMime(mimeType)
    if (!base || base === 'media.bin' || /^\.+$/.test(base)) {
        return extension ? `document_${now}.${extension}` : `document_${now}`
    }
    if (/\.[a-z0-9]+$/i.test(base) || !extension) return base
    return `${base}.${extension}`
}
