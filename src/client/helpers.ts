import type { IGClient } from './IGClient.js'
import type {
    IGMediaUploadResult,
    IGMusicCardOptions,
    IGReelsAudioCardOptions,
    IGSendMessageContent,
    IGSendMessageOptions,
    IGMessagePublishResult,
    IGQuote,
    IGRecipient,
    IGStickerUploadResult
} from '@domain/types/message.js'
import type { InstantFeed, InstantHistory, InstantPublishResult } from '@domain/types/instants.js'
import type {
    IGSelectableThreadTheme,
    IGThreadTheme,
    IGThreadThemeChangeResult
} from '@domain/types/thread-theme.js'
import type { CutoutStickerOptions } from '@infra/media/cutout-sticker-client.js'
import type { InstantSendOptions } from '@application/coordinators/instants-coordinator.js'
import type {
    MarkOnlineOptions,
    MarkOnlineResult,
    ReactionEffectOptions,
    TypingEffectOptions,
    TypingEffectResult
} from '@application/use-cases/index.js'
import type {
    IGAuthResult,
    IGLoginLink,
    IGLoginLinkCompletion,
    IGLoginLinkCreateOptions,
    IGLoginLinkSessionInput
} from '@domain/types/auth.js'

/**
 * Standalone alias for `client.send(to, content, options)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param content - Message content to send.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const send = (
    client: IGClient,
    to: IGRecipient,
    content: IGSendMessageContent,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.send(to, content, options)

/**
 * Standalone alias for `client.sendText(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param text - Text to send.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendText = (
    client: IGClient,
    to: IGRecipient,
    text: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendText(to, text, options)

/**
 * Standalone alias for `client.sendReply(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param quote - Message or identifier to quote.
 * @param text - Text to send.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendReply = (
    client: IGClient,
    to: IGRecipient,
    quote: IGQuote,
    text: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendReply(to, quote, text, options)

/**
 * Standalone alias for `client.sendAudioFromFile(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param filePath - Local file path.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendAudioFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendAudioFromFile(to, filePath, options)

/**
 * Standalone alias for `client.sendAudioFromURL(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param url - Remote URL.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendAudioFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendAudioFromURL(to, url, options)

/**
 * Standalone alias for `client.sendImageFromFile(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param filePath - Local file path.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendImageFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendImageFromFile(to, filePath, options)

/**
 * Standalone alias for `client.sendImageFromURL(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param url - Remote URL.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendImageFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendImageFromURL(to, url, options)

/**
 * Standalone alias for `client.sendVideoFromFile(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param filePath - Local file path.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendVideoFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendVideoFromFile(to, filePath, options)

/**
 * Standalone alias for `client.sendVideoFromURL(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param url - Remote URL.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendVideoFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendVideoFromURL(to, url, options)

/**
 * Standalone alias for `client.upload(...)`.
 *
 * @param client - Client instance.
 * @param source - Media source accepted by the client.
 * @param options - Send or upload options.
 * @returns Upload result.
 */
export const uploadMedia = (
    client: IGClient,
    source: Parameters<IGClient['upload']>[0],
    options: Parameters<IGClient['upload']>[1] = {}
): Promise<IGMediaUploadResult> => client.upload(source, options)

/**
 * Standalone alias for `client.sendStickerFromFile(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param filePath - Local file path.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendStickerFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions & CutoutStickerOptions = {}
): Promise<IGMessagePublishResult> => client.sendStickerFromFile(to, filePath, options)

/**
 * Standalone alias for `client.sendStickerFromURL(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param url - Remote URL.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendStickerFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions & CutoutStickerOptions = {}
): Promise<IGMessagePublishResult> => client.sendStickerFromURL(to, url, options)

/**
 * Standalone alias for `client.sendCutoutSticker(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param stickerPk - Cutout sticker pk.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendCutoutSticker = (
    client: IGClient,
    to: IGRecipient,
    stickerPk: string | number,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendCutoutSticker(to, stickerPk, options)

/**
 * Standalone alias for `client.sendReelsAudioCard(...)`.
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param source - Media source accepted by the client.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendReelsAudioCard = (
    client: IGClient,
    to: IGRecipient,
    source: string | number | Record<string, unknown>,
    options: IGSendMessageOptions & IGReelsAudioCardOptions = {}
): Promise<IGMessagePublishResult> => client.sendReelsAudioCard(to, source, options)

/**
 * Compatibility alias for `client.sendMusicCard(...)` (Reels audio card).
 *
 * @param client - Client instance.
 * @param to - Thread, user or user list that receives the message.
 * @param source - Media source accepted by the client.
 * @param options - Send or upload options.
 * @returns Publish result with status and identifiers.
 */
export const sendMusicCard = (
    client: IGClient,
    to: IGRecipient,
    source: string | number | Record<string, unknown>,
    options: IGSendMessageOptions & IGMusicCardOptions = {}
): Promise<IGMessagePublishResult> => client.sendMusicCard(to, source, options)

/**
 * Standalone alias for `client.uploadSticker(...)`.
 *
 * @param client - Client instance.
 * @param source - Media source accepted by the client.
 * @param options - Send or upload options.
 * @returns Sticker upload result.
 */
export const uploadSticker = (
    client: IGClient,
    source: Parameters<IGClient['uploadSticker']>[0],
    options: CutoutStickerOptions = {}
): Promise<IGStickerUploadResult> => client.uploadSticker(source, options)

/**
 * Standalone alias for `client.stickerTray()`.
 *
 * @param client - Client instance.
 * @returns Raw response payload.
 */
export const stickerTray = (client: IGClient): Promise<Record<string, unknown>> =>
    client.stickerTray()

/**
 * Standalone alias for `client.sendReaction(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param messageId - Direct message id.
 * @param emoji - Reaction emoji. Defaults to '❤'.
 * @param action - Reaction action. Defaults to 'created'.
 * @returns Whether the operation succeeded.
 */
export const sendReaction = (
    client: IGClient,
    threadId: string | number,
    messageId: string | number,
    emoji = '❤',
    action: 'created' | 'deleted' = 'created'
): Promise<boolean> => client.sendReaction(threadId, messageId, emoji, action)

/**
 * Standalone alias for `client.unsend(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param messageId - Direct message id.
 * @returns Whether the operation succeeded.
 */
export const unsend = (
    client: IGClient,
    threadId: string | number,
    messageId: string | number
): Promise<boolean> => client.unsend(threadId, messageId)

/**
 * Standalone alias for `client.sendSeen(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param messageId - Direct message id.
 * @param options - Send or upload options.
 * @returns Whether the operation succeeded.
 */
export const sendSeen = (
    client: IGClient,
    threadId: string | number,
    messageId: string | number,
    options: IGSendMessageOptions = {}
): Promise<boolean> => client.sendSeen(threadId, messageId, options)

/**
 * Standalone alias for `client.markUnread(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Whether the operation succeeded.
 */
export const markUnread = (client: IGClient, threadId: string | number): Promise<boolean> =>
    client.markUnread(threadId)

/**
 * Standalone alias for `client.hideThread(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param moveToSpam - Whether to also move the thread to spam.
 * @returns Whether the operation succeeded.
 */
export const hideThread = (
    client: IGClient,
    threadId: string | number,
    moveToSpam = false
): Promise<boolean> => client.hideThread(threadId, moveToSpam)

/**
 * Standalone alias for `client.updateThreadTitle(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param title - New thread title.
 * @returns Whether the operation succeeded.
 */
export const updateThreadTitle = (
    client: IGClient,
    threadId: string | number,
    title: string
): Promise<boolean> => client.updateThreadTitle(threadId, title)

/**
 * Standalone alias for `client.muteThread(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param revert - Whether to revert the mute.
 * @returns Whether the operation succeeded.
 */
export const muteThread = (
    client: IGClient,
    threadId: string | number,
    revert = false
): Promise<boolean> => client.muteThread(threadId, revert)

/**
 * Standalone alias for `client.unmuteThread(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Whether the operation succeeded.
 */
export const unmuteThread = (client: IGClient, threadId: string | number): Promise<boolean> =>
    client.unmuteThread(threadId)

/**
 * Standalone alias for `client.addThreadUsers(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param userIds - User ids affected by the operation.
 * @returns Whether the operation succeeded.
 */
export const addThreadUsers = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.addThreadUsers(threadId, userIds)

/**
 * Standalone alias for `client.removeThreadUsers(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param userIds - User ids affected by the operation.
 * @returns Whether the operation succeeded.
 */
export const removeThreadUsers = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.removeThreadUsers(threadId, userIds)

/**
 * Standalone alias for `client.addThreadAdmins(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param userIds - User ids affected by the operation.
 * @returns Whether the operation succeeded.
 */
export const addThreadAdmins = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.addThreadAdmins(threadId, userIds)

/**
 * Standalone alias for `client.removeThreadAdmins(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param userIds - User ids affected by the operation.
 * @returns Whether the operation succeeded.
 */
export const removeThreadAdmins = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.removeThreadAdmins(threadId, userIds)

/**
 * Standalone alias for `client.leaveThread(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Whether the operation succeeded.
 */
export const leaveThread = (client: IGClient, threadId: string | number): Promise<boolean> =>
    client.leaveThread(threadId)

/**
 * Standalone alias for `client.muteThreadMentions(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param revert - Whether to revert the mentions mute.
 * @returns Whether the operation succeeded.
 */
export const muteThreadMentions = (
    client: IGClient,
    threadId: string | number,
    revert = false
): Promise<boolean> => client.muteThreadMentions(threadId, revert)

/**
 * Standalone alias for `client.unmuteThreadMentions(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Whether the operation succeeded.
 */
export const unmuteThreadMentions = (
    client: IGClient,
    threadId: string | number
): Promise<boolean> => client.unmuteThreadMentions(threadId)

/**
 * Standalone alias for `client.createThreadGroup(...)`.
 *
 * @param client - Client instance.
 * @param userIds - User ids of the group members.
 * @param title - Group title. Defaults to an empty string.
 * @returns Created thread id.
 */
export const createThreadGroup = (
    client: IGClient,
    userIds: ReadonlyArray<string | number>,
    title = ''
): Promise<string> => client.createThreadGroup(userIds, title)

/**
 * Standalone alias for `client.approveThreadRequest(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Whether the operation succeeded.
 */
export const approveThreadRequest = (
    client: IGClient,
    threadId: string | number
): Promise<boolean> => client.approveThreadRequest(threadId)

/**
 * Standalone alias for `client.threadTheme(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Current theme, or `null` when the thread has none.
 */
export const threadTheme = (
    client: IGClient,
    threadId: string | number
): Promise<IGThreadTheme | null> => client.threadTheme(threadId)

/**
 * Standalone alias for `client.getThreadTheme(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @returns Current theme, or `null` when the thread has none.
 */
export const getThreadTheme = (
    client: IGClient,
    threadId: string | number
): Promise<IGThreadTheme | null> => client.getThreadTheme(threadId)

/**
 * Standalone alias for `client.selectableThreadThemes(...)`.
 *
 * @param client - Client instance.
 * @returns Selectable themes.
 */
export const selectableThreadThemes = (client: IGClient): Promise<IGSelectableThreadTheme[]> =>
    client.selectableThreadThemes()

/**
 * Standalone alias for `client.listThreadThemes(...)`.
 *
 * @param client - Client instance.
 * @returns Selectable themes.
 */
export const listThreadThemes = (client: IGClient): Promise<IGSelectableThreadTheme[]> =>
    client.listThreadThemes()

/**
 * Standalone alias for `client.setThreadTheme(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param themeId - Selectable theme id.
 * @returns Theme change result.
 */
export const setThreadTheme = (
    client: IGClient,
    threadId: string | number,
    themeId: string | number
): Promise<IGThreadThemeChangeResult> => client.setThreadTheme(threadId, themeId)

/**
 * Standalone alias for `client.changeThreadTheme(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param themeId - Selectable theme id.
 * @returns Theme change result.
 */
export const changeThreadTheme = (
    client: IGClient,
    threadId: string | number,
    themeId: string | number
): Promise<IGThreadThemeChangeResult> => client.changeThreadTheme(threadId, themeId)

/**
 * Standalone alias for `client.expose()`.
 *
 * @param client - Client instance.
 * @returns Raw response payload.
 */
export const expose = (client: IGClient): Promise<Record<string, unknown>> => client.expose()

/**
 * Standalone alias for `client.markOnline(...)`.
 *
 * @param client - Client instance.
 * @param options - Send or upload options.
 * @returns Mark-online result.
 */
export const markOnline = (
    client: IGClient,
    options: MarkOnlineOptions = {}
): Promise<MarkOnlineResult> => client.markOnline(options)

/**
 * Standalone alias for `client.typingEffect(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param options - Send or upload options.
 * @returns Typing effect result.
 */
export const typingEffect = (
    client: IGClient,
    threadId: string | number,
    options: TypingEffectOptions = {}
): Promise<TypingEffectResult> => client.typingEffect(threadId, options)

/**
 * Standalone alias for `client.reactionEffect(...)`.
 *
 * @param client - Client instance.
 * @param threadId - Direct thread id.
 * @param itemId - Direct item id.
 * @param emoji - Reaction emoji. Defaults to '❤'.
 * @param options - Send or upload options.
 * @returns Raw response payload.
 */
export const reactionEffect = (
    client: IGClient,
    threadId: string | number,
    itemId: string,
    emoji = '❤',
    options: ReactionEffectOptions = {}
): Promise<Record<string, unknown>> => client.reactionEffect(threadId, itemId, emoji, options)

/**
 * Standalone alias for `client.instants.history(...)`.
 *
 * @param client - Client instance.
 * @param amount - Maximum number of items. Defaults to 20.
 * @param endCursor - Pagination cursor.
 * @returns Instant history page.
 */
export const instantHistory = (
    client: IGClient,
    amount = 20,
    endCursor?: string
): Promise<InstantHistory> => client.instants.history(amount, endCursor)

/**
 * Standalone alias for `client.instants.feed()`.
 *
 * @param client - Client instance.
 * @returns Active Instants feed from friends.
 */
export const instantFeed = (client: IGClient): Promise<InstantFeed> => client.instants.feed()

/**
 * Standalone alias for `client.instants.send(...)`.
 *
 * @param client - Client instance.
 * @param source - Media source accepted by the client.
 * @param options - Send or upload options.
 * @returns Instant publish result.
 */
export const sendInstant = (
    client: IGClient,
    source: Parameters<IGClient['instants']['send']>[0],
    options: InstantSendOptions = {}
): Promise<InstantPublishResult> => client.instants.send(source, options)

/**
 * Standalone alias for `client.instants.delete(...)`.
 *
 * @param client - Client instance.
 * @param mediaId - Instant media id.
 * @returns Whether the operation succeeded.
 */
export const deleteInstant = (client: IGClient, mediaId: string | number): Promise<boolean> =>
    client.instants.delete(mediaId)

/**
 * Creates an assisted login link. Completion depends on the integrator
 * capturing the session/cookies.
 *
 * @param client - Client that owns the login-link registry.
 * @param options - Link lifetime, target URL, callback URL and opaque metadata.
 * @returns The created login link.
 */
export const createLoginLink = (
    client: IGClient,
    options: IGLoginLinkCreateOptions = {}
): IGLoginLink => client.createLoginLink(options)

/**
 * Reads the status of an assisted login link.
 *
 * @param client - Client that owns the login-link registry.
 * @param id - Login link id.
 * @returns The current link, or `null` when unknown.
 */
export const getLoginLink = (client: IGClient, id: string): IGLoginLink | null =>
    client.getLoginLink(id)

/**
 * Cancels a pending assisted login link.
 *
 * @param client - Client that owns the login-link registry.
 * @param id - Login link id.
 * @returns The cancelled link.
 */
export const cancelLoginLink = (client: IGClient, id: string): IGLoginLink =>
    client.cancelLoginLink(id)

/**
 * Completes an assisted login link with a sessionId, cookies or settings.
 *
 * @param client - Client that owns the login-link registry.
 * @param id - Login link id.
 * @param input - Session credentials captured by the integrator.
 * @returns The completed link and the resulting auth state.
 */
export const completeLoginLink = (
    client: IGClient,
    id: string,
    input: IGLoginLinkSessionInput
): Promise<IGLoginLinkCompletion> => client.completeLoginLink(id, input)

/**
 * Standalone alias for `client.loginBySessionId(...)`.
 *
 * @param client - Authenticated or fresh client.
 * @param sessionId - Instagram `sessionid` cookie value.
 * @returns The resolved auth state.
 */
export const loginBySessionId = (client: IGClient, sessionId: string): Promise<IGAuthResult> =>
    client.loginBySessionId(sessionId)
