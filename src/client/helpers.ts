import type { IGClient } from './IGClient.js'
import type {
    IGMediaUploadResult,
    IGSendMessageContent,
    IGSendMessageOptions,
    IGMessagePublishResult,
    IGQuote,
    IGRecipient
} from '../domain/types/message.js'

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
