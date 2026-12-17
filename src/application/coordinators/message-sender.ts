import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import type { IGMessageActions } from '@domain/ports/message-actions.js'
import type {
    IGSendMessageContent,
    IGSendMessageOptions,
    IGSendReelsAudioCardMessage,
    IGMediaInput,
    IGMediaUploadResult,
    IGMessagePublishResult,
    IGQuote,
    IGRecipient,
    IGStickerUploadResult,
    IGMusicCardOptions,
    IGReelsAudioCardOptions
} from '@domain/types/message.js'
import { IGMessage } from '@domain/entities/message.js'
import { retryOperation } from '@core/retry.js'
import { isRetryableSendError, validateSendOptions } from '@utils/validation.js'
import { asRecord } from '@utils/json.js'
import { isRecord } from '@utils/record.js'
import { resolveMedia } from '@infra/media/media.js'
import type {
    CutoutStickerClient,
    CutoutStickerOptions
} from '@infra/media/cutout-sticker-client.js'
import {
    generateUuidLike,
    mediaTypeFromMime,
    normalizeQuote,
    resolveRecordingEffect,
    type MessagePreparer,
    type PreparedSend
} from './message-preparer.js'

export interface MessageSenderDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger: Logger
    readonly stickers: CutoutStickerClient
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
    readonly ackTimeoutMs?: number
    readonly preparer: MessagePreparer
    readonly actions: IGMessageActions
    emit(event: string, payload: unknown): void
}

/**
 * Executes Direct sends: the unified `send(...)` entry point, the typed
 * `send*` conveniences, reactions, seen/unread markers, sticker and
 * Reels-audio cards, and the standalone `upload()` helper. Preparation
 * (request building, recipient resolution, attachment upload) lives in
 * `MessagePreparer`; downloads live in `MessageDownloader`. Extracted from
 * `MessageCoordinator`, which remains the public facade.
 */
export class MessageSender {
    public constructor(private readonly deps: MessageSenderDependencies) {}

    /**
     * Sends a Direct message with the unified content contract.
     * @param to - Recipient thread, user, or user list.
     * @param content - Message content to be sent.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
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
        const prepared = await this.deps.preparer.prepare(to, resolvedContent, options)
        const attempts = options.maxAttempts ?? this.deps.maxAttempts ?? 1
        const retryDelayMs = options.retryDelayMs ?? this.deps.retryDelayMs ?? 0
        const ackTimeoutMs = options.ackTimeoutMs ?? this.deps.ackTimeoutMs

        const result = await retryOperation(
            (attempt) => this.execute(prepared, options, ackTimeoutMs, attempt),
            {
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
            }
        )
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
     * @param to - Recipient thread, user, or user list.
     * @param text - Text to be sent.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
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
     * @param to - Recipient thread, user, or user list.
     * @param quote - Message or identifier to quote.
     * @param text - Reply text to be sent.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
     */
    public sendReply(
        to: IGRecipient,
        quote: IGQuote,
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        const normalized = normalizeQuote(quote)
        if (!normalized) throw new TypeError('A quote is required for sendReply')
        return this.send(to, { type: 'reply', text, quote: normalized }, options)
    }

    /**
     * Sends a local audio file as a Direct voice attachment.
     * @param to - Recipient thread, user, or user list.
     * @param filePath - Local audio file path to be sent.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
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
     * @param to - Recipient thread, user, or user list.
     * @param url - Audio URL to download and send.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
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
     * Sends any file as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { IGMediaInput } media - Document bytes, path, or stream.
     * @param { IGSendMessageOptions } [options] - Optional send options; use `fileName` and `mimetype` to describe the document.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendDocument(
        to: IGRecipient,
        media: IGMediaInput,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(to, { type: 'document', media, ...pickMediaOptions(options) }, options)
    }

    /**
     * Sends a local file as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } filePath - Local document path to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendDocumentFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(
            to,
            { type: 'document', media: filePath, ...pickMediaOptions(options) },
            options
        )
    }

    /**
     * Downloads a URL and sends it as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } url - Document URL to download and send.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public async sendDocumentFromURL(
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
                type: 'document',
                media: media.data,
                ...pickMediaOptions(options),
                mimetype: options.mimetype ?? media.mimeType,
                fileName: options.fileName ?? media.filename
            },
            options
        )
    }

    /**
     * Sends a reaction to a Direct message.
     * @param to - Recipient thread, user, or user list.
     * @param target - Target message to react to.
     * @param emoji - Reaction emoji to be sent.
     * @param action - Reaction action to perform. Defaults to 'created'.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
     */
    public sendReaction(
        to: IGRecipient,
        target: string | number | IGMessage,
        emoji = '❤',
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(
            to,
            { type: 'reaction', emoji, target: normalizeQuote(target) ?? String(target) },
            options
        )
    }

    /**
     * Reacts to a Direct message in a known thread.
     * @param threadId - Thread identifier containing the message.
     * @param messageId - Message identifier to react to.
     * @param emoji - Reaction emoji to be sent.
     * @param action - Reaction action to perform. Defaults to 'created'.
     * @returns True when the reaction request succeeds.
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
     * @param threadId - Thread identifier containing the message.
     * @param messageId - Message identifier to revoke.
     * @returns True when the revoke request succeeds.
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
     * @param threadId - Thread identifier containing the message.
     * @param messageId - Message identifier to mark as seen.
     * @returns True when the seen request succeeds.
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
     * @param threadId - Thread identifier to mark as unread.
     * @returns True when the unread request succeeds.
     */
    public async markUnread(threadId: string | number): Promise<boolean> {
        await this.deps.api.request(`direct_v2/threads/${threadId}/mark_unread/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    /**
     * Uploads a cutout sticker source image.
     * @param image - Image media to upload as a sticker.
     * @param options - Optional sticker upload options.
     * @returns Sticker upload result.
     */
    public uploadSticker(
        source: Parameters<CutoutStickerClient['upload']>[0],
        options: CutoutStickerOptions = {}
    ): Promise<IGStickerUploadResult> {
        return this.deps.stickers.upload(source, options)
    }

    /**
     * Sends a local image file as a Direct cutout sticker.
     * @param to - Recipient thread, user, or user list.
     * @param filePath - Local image file path to be sent.
     * @param options - Optional send and sticker options.
     * @returns Publish result with status and identifiers.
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
     * @param to - Recipient thread, user, or user list.
     * @param url - Image URL to download and send.
     * @param options - Optional send and sticker options.
     * @returns Publish result with status and identifiers.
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
     * @param to - Recipient thread, user, or user list.
     * @param attachmentFbid - Sticker attachment identifier to be sent.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
     */
    public sendCutoutSticker(
        to: IGRecipient,
        stickerPk: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.send(to, { type: 'sticker', stickerPk }, options)
    }

    /**
     * Sends the Reels audio card through the `reels_audio_share` broadcast.
     * This is the native card that appears as a Reels audio share.
     *
     * @param to - Thread, user or user list that receives the card.
     * @param source - Audio cluster id or a track returned by `client.notes.directMusicTracks()`.
     * @param options - Send options plus id overrides.
     * @returns Publish result with status and identifiers.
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
     * Compatibility alias for `sendReelsAudioCard` (`reels_audio_share`).
     *
     * @param to - Thread, user or user list that receives the card.
     * @param source - Audio cluster id or music track.
     * @param options - Send options plus id overrides.
     * @returns Publish result with status and identifiers.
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
     * @returns Sticker tray payload.
     */
    public stickerTray(): Promise<Record<string, unknown>> {
        return this.deps.stickers.tray()
    }

    /** Pre-upload media once and reuse the returned attachment id. */
    public async upload(
        source: IGMediaInput,
        options: IGSendMessageOptions & {
            readonly type?: 'image' | 'video' | 'audio' | 'document'
        } = {}
    ): Promise<IGMediaUploadResult> {
        const media = await resolveMedia(source, this.deps.context.fetchImpl)
        const type = options.type ?? mediaTypeFromMime(media.mimeType)
        if (options.nativeVoiceEffect) {
            throw new TypeError('Native voice effects require a send with a recipient')
        }
        await this.deps.preparer.applyEffect(
            media,
            type,
            resolveRecordingEffect(options, undefined, options.nativeVoiceEffect)
        )
        const info = await this.deps.preparer.uploadMedia(type, media, options)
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

    private async execute(
        prepared: PreparedSend,
        options: IGSendMessageOptions,
        ackTimeoutMs?: number,
        attempt = 1
    ): Promise<IGMessagePublishResult> {
        // The ack deadline and the caller's signal both apply; neither
        // silently replaces the other.
        const signals = [
            options.signal,
            ackTimeoutMs ? AbortSignal.timeout(ackTimeoutMs) : undefined
        ].filter((signal): signal is AbortSignal => signal !== undefined)
        const request = () =>
            this.deps.api.request(prepared.endpoint, {
                data: prepared.data,
                signed: prepared.signed,
                params: prepared.params,
                headers: options.headers as Record<string, string> | undefined,
                signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]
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
                  this.deps.actions
              )
            : undefined
        return {
            id: message?.id ?? prepared.clientContext,
            threadId: message?.threadId ?? prepared.threadId,
            attempts: attempt,
            status: String(response.status ?? 'ok'),
            clientContext: prepared.clientContext,
            message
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

const isCutoutStickerPendingSendError = (prepared: PreparedSend, error: unknown): boolean => {
    const params = prepared.data.json_params
    if (typeof params !== 'string' || !params.includes('cutout_photo_')) return false
    if (!error || typeof error !== 'object') return false
    const status = (error as { status?: unknown }).status
    return status === 403
}
