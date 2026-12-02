import { randomBytes, randomInt } from 'node:crypto'
import type { Logger } from '../ports/logger.js'
import type { PrivateApi, RequestContext } from '../../infrastructure/http/private-api.js'
import { withDefaultData } from '../ports/private-api.js'
import type { IGMessageActions } from '../../domain/ports/message-actions.js'
import type { SessionData } from '../../domain/types/session.js'
import type {
    IGSendMessageContent,
    IGSendMessageOptions,
    IGSendMusicStickerMessage,
    IGSendReelsAudioCardMessage,
    IGMediaInput,
    IGMediaUploadResult,
    IGMessagePublishResult,
    IGQuote,
    IGNativeVoiceEffectContext,
    IGRecipient,
    IGRecordingEffect,
    IGStickerUploadResult,
    IGMediaViewMode,
    IGMusicCardOptions,
    IGMusicStickerOptions,
    IGReelsAudioCardOptions
} from '../../domain/types/message.js'
import { IGMessage } from '../../domain/entities/message.js'
import { retryOperation } from '../../core/retry.js'
import { isRetryableSendError, validateSendOptions } from '../../utils/validation.js'
import { asRecord, compactJson } from '../../utils/json.js'
import { IG_API_CONSTANTS } from '../../infrastructure/config/constants.js'
import {
    computeWaveform,
    defaultWaveform,
    parseMp4Metadata,
    resolveMedia,
    type ResolvedMedia
} from '../../infrastructure/media/media.js'
import { applyRecordingEffect } from '../../infrastructure/media/recording-effect.js'
import type { RuploadClient } from '../../infrastructure/media/rupload-client.js'
import type {
    CutoutStickerClient,
    CutoutStickerOptions
} from '../../infrastructure/media/cutout-sticker-client.js'

export interface MessageCoordinatorDependencies {
    readonly api: PrivateApi
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger: Logger
    readonly uploader: RuploadClient
    readonly stickers: CutoutStickerClient
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
    readonly ackTimeoutMs?: number
    emit(event: string, payload: unknown): void
    resolveThreadId(userIds: ReadonlyArray<string | number>): Promise<string | null>
}

interface RecipientData {
    readonly data: Record<string, unknown>
    readonly threadId: string | null
    readonly userIds: string[]
}

interface PreparedSend {
    readonly endpoint: string
    readonly data: Record<string, unknown>
    readonly signed: boolean
    readonly params?: Record<string, string | number | boolean | undefined | null>
    readonly clientContext: string
    readonly threadId: string | null
}

/** Unified Direct messaging API with a single typed `send(...)` entry point. */
export class MessageCoordinator {
    private readonly actions: IGMessageActions

    public constructor(private readonly deps: MessageCoordinatorDependencies) {
        this.actions = {
            sendReply: (to, quote, text, options) => this.sendReply(to, quote, text, options),
            react: (threadId, messageId, emoji, action) =>
                this.react(threadId, messageId, emoji, action),
            unsend: (threadId, messageId) => this.unsend(threadId, messageId)
        }
    }

    /**
     * Sends a Direct message with the unified content contract.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { IGSendMessageContent } content - Message content to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public async send(
        to: IGRecipient,
        content: IGSendMessageContent,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        validateSendOptions({
            ackTimeoutMs: options.ackTimeoutMs ?? this.deps.ackTimeoutMs,
            maxAttempts: options.maxAttempts ?? this.deps.maxAttempts,
            retryDelayMs: options.retryDelayMs ?? this.deps.retryDelayMs
        })
        const resolvedContent =
            typeof content === 'string' ? { type: 'text' as const, text: content } : content
        const prepared = await this.prepare(to, resolvedContent, options)
        const attempts = options.maxAttempts ?? this.deps.maxAttempts ?? 1
        const retryDelayMs = options.retryDelayMs ?? this.deps.retryDelayMs ?? 0
        const ackTimeoutMs = options.ackTimeoutMs ?? this.deps.ackTimeoutMs

        const result = await retryOperation(() => this.execute(prepared, options, ackTimeoutMs), {
            maxAttempts: attempts,
            retryDelayMs,
            isRetryable: isRetryableSendError,
            onRetry: (error, attempt) => {
                this.deps.logger.warn('retrying direct send', {
                    attempt,
                    endpoint: prepared.endpoint,
                    error: (error as Error).message
                })
            }
        })
        if (!options.quiet) {
            if (resolvedContent.type === 'reaction') {
                this.deps.emit('message_reaction', {
                    threadId: result.threadId,
                    messageId: reactionTargetId(resolvedContent.target),
                    emoji: resolvedContent.emoji,
                    action: resolvedContent.action ?? 'created',
                    success: result.status === 'ok'
                })
            } else {
                this.deps.emit('message_send', result)
            }
        }
        return result
    }

    /**
     * Sends a plain text Direct message.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } text - Text to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendText(
        to: IGRecipient,
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(to, { type: 'text', text }, options)
    }

    /**
     * Sends a text reply quoting an existing Direct message.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { IGQuote } quote - Message or identifier to quote.
     * @param { string } text - Reply text to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendReply(
        to: IGRecipient,
        quote: IGQuote,
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        const normalized = this.normalizeQuote(quote)
        if (!normalized) throw new TypeError('A quote is required for sendReply')
        return this.send(to, { type: 'reply', text, quote: normalized }, options)
    }

    /**
     * Sends a local audio file as a Direct voice attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } filePath - Local audio file path to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendAudioFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(
            to,
            { type: 'audio', media: filePath, ...pickMediaOptions(options) },
            options
        )
    }

    /**
     * Downloads an audio URL and sends it as a Direct voice attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } url - Audio URL to download and send.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public async sendAudioFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        return this.send(
            to,
            {
                type: 'audio',
                media: media.data,
                mimetype: options.mimetype ?? media.mimeType,
                fileName: options.fileName ?? media.filename,
                ...pickMediaOptions(options)
            },
            options
        )
    }

    public sendImageFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(
            to,
            { type: 'image', media: filePath, ...pickMediaOptions(options) },
            options
        )
    }

    public async sendImageFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        return this.send(
            to,
            { type: 'image', media: media.data, ...pickMediaOptions(options) },
            options
        )
    }

    public sendVideoFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(
            to,
            { type: 'video', media: filePath, ...pickMediaOptions(options) },
            options
        )
    }

    public async sendVideoFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        return this.send(
            to,
            { type: 'video', media: media.data, ...pickMediaOptions(options) },
            options
        )
    }

    /**
     * Sends a reaction to a Direct message.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { IGQuotableMessage | string | number } target - Target message to react to.
     * @param { string } emoji - Reaction emoji to be sent.
     * @param { 'created' | 'deleted' } [action='created'] - Reaction action to perform.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendReaction(
        to: IGRecipient,
        target: string | number | IGMessage,
        emoji = '❤',
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(
            to,
            { type: 'reaction', emoji, target: this.normalizeQuote(target) ?? String(target) },
            options
        )
    }

    /**
     * Reacts to a Direct message in a known thread.
     * @param { string | number } threadId - Thread identifier containing the message.
     * @param { string | number } messageId - Message identifier to react to.
     * @param { string } emoji - Reaction emoji to be sent.
     * @param { 'created' | 'deleted' } [action='created'] - Reaction action to perform.
     * @returns { Promise<boolean> } True when the reaction request succeeds.
     */
    public async react(
        threadId: string | number,
        messageId: string | number,
        emoji = '❤',
        action: 'created' | 'deleted' = 'created'
    ): Promise<boolean> {
        const result = await this.send(
            { threadId },
            { type: 'reaction', emoji, target: String(messageId), action },
            { quiet: true }
        )
        const success = result.status === 'ok'
        this.deps.emit('message_reaction', {
            threadId: result.threadId ?? String(threadId),
            messageId: String(messageId),
            emoji,
            action,
            success
        })
        return success
    }

    /**
     * Revokes a Direct message from a thread.
     * @param { string | number } threadId - Thread identifier containing the message.
     * @param { string | number } messageId - Message identifier to revoke.
     * @returns { Promise<boolean> } True when the revoke request succeeds.
     */
    public async unsend(threadId: string | number, messageId: string | number): Promise<boolean> {
        const result = await this.send(
            { threadId },
            { type: 'revoke', target: String(messageId) },
            { quiet: true }
        )
        const success = result.status === 'ok'
        this.deps.emit('revoke_message', { threadId, messageId, success })
        return success
    }

    /**
     * Marks a Direct message as seen in a thread.
     * @param { string | number } threadId - Thread identifier containing the message.
     * @param { string | number } messageId - Message identifier to mark as seen.
     * @returns { Promise<boolean> } True when the seen request succeeds.
     */
    public async sendSeen(
        threadId: string | number,
        messageId: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<boolean> {
        const { api, session } = this.deps
        const token = options.clientContext ?? options.id ?? generateUuidLike()
        await api.request(
            `direct_v2/threads/${threadId}/items/${messageId}/seen/`,
            {
                action: 'mark_seen',
                client_context: token,
                _uuid: session.uuids.uuid,
                offline_threading_id: token,
                thread_id: String(threadId)
            },
            { signed: false }
        )
        if (!options.quiet) {
            this.deps.emit('message_seen', {
                threadId: String(threadId),
                messageId: String(messageId),
                clientContext: token
            })
        }
        return true
    }

    /**
     * Marks a Direct thread as unread.
     * @param { string | number } threadId - Thread identifier to mark as unread.
     * @returns { Promise<boolean> } True when the unread request succeeds.
     */
    public async markUnread(threadId: string | number): Promise<boolean> {
        await this.deps.api.request(`direct_v2/threads/${threadId}/mark_unread/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    /**
     * Uploads a cutout sticker source image.
     * @param { IGMediaInput } image - Image media to upload as a sticker.
     * @param { CutoutStickerOptions } [options] - Optional sticker upload options.
     * @returns { Promise<IGStickerUploadResult> } Sticker upload result.
     */
    public uploadSticker(
        source: Parameters<CutoutStickerClient['upload']>[0],
        options: CutoutStickerOptions = {}
    ): Promise<IGStickerUploadResult> {
        return this.deps.stickers.upload(source, options)
    }

    /**
     * Sends a local image file as a Direct cutout sticker.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } filePath - Local image file path to be sent.
     * @param { IGSendMessageOptions & CutoutStickerOptions } [options] - Optional send and sticker options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public async sendStickerFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        const sticker = await this.uploadSticker(filePath, options)
        return this.send(to, { type: 'sticker', stickerPk: sticker.stickerPk }, options)
    }

    /**
     * Downloads an image URL and sends it as a Direct cutout sticker.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } url - Image URL to download and send.
     * @param { IGSendMessageOptions & CutoutStickerOptions } [options] - Optional send and sticker options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public async sendStickerFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        const sticker = await this.uploadSticker(
            { data: media.data, mimeType: media.mimeType, filename: media.filename },
            options
        )
        return this.send(to, { type: 'sticker', stickerPk: sticker.stickerPk }, options)
    }

    /**
     * Sends an uploaded cutout sticker by attachment identifier.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } attachmentFbid - Sticker attachment identifier to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendCutoutSticker(
        to: IGRecipient,
        stickerPk: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(to, { type: 'sticker', stickerPk }, options)
    }

    /**
     * Envia o card de áudio do Reels pelo broadcast `reels_audio_share`.
     * Este é o card nativo que aparece como compartilhamento de áudio do Reels.
     * @param { IGRecipient } to - Destinatário: thread, usuário ou lista de usuários.
     * @param { string | number | Record<string, unknown> } source - Id do cluster de áudio ou faixa retornada por `client.notes.directMusicTracks()`.
     * @param { IGSendMessageOptions & IGReelsAudioCardOptions } [options] - Opções de envio e sobrescrita de ids.
     * @returns { Promise<IGMessagePublishResult> } Resultado com status e identificadores.
     */
    public async sendReelsAudioCard(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGReelsAudioCardOptions = {}
    ): Promise<IGMessagePublishResult> {
        const track = typeof source === 'object' ? asRecord(source) : null
        const rawClusterId =
            options.audioClusterId ??
            options.audioId ??
            track?.audio_cluster_id ??
            track?.cluster_id ??
            (typeof source === 'string' || typeof source === 'number' ? source : undefined)
        const rawAssetId =
            options.audioAssetId ?? track?.audio_asset_id ?? track?.audio_id ?? track?.id
        if (
            (typeof rawClusterId !== 'string' && typeof rawClusterId !== 'number') ||
            (typeof rawClusterId === 'string' && rawClusterId.length === 0)
        ) {
            throw new TypeError(
                'Reels audio card requires an audio cluster id (use `audio_cluster_id` from a track)'
            )
        }
        const content: IGSendReelsAudioCardMessage = {
            type: 'reels_audio_card',
            audioId: rawClusterId,
            audioAssetId:
                typeof rawAssetId === 'string' || typeof rawAssetId === 'number'
                    ? rawAssetId
                    : undefined
        }
        return this.send(to, content, options)
    }

    /**
     * Envia o sticker/card de música do Direct (Stickers → Música) como `generic_xma`.
     * O item enviado tem `item_type: placeholder` e `sticker_type: music_sticker`.
     * @param { IGRecipient } to - Destinatário: thread, usuário ou lista de usuários.
     * @param { string | number | Record<string, unknown> } source - Id do cluster de áudio ou faixa retornada por `client.notes.directMusicTracks()`.
     * @param { IGSendMessageOptions & IGMusicStickerOptions } [options] - Opções de envio e campos do XMA.
     * @returns { Promise<IGMessagePublishResult> } Resultado com status e identificadores.
     */
    public async sendMusicSticker(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGMusicStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        const track = typeof source === 'object' ? asRecord(source) : null
        const rawClusterId =
            options.audioClusterId ??
            options.audioId ??
            track?.audio_cluster_id ??
            track?.cluster_id ??
            (typeof source === 'string' || typeof source === 'number' ? source : undefined)
        if (
            (typeof rawClusterId !== 'string' && typeof rawClusterId !== 'number') ||
            (typeof rawClusterId === 'string' && rawClusterId.length === 0)
        ) {
            throw new TypeError(
                'Music sticker requires an audio cluster id (use `audio_cluster_id` from a track)'
            )
        }
        const rawAssetId =
            options.audioAssetId ?? track?.audio_asset_id ?? track?.audio_id ?? track?.id
        const rawContentId = options.contentId ?? track?.content_id
        const rawAttachmentId = options.attachmentId
        const content: IGSendMusicStickerMessage = {
            type: 'music_sticker',
            audioId: rawClusterId,
            audioAssetId:
                typeof rawAssetId === 'string' || typeof rawAssetId === 'number'
                    ? rawAssetId
                    : undefined,
            contentId:
                typeof rawContentId === 'string' || typeof rawContentId === 'number'
                    ? rawContentId
                    : undefined,
            attachmentId:
                typeof rawAttachmentId === 'string' || typeof rawAttachmentId === 'number'
                    ? rawAttachmentId
                    : undefined,
            title: options.title ?? firstStringValue(track?.title ?? track?.track_name),
            artist: options.artist ?? firstStringValue(track?.display_artist ?? track?.artist_name),
            previewUrl:
                options.previewUrl ??
                firstStringValue(track?.cover_artwork_uri ?? track?.preview_url),
            previewWidth: options.previewWidth,
            previewHeight: options.previewHeight,
            previewMimeType: options.previewMimeType,
            targetUrl: options.targetUrl,
            startTimeMs: options.startTimeMs,
            durationMs: options.durationMs,
            xma: options.xma
        }
        return this.send(to, content, options)
    }

    /**
     * Alias compatível: envia o card de áudio do Reels (`reels_audio_share`).
     * Para o sticker de música do Direct (Stickers → Música), use `sendMusicSticker()`.
     */
    public sendMusicCard(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGMusicCardOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sendReelsAudioCard(to, source, options)
    }

    /**
     * Fetches the sticker tray for the current account.
     * @returns { Promise<Record<string, unknown>> } Sticker tray payload.
     */
    public stickerTray(): Promise<Record<string, unknown>> {
        return this.deps.stickers.tray()
    }

    /** Pre-upload media once and reuse the returned attachment id. */
    public async upload(
        source: IGMediaInput,
        options: IGSendMessageOptions & { readonly type?: 'image' | 'video' | 'audio' } = {}
    ): Promise<IGMediaUploadResult> {
        const media = await resolveMedia(source, this.deps.context.fetchImpl)
        const type = options.type ?? mediaTypeFromMime(media.mimeType)
        if (options.nativeVoiceEffect) {
            throw new TypeError('Native voice effects require a send with a recipient')
        }
        await this.applyEffect(
            media,
            type,
            resolveRecordingEffect(options, undefined, options.nativeVoiceEffect)
        )
        const info = await this.uploadMedia(type, media, options)
        this.deps.emit('media_upload', {
            type: info.result.type,
            attachmentFbid: info.result.attachmentFbid,
            uploadId: info.result.uploadId,
            entityName: info.result.entityName
        })
        return info.result
    }

    private async waitForCutoutSticker(stickerPk: string): Promise<void> {
        const pk = stickerPk.split('_')[0] ?? stickerPk
        const delays = [0, 1500, 2000, 3000, 4000, 5000, 5000]
        for (const delay of delays) {
            if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
            try {
                const response = await this.deps.api.request(`media/${pk}/info/`)
                const items = Array.isArray(response.items) ? response.items : []
                const media =
                    items[0] && typeof items[0] === 'object'
                        ? (items[0] as Record<string, unknown>)
                        : response.media
                const record =
                    media && typeof media === 'object' && !Array.isArray(media)
                        ? (media as Record<string, unknown>)
                        : null
                const decision = String(record?.integrity_review_decision ?? '').toLowerCase()
                if (!decision || decision !== 'pending') return
            } catch {
                return
            }
        }
    }

    private async applyEffect(
        media: ResolvedMedia,
        kind: 'image' | 'video' | 'audio',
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

    private async execute(
        prepared: PreparedSend,
        options: IGSendMessageOptions,
        ackTimeoutMs?: number
    ): Promise<IGMessagePublishResult> {
        const request = () =>
            this.deps.api.request(prepared.endpoint, {
                data: prepared.data,
                signed: prepared.signed,
                params: prepared.params,
                headers: options.headers as Record<string, string> | undefined,
                signal:
                    options.signal ?? (ackTimeoutMs ? AbortSignal.timeout(ackTimeoutMs) : undefined)
            })

        let response: Record<string, unknown>
        try {
            response = await request()
        } catch (error) {
            if (isCutoutStickerPendingSendError(prepared, error)) {
                await new Promise((resolve) => setTimeout(resolve, 6000))
                response = await request()
            } else {
                throw error
            }
        }

        const rawPayload = response.payload
        const message = isRecord(rawPayload)
            ? new IGMessage(
                  {
                      ...rawPayload,
                      thread_id: rawPayload.thread_id ?? prepared.threadId ?? undefined
                  },
                  this.actions
              )
            : undefined
        return {
            id: message?.id ?? prepared.clientContext,
            threadId: message?.threadId ?? prepared.threadId,
            attempts: 1,
            status: String(response.status ?? 'ok'),
            clientContext: prepared.clientContext,
            message
        }
    }

    private async prepare(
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
        const sendAttribute = options.sendAttribute ?? defaultSendAttribute(resolved.type)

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

        if (resolved.type === 'music_sticker') {
            const recipient = await this.resolveRecipient(to, false)
            return {
                endpoint: 'direct_v2/threads/broadcast/generic_share/',
                data: {
                    ...this.baseData(recipient.data, sendAttribute, navChain, clientContext),
                    share_type: 'music',
                    json_params: compactJson(musicStickerPayload(resolved))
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
            const target = this.normalizeQuote(resolved.target)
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
            const data: Record<string, unknown> = { ...base }
            if (links.length) {
                data.link_text = text
                data.link_urls = JSON.stringify(links)
            } else {
                data.text = text
            }
            if (resolved.type === 'reply') {
                const quote = this.normalizeQuote(resolved.quote)
                data.replied_to_action_source = 'swipe'
                data.replied_to_item_id = quote?.id ?? ''
                data.replied_to_client_context = quote?.clientContext ?? ''
            }
            return {
                endpoint: `direct_v2/threads/broadcast/${links.length ? 'link' : 'text'}/`,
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
        if (content.type === 'document') {
            throw new TypeError(
                'Direct document/file attachments are not supported by the current private API flow; use image, video, or audio'
            )
        }
        const kind = mediaTypeFromMime(media.mimeType)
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
        if (viewMode !== 'permanent' && kind === 'audio') {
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
            const width = options.width ?? upload.width ?? 720
            const height = options.height ?? upload.height ?? 1280
            const durationMs = options.durationMs ?? upload.durationMs ?? 1000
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
                timezone_offset: '0',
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
                    zoom: '1',
                    rotation: '0',
                    background_coverage: '0'
                }),
                clips: [{ length: duration, source_type: '3', camera_position: 'back' }],
                poster_frame_index: 0,
                length: duration,
                audio_muted: false,
                edits: { filter_type: 0, filter_strength: 1.0 },
                extra: { source_width: width, source_height: height },
                device: {
                    manufacturer: 'Google',
                    model: 'sdk_gphone_arm64',
                    android_version: 30,
                    android_release: '11'
                }
            }
            return {
                endpoint: 'direct_v2/threads/broadcast/raven_attachment/?video=1',
                data,
                signed: true,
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

    private async resolveRecipient(
        to: IGRecipient,
        requireThread: boolean
    ): Promise<RecipientData> {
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

    private async uploadMedia(
        kind: 'image' | 'video' | 'audio',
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
        } else {
            uploadId = String(now)
            entityName = `${uploadId}_0_${randomInt(-(2 ** 31), 2 ** 31)}`
        }

        const attachmentFbid = await this.deps.uploader.upload(kind, data, entityName, {
            mimeType: media.mimeType,
            signal: options.signal,
            ephemeralMediaViewMode: ephemeralMediaViewModeFor(options.viewMode)
        })
        const metadata = kind === 'video' ? parseMp4Metadata(data) : {}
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

    private normalizeQuote(
        value: unknown
    ): { readonly id: string; readonly clientContext?: string } | null {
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
}

const firstStringValue = (value: unknown): string | undefined => {
    if (typeof value === 'string' && value.length > 0) return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return undefined
}

/**
 * Monta o payload `generic_xma` observado para o sticker/card de música do Direct.
 * O envio desse card usa `direct_v2/threads/broadcast/generic_share/` com `json_params`.
 */
const musicStickerPayload = (content: IGSendMusicStickerMessage): Record<string, unknown> => {
    const audioId = String(content.audioId)
    const contentId = firstStringValue(content.contentId ?? content.audioClusterId ?? audioId)
    const numericContentId =
        typeof contentId === 'string' && /^\d+$/.test(contentId) ? Number(contentId) : contentId
    const targetUrl =
        content.targetUrl ??
        `https://www.instagram.com/_n/reels_audio_page?audio_id=${encodeURIComponent(audioId)}`
    const previewMimeType = content.previewMimeType ?? (content.previewUrl ? 'image/jpeg' : null)
    const xma: Record<string, unknown> = {
        xma_template_type: null,
        xma_layout_type: 0,
        preview_url: content.previewUrl ?? null,
        preview_url_mime_type: previewMimeType,
        preview_width: content.previewWidth ?? null,
        preview_height: content.previewHeight ?? null,
        title_text: content.title ?? null,
        max_title_num_of_lines: 2,
        max_subtitle_num_of_lines: 1,
        subtitle_text: content.artist ?? null,
        subtitle_decoration_type: 0,
        default_cta_type: null,
        default_cta_title: null,
        header_icon_url: '',
        header_icon_mime_type: null,
        header_icon_width: 50,
        header_icon_height: 50,
        header_title_text: null,
        header_subtitle_text: null,
        header_cta_type: null,
        header_cta_title: null,
        header_icon_layout_type: null,
        header_icons_count: null,
        caption_body_text: null,
        group_name: null,
        preview_media_fbid: null,
        target_url: targetUrl,
        ig_template_type: null,
        playable_width: null,
        playable_height: null,
        playable_url: null,
        video_codec: null,
        video_dash_manifest: null,
        playable_url_mime_type: null,
        preview_url_info: null,
        header_icon_url_info: null,
        header_icons_url_info: null,
        playable_url_info: null,
        favicon_url_info: null,
        favicon_style: null,
        favicons_url_info: null,
        preview_image_decoration_type: null,
        cta_buttons: null,
        is_quoted: false,
        is_borderless: false,
        is_sharable: true,
        verified_type: null,
        sticker_type: 'music_sticker',
        doodle_space_height: null,
        accessibility_summary_text: null,
        accessibility_summary_hint: 'Double tap to open this reels audio page in Instagram.',
        collapsible_id: null,
        countdown_timestamp_ms: null,
        presence_source: null,
        should_respect_server_preview_size: null,
        accessory_preview_url_info: null,
        accessory_playable_url_info: null,
        playable_audio_url: null,
        preview_icon_info: null,
        quoted_attribution_text: null,
        quoted_caption_body_text: null,
        quoted_title_text: null,
        quoted_favicon_url_info: null,
        quoted_author_verified_type: null,
        parent_post_title_text: null,
        parent_post_caption_body_text: null,
        parent_post_favicon_url_info: null,
        parent_post_author_verified_type: null,
        parent_post_preview_url_info: null,
        facepile_info: null,
        logging_generic_xma_content_type: 'IG_MUSIC_STICKER',
        ...(numericContentId !== undefined
            ? { logging_generic_xma_content_id: numericContentId }
            : {}),
        ...(content.attachmentId ? { attachment_id: String(content.attachmentId) } : {}),
        should_refresh: true,
        audio_segment_start_time_ms: content.startTimeMs ?? null,
        audio_segment_duration_ms: content.durationMs ?? null,
        audio_filter: null,
        preview_extra_urls_info: null,
        preview_layout_type: 0,
        ...asRecord(content.xma)
    }

    return {
        item_type: 'placeholder',
        generic_xma: [xma],
        placeholder: {
            is_linked: false,
            title: 'Content Unavailable',
            message: 'This content is unavailable.',
            reason: 1004,
            detail_reason: null,
            metadata: null
        }
    }
}

const pickMediaOptions = (
    options: IGSendMessageOptions
): Pick<
    IGSendMessageOptions,
    | 'caption'
    | 'mimetype'
    | 'fileName'
    | 'waveform'
    | 'durationMs'
    | 'width'
    | 'height'
    | 'recordingEffect'
    | 'voiceEffect'
    | 'nativeVoiceEffect'
> => ({
    caption: options.caption,
    mimetype: options.mimetype,
    fileName: options.fileName,
    waveform: options.waveform,
    durationMs: options.durationMs,
    width: options.width,
    height: options.height,
    recordingEffect: options.recordingEffect,
    voiceEffect: options.voiceEffect,
    nativeVoiceEffect: options.nativeVoiceEffect
})

/** Normalize a reaction target so events report the reacted-to message ID. */
const reactionTargetId = (target: IGQuote): string =>
    typeof target === 'object' ? String(target.id) : String(target)

/** Resolve the local effect while rejecting ambiguous local/native combinations. */
const resolveRecordingEffect = (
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

const defaultSendAttribute = (type: string): string => {
    if (type === 'reaction') return 'message_reaction'
    if (type === 'text' || type === 'reply') return 'message_button'
    if (type === 'video') return 'direct_composer'
    return 'inbox'
}

const generateUuidLike = (): string =>
    `${randomBytes(4).toString('hex')}-${randomBytes(2).toString('hex')}-${randomBytes(2).toString('hex')}-${randomBytes(2).toString('hex')}-${randomBytes(6).toString('hex')}`

/** Emit numeric IDs as raw JSON numbers without losing precision for large thread IDs. */
const jsonIds = (ids: ReadonlyArray<string | number>): string =>
    `[${ids.map((id) => jsonId(String(id))).join(',')}]`

const jsonId = (value: string): string =>
    /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : JSON.stringify(value)

const numericId = (value: string): string | number => (/^\d+$/.test(value) ? Number(value) : value)

const mediaTypeFromMime = (mimeType: string): 'image' | 'video' | 'audio' => {
    if (mimeType.startsWith('image/')) return 'image'
    if (mimeType.startsWith('video/')) return 'video'
    return 'audio'
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const isCutoutStickerPendingSendError = (prepared: PreparedSend, error: unknown): boolean => {
    const params = prepared.data.json_params
    if (typeof params !== 'string' || !params.includes('cutout_photo_')) return false
    if (!error || typeof error !== 'object') return false
    const status = (error as { status?: unknown }).status
    return status === 403
}
