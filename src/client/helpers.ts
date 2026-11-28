import type { IGClient } from './IGClient.js'
import type {
    IGMediaUploadResult,
    IGSendMessageContent,
    IGSendMessageOptions,
    IGMessagePublishResult,
    IGQuote,
    IGRecipient,
    IGStickerUploadResult
} from '../domain/types/message.js'
import type { CutoutStickerOptions } from '../infrastructure/media/cutout-sticker-client.js'
import type {
    MarkOnlineOptions,
    MarkOnlineResult,
    ReactionEffectOptions,
    TypingEffectOptions,
    TypingEffectResult
} from '../application/use-cases/index.js'

/** Standalone alias for `client.send(to, content, options)`. */
export const send = (
    client: IGClient,
    to: IGRecipient,
    content: IGSendMessageContent,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.send(to, content, options)

/** Standalone alias for `client.sendText(...)`. */
export const sendText = (
    client: IGClient,
    to: IGRecipient,
    text: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendText(to, text, options)

/** Standalone alias for `client.sendReply(...)`. */
export const sendReply = (
    client: IGClient,
    to: IGRecipient,
    quote: IGQuote,
    text: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendReply(to, quote, text, options)

/** Standalone alias for `client.sendAudioFromFile(...)`. */
export const sendAudioFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendAudioFromFile(to, filePath, options)

/** Standalone alias for `client.sendAudioFromURL(...)`. */
export const sendAudioFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendAudioFromURL(to, url, options)

/** Standalone alias for `client.sendImageFromFile(...)`. */
export const sendImageFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendImageFromFile(to, filePath, options)

/** Standalone alias for `client.sendVideoFromFile(...)`. */
export const sendVideoFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendVideoFromFile(to, filePath, options)

/** Standalone alias for `client.upload(...)`. */
export const uploadMedia = (
    client: IGClient,
    source: Parameters<IGClient['upload']>[0],
    options: Parameters<IGClient['upload']>[1] = {}
): Promise<IGMediaUploadResult> => client.upload(source, options)

/** Standalone alias for `client.sendStickerFromFile(...)`. */
export const sendStickerFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions & CutoutStickerOptions = {}
): Promise<IGMessagePublishResult> => client.sendStickerFromFile(to, filePath, options)

/** Standalone alias for `client.sendStickerFromURL(...)`. */
export const sendStickerFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions & CutoutStickerOptions = {}
): Promise<IGMessagePublishResult> => client.sendStickerFromURL(to, url, options)

/** Standalone alias for `client.sendCutoutSticker(...)`. */
export const sendCutoutSticker = (
    client: IGClient,
    to: IGRecipient,
    stickerPk: string | number,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendCutoutSticker(to, stickerPk, options)

/** Standalone alias for `client.uploadSticker(...)`. */
export const uploadSticker = (
    client: IGClient,
    source: Parameters<IGClient['uploadSticker']>[0],
    options: CutoutStickerOptions = {}
): Promise<IGStickerUploadResult> => client.uploadSticker(source, options)

/** Standalone alias for `client.expose()`. */
export const expose = (client: IGClient): Promise<Record<string, unknown>> => client.expose()

/** Standalone alias for `client.markOnline(...)`. */
export const markOnline = (
    client: IGClient,
    options: MarkOnlineOptions = {}
): Promise<MarkOnlineResult> => client.markOnline(options)

/** Standalone alias for `client.typingEffect(...)`. */
export const typingEffect = (
    client: IGClient,
    threadId: string | number,
    options: TypingEffectOptions = {}
): Promise<TypingEffectResult> => client.typingEffect(threadId, options)

/** Standalone alias for `client.reactionEffect(...)`. */
export const reactionEffect = (
    client: IGClient,
    threadId: string | number,
    itemId: string,
    emoji = '❤',
    options: ReactionEffectOptions = {}
): Promise<Record<string, unknown>> => client.reactionEffect(threadId, itemId, emoji, options)

/** Alias kept for callers using the `recognigEffect` name; maps to a Direct reaction. */
export const recognigEffect = (
    client: IGClient,
    threadId: string | number,
    itemId: string,
    emoji = '❤',
    options: ReactionEffectOptions = {}
): Promise<Record<string, unknown>> => client.recognigEffect(threadId, itemId, emoji, options)
