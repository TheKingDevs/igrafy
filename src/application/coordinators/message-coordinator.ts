import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { IGMessageActions } from '@domain/ports/message-actions.js'
import type { SessionData } from '@domain/types/session.js'
import type {
    IGSendMessageContent,
    IGSendMessageOptions,
    IGMediaInput,
    IGMediaUploadResult,
    IGMessagePublishResult,
    IGQuote,
    IGRecipient,
    IGStickerUploadResult,
    IGMusicCardOptions,
    IGReelsAudioCardOptions
} from '@domain/types/message.js'
import type { IGMessage } from '@domain/entities/message.js'
import type {
    CutoutStickerClient,
    CutoutStickerOptions
} from '@infra/media/cutout-sticker-client.js'
import type { RuploadClient } from '@infra/media/rupload-client.js'
import { MessagePreparer } from './message-preparer.js'
import { MessageDownloader } from './message-downloader.js'
import { MessageSender } from './message-sender.js'

/** Media kinds accepted by {@link MessageCoordinator.sendFile}. */
export type DirectFileContentType = 'photo' | 'video'

export interface MessageCoordinatorDependencies {
    readonly api: PrivateApiPort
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

/**
 * Unified Direct messaging API with a single typed `send(...)` entry point.
 *
 * Facade over the split implementation: `MessagePreparer` builds requests,
 * `MessageSender` executes them, `MessageDownloader` fetches visual media.
 * All public methods keep their original signatures; use the collaborators
 * directly when only one slice is needed.
 */
export class MessageCoordinator {
    private readonly preparer: MessagePreparer
    private readonly downloader: MessageDownloader
    private readonly sender: MessageSender

    public constructor(deps: MessageCoordinatorDependencies) {
        this.preparer = new MessagePreparer({
            api: deps.api,
            context: deps.context,
            session: deps.session,
            logger: deps.logger,
            uploader: deps.uploader,
            resolveThreadId: deps.resolveThreadId
        })
        this.downloader = new MessageDownloader({
            context: deps.context,
            getVisualMediaUrl: (message) => this.preparer.getVisualMediaUrl(message)
        })
        const actions: IGMessageActions = {
            sendReply: (to, quote, text, options) => this.sendReply(to, quote, text, options),
            react: (threadId, messageId, emoji, action) =>
                this.react(threadId, messageId, emoji, action),
            unsend: (threadId, messageId) => this.unsend(threadId, messageId)
        }
        this.sender = new MessageSender({
            api: deps.api,
            context: deps.context,
            session: deps.session,
            logger: deps.logger,
            stickers: deps.stickers,
            maxAttempts: deps.maxAttempts,
            retryDelayMs: deps.retryDelayMs,
            ackTimeoutMs: deps.ackTimeoutMs,
            preparer: this.preparer,
            actions,
            emit: deps.emit
        })
    }

    /**
     * Sends a Direct message with the unified content contract.
     * @param to - Recipient thread, user, or user list.
     * @param content - Message content to be sent.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
     */
    public send(
        to: IGRecipient,
        content: IGSendMessageContent,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.send(to, content, options)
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
        return this.sender.sendText(to, text, options)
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
        return this.sender.sendReply(to, quote, text, options)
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
        return this.sender.sendAudioFromFile(to, filePath, options)
    }

    /**
     * Downloads an audio URL and sends it as a Direct voice attachment.
     * @param to - Recipient thread, user, or user list.
     * @param url - Audio URL to download and send.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
     */
    public sendAudioFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendAudioFromURL(to, url, options)
    }

    public sendImageFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendImageFromFile(to, filePath, options)
    }

    public sendImageFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendImageFromURL(to, url, options)
    }

    public sendVideoFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendVideoFromFile(to, filePath, options)
    }

    /**
     * Sends a local photo or video file, dispatching on `contentType`.
     * @param to - Recipient thread, user, or user list.
     * @param filePath - Local photo or video file path to be sent.
     * @param contentType - `'photo'` (default) or `'video'`.
     * @param options - Optional send options.
     * @returns Publish result with status and identifiers.
     */
    public sendFile(
        to: IGRecipient,
        filePath: string,
        contentType: DirectFileContentType = 'photo',
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        if (contentType === 'photo') return this.sender.sendImageFromFile(to, filePath, options)
        if (contentType === 'video') return this.sender.sendVideoFromFile(to, filePath, options)
        throw new TypeError('contentType must be "photo" or "video"')
    }

    public sendVideoFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendVideoFromURL(to, url, options)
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
        return this.sender.sendDocument(to, media, options)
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
        return this.sender.sendDocumentFromFile(to, filePath, options)
    }

    /**
     * Downloads a URL and sends it as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } url - Document URL to download and send.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendDocumentFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendDocumentFromURL(to, url, options)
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
        return this.sender.sendReaction(to, target, emoji, options)
    }

    /**
     * Reacts to a Direct message in a known thread.
     * @param threadId - Thread identifier containing the message.
     * @param messageId - Message identifier to react to.
     * @param emoji - Reaction emoji to be sent.
     * @param action - Reaction action to perform. Defaults to 'created'.
     * @returns True when the reaction request succeeds.
     */
    public react(
        threadId: string | number,
        messageId: string | number,
        emoji = '❤',
        action: 'created' | 'deleted' = 'created'
    ): Promise<boolean> {
        return this.sender.react(threadId, messageId, emoji, action)
    }

    /**
     * Revokes a Direct message from a thread.
     * @param threadId - Thread identifier containing the message.
     * @param messageId - Message identifier to revoke.
     * @returns True when the revoke request succeeds.
     */
    public unsend(threadId: string | number, messageId: string | number): Promise<boolean> {
        return this.sender.unsend(threadId, messageId)
    }

    /**
     * Marks a Direct message as seen in a thread.
     * @param threadId - Thread identifier containing the message.
     * @param messageId - Message identifier to mark as seen.
     * @returns True when the seen request succeeds.
     */
    public sendSeen(
        threadId: string | number,
        messageId: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<boolean> {
        return this.sender.sendSeen(threadId, messageId, options)
    }

    /**
     * Marks a Direct thread as unread.
     * @param threadId - Thread identifier to mark as unread.
     * @returns True when the unread request succeeds.
     */
    public markUnread(threadId: string | number): Promise<boolean> {
        return this.sender.markUnread(threadId)
    }

    /** Extracts the best downloadable URL from a Direct visual/raven media payload when present. */
    public getVisualMediaUrl(message: IGMessage | Record<string, unknown>): string | null {
        return this.preparer.getVisualMediaUrl(message)
    }

    /** Downloads Direct visual media (including view-once when its URL is still present). */
    public downloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string> {
        return this.downloader.downloadVisualMedia(message, folder, filename)
    }

    /** Best-effort download; returns null when view-once URL is unavailable/expired. */
    public tryDownloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string | null> {
        return this.downloader.tryDownloadVisualMedia(message, folder, filename)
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
        return this.sender.uploadSticker(source, options)
    }

    /**
     * Sends a local image file as a Direct cutout sticker.
     * @param to - Recipient thread, user, or user list.
     * @param filePath - Local image file path to be sent.
     * @param options - Optional send and sticker options.
     * @returns Publish result with status and identifiers.
     */
    public sendStickerFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendStickerFromFile(to, filePath, options)
    }

    /**
     * Downloads an image URL and sends it as a Direct cutout sticker.
     * @param to - Recipient thread, user, or user list.
     * @param url - Image URL to download and send.
     * @param options - Optional send and sticker options.
     * @returns Publish result with status and identifiers.
     */
    public sendStickerFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendStickerFromURL(to, url, options)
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
        return this.sender.sendCutoutSticker(to, stickerPk, options)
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
    public sendReelsAudioCard(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGReelsAudioCardOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.sender.sendReelsAudioCard(to, source, options)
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
        return this.sender.sendMusicCard(to, source, options)
    }

    /**
     * Fetches the sticker tray for the current account.
     * @returns Sticker tray payload.
     */
    public stickerTray(): Promise<Record<string, unknown>> {
        return this.sender.stickerTray()
    }

    /** Pre-upload media once and reuse the returned attachment id. */
    public async upload(
        source: IGMediaInput,
        options: IGSendMessageOptions & {
            readonly type?: 'image' | 'video' | 'audio' | 'document'
        } = {}
    ): Promise<IGMediaUploadResult> {
        return this.sender.upload(source, options)
    }
}
