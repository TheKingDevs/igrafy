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
} from '../domain/types/message.js'
import type { InstantHistory, InstantPublishResult } from '../domain/types/instants.js'
import type {
    IGSelectableThreadTheme,
    IGThreadTheme,
    IGThreadThemeChangeResult
} from '../domain/types/thread-theme.js'
import type { CutoutStickerOptions } from '../infrastructure/media/cutout-sticker-client.js'
import type { MediaSource } from '../infrastructure/media/media.js'
import type { InstantSendOptions } from '../application/coordinators/instants-coordinator.js'
import type {
    MarkOnlineOptions,
    MarkOnlineResult,
    ReactionEffectOptions,
    TypingEffectOptions,
    TypingEffectResult
} from '../application/use-cases/index.js'
import type {
    IGAuthResult,
    IGLoginLink,
    IGLoginLinkCompletion,
    IGLoginLinkCreateOptions,
    IGLoginLinkSessionInput
} from '../domain/types/auth.js'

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

/** Standalone alias for `client.sendImageFromURL(...)`. */
export const sendImageFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendImageFromURL(to, url, options)

/** Standalone alias for `client.sendVideoFromFile(...)`. */
export const sendVideoFromFile = (
    client: IGClient,
    to: IGRecipient,
    filePath: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendVideoFromFile(to, filePath, options)

/** Standalone alias for `client.sendVideoFromURL(...)`. */
export const sendVideoFromURL = (
    client: IGClient,
    to: IGRecipient,
    url: string,
    options: IGSendMessageOptions = {}
): Promise<IGMessagePublishResult> => client.sendVideoFromURL(to, url, options)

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

/** Standalone alias for `client.sendReelsAudioCard(...)`. */
export const sendReelsAudioCard = (
    client: IGClient,
    to: IGRecipient,
    source: string | number | Record<string, unknown>,
    options: IGSendMessageOptions & IGReelsAudioCardOptions = {}
): Promise<IGMessagePublishResult> => client.sendReelsAudioCard(to, source, options)

/** Alias compatível para `client.sendMusicCard(...)` (card de áudio do Reels). */
export const sendMusicCard = (
    client: IGClient,
    to: IGRecipient,
    source: string | number | Record<string, unknown>,
    options: IGSendMessageOptions & IGMusicCardOptions = {}
): Promise<IGMessagePublishResult> => client.sendMusicCard(to, source, options)

/** Standalone alias for `client.uploadSticker(...)`. */
export const uploadSticker = (
    client: IGClient,
    source: Parameters<IGClient['uploadSticker']>[0],
    options: CutoutStickerOptions = {}
): Promise<IGStickerUploadResult> => client.uploadSticker(source, options)

/** Standalone alias for `client.stickerTray()`. */
export const stickerTray = (client: IGClient): Promise<Record<string, unknown>> =>
    client.stickerTray()

/** Standalone alias for `client.sendReaction(...)`. */
export const sendReaction = (
    client: IGClient,
    threadId: string | number,
    messageId: string | number,
    emoji = '❤',
    action: 'created' | 'deleted' = 'created'
): Promise<boolean> => client.sendReaction(threadId, messageId, emoji, action)

/** Standalone alias for `client.unsend(...)`. */
export const unsend = (
    client: IGClient,
    threadId: string | number,
    messageId: string | number
): Promise<boolean> => client.unsend(threadId, messageId)

/** Standalone alias for `client.sendSeen(...)`. */
export const sendSeen = (
    client: IGClient,
    threadId: string | number,
    messageId: string | number,
    options: IGSendMessageOptions = {}
): Promise<boolean> => client.sendSeen(threadId, messageId, options)

/** Standalone alias for `client.markUnread(...)`. */
export const markUnread = (client: IGClient, threadId: string | number): Promise<boolean> =>
    client.markUnread(threadId)

/** Standalone alias for `client.hideThread(...)`. */
export const hideThread = (
    client: IGClient,
    threadId: string | number,
    moveToSpam = false
): Promise<boolean> => client.hideThread(threadId, moveToSpam)

/** Standalone alias for `client.updateThreadTitle(...)`. */
export const updateThreadTitle = (
    client: IGClient,
    threadId: string | number,
    title: string
): Promise<boolean> => client.updateThreadTitle(threadId, title)

/** Standalone alias for `client.muteThread(...)`. */
export const muteThread = (
    client: IGClient,
    threadId: string | number,
    revert = false
): Promise<boolean> => client.muteThread(threadId, revert)

/** Standalone alias for `client.unmuteThread(...)`. */
export const unmuteThread = (client: IGClient, threadId: string | number): Promise<boolean> =>
    client.unmuteThread(threadId)

/** Standalone alias for `client.addThreadUsers(...)`. */
export const addThreadUsers = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.addThreadUsers(threadId, userIds)

/** Standalone alias for `client.removeThreadUsers(...)`. */
export const removeThreadUsers = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.removeThreadUsers(threadId, userIds)

/** Standalone alias for `client.addThreadAdmins(...)`. */
export const addThreadAdmins = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.addThreadAdmins(threadId, userIds)

/** Standalone alias for `client.removeThreadAdmins(...)`. */
export const removeThreadAdmins = (
    client: IGClient,
    threadId: string | number,
    userIds: ReadonlyArray<string | number>
): Promise<boolean> => client.removeThreadAdmins(threadId, userIds)

/** Standalone alias for `client.leaveThread(...)`. */
export const leaveThread = (client: IGClient, threadId: string | number): Promise<boolean> =>
    client.leaveThread(threadId)

/** Standalone alias for `client.muteThreadMentions(...)`. */
export const muteThreadMentions = (
    client: IGClient,
    threadId: string | number,
    revert = false
): Promise<boolean> => client.muteThreadMentions(threadId, revert)

/** Standalone alias for `client.unmuteThreadMentions(...)`. */
export const unmuteThreadMentions = (
    client: IGClient,
    threadId: string | number
): Promise<boolean> => client.unmuteThreadMentions(threadId)

/** Standalone alias for `client.pinMessage(...)` through Unipile. */
export const pinMessage = (
    client: IGClient,
    chatId: string | number,
    messageId: string | number,
    pinStatus = true
): Promise<boolean> => client.pinMessage(chatId, messageId, pinStatus)

/** Standalone alias for `client.unpinMessage(...)` through Unipile. */
export const unpinMessage = (
    client: IGClient,
    chatId: string | number,
    messageId: string | number
): Promise<boolean> => client.unpinMessage(chatId, messageId)

/** Standalone alias for `client.setChatPicture(...)` through Unipile. */
export const setChatPicture = (
    client: IGClient,
    chatId: string | number,
    source: MediaSource
): Promise<boolean> => client.setChatPicture(chatId, source)

/** Standalone alias for `client.createThreadGroup(...)`. */
export const createThreadGroup = (
    client: IGClient,
    userIds: ReadonlyArray<string | number>,
    title = ''
): Promise<string> => client.createThreadGroup(userIds, title)

/** Standalone alias for `client.approveThreadRequest(...)`. */
export const approveThreadRequest = (
    client: IGClient,
    threadId: string | number
): Promise<boolean> => client.approveThreadRequest(threadId)

/** Standalone alias for `client.threadTheme(...)`. */
export const threadTheme = (
    client: IGClient,
    threadId: string | number
): Promise<IGThreadTheme | null> => client.threadTheme(threadId)

/** Standalone alias for `client.getThreadTheme(...)`. */
export const getThreadTheme = (
    client: IGClient,
    threadId: string | number
): Promise<IGThreadTheme | null> => client.getThreadTheme(threadId)

/** Standalone alias for `client.selectableThreadThemes(...)`. */
export const selectableThreadThemes = (client: IGClient): Promise<IGSelectableThreadTheme[]> =>
    client.selectableThreadThemes()

/** Standalone alias for `client.listThreadThemes(...)`. */
export const listThreadThemes = (client: IGClient): Promise<IGSelectableThreadTheme[]> =>
    client.listThreadThemes()

/** Standalone alias for `client.setThreadTheme(...)`. */
export const setThreadTheme = (
    client: IGClient,
    threadId: string | number,
    themeId: string | number
): Promise<IGThreadThemeChangeResult> => client.setThreadTheme(threadId, themeId)

/** Standalone alias for `client.changeThreadTheme(...)`. */
export const changeThreadTheme = (
    client: IGClient,
    threadId: string | number,
    themeId: string | number
): Promise<IGThreadThemeChangeResult> => client.changeThreadTheme(threadId, themeId)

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

/** Standalone alias for `client.instants.history(...)`. */
export const instantHistory = (
    client: IGClient,
    amount = 20,
    endCursor?: string
): Promise<InstantHistory> => client.instants.history(amount, endCursor)

/** Standalone alias for `client.instants.send(...)`. */
export const sendInstant = (
    client: IGClient,
    source: Parameters<IGClient['instants']['send']>[0],
    options: InstantSendOptions = {}
): Promise<InstantPublishResult> => client.instants.send(source, options)

/** Standalone alias for `client.instants.delete(...)`. */
export const deleteInstant = (client: IGClient, mediaId: string | number): Promise<boolean> =>
    client.instants.delete(mediaId)

/** Cria um link de login assistido; a conclusão depende do integrador capturar sessão/cookies. */
export const createLoginLink = (
    client: IGClient,
    options: IGLoginLinkCreateOptions = {}
): IGLoginLink => client.createLoginLink(options)

/** Consulta status de um link de login assistido. */
export const getLoginLink = (client: IGClient, id: string): IGLoginLink | null =>
    client.getLoginLink(id)

/** Cancela um link de login assistido pendente. */
export const cancelLoginLink = (client: IGClient, id: string): IGLoginLink =>
    client.cancelLoginLink(id)

/** Conclui um link de login assistido com sessionId/cookies/settings. */
export const completeLoginLink = (
    client: IGClient,
    id: string,
    input: IGLoginLinkSessionInput
): Promise<IGLoginLinkCompletion> => client.completeLoginLink(id, input)

/** Alias standalone para login por sessionId. */
export const loginBySessionId = (client: IGClient, sessionId: string): Promise<IGAuthResult> =>
    client.loginBySessionId(sessionId)
