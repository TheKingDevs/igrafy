import type { Readable } from 'node:stream'

/** Media union: bytes, stream, or a string. Strings are local paths or URLs. */
export type IGMediaInput = Uint8Array | ArrayBuffer | Readable | string

/** Effect names shown in the Instagram/Direct voice recorder (subject to regional rollout). */
export const IG_INSTAGRAM_VOICE_EFFECTS = [
    'chipmunk',
    'demon',
    'alien',
    'robot',
    'underwater',
    'stadium',
    'wobble',
    'fishbowl',
    'goal',
    'pirate',
    'autotune',
    'whisper',
    'grandpa',
    'grandma',
    'princess'
] as const

export type IGNativeVoiceEffectName = (typeof IG_INSTAGRAM_VOICE_EFFECTS)[number]

/** Local audio effects applied before the upload; UI names are local approximations. */
export type IGRecordingEffectName = IGNativeVoiceEffectName | 'deep' | 'echo'

/** Context passed to a mapper that knows the private wire field for native effects. */
export interface IGNativeVoiceEffectContext {
    readonly effect: IGNativeVoiceEffectName
    readonly threadId: string
    readonly attachmentFbid: string
    readonly uploadId: string
}

export interface IGNativeVoiceEffectMapper {
    map(
        context: IGNativeVoiceEffectContext
    ): Record<string, unknown> | Promise<Record<string, unknown>>
}

/** Opt-in native effect mapping; no private field is assumed by the library. */
export interface IGNativeVoiceEffect {
    readonly effect: IGNativeVoiceEffectName
    readonly mapper: IGNativeVoiceEffectMapper
}

export interface IGRecordingEffectInput {
    readonly data: Uint8Array
    readonly mimeType: string
    readonly effect: string
}

export interface IGRecordingEffectOutput {
    readonly data: Uint8Array
    readonly mimeType?: string
    readonly fileName?: string
}

/** Injectable processor for formats the built-in PCM effects cannot decode. */
export interface IGRecordingEffectAdapter {
    readonly name: string
    apply(input: IGRecordingEffectInput): IGRecordingEffectOutput | Promise<IGRecordingEffectOutput>
}

export type IGRecordingEffect = IGRecordingEffectName | IGRecordingEffectAdapter

export type IGRecipient =
    | string
    | number
    | { readonly threadId: string | number }
    | { readonly userId: string | number }
    | { readonly userIds: Array<string | number> }
    | { readonly id: string; readonly threadId?: string | null; readonly clientContext?: string }

export interface IGQuotableMessage {
    readonly id: string | number
    readonly clientContext?: string
    readonly threadId?: string | number | null
}

export type IGQuote = string | number | IGQuotableMessage

export interface IGMessageContextInfo {
    readonly quote?: IGQuote
    readonly mentions?: ReadonlyArray<string | number>
}

export interface IGSendMessageOptions extends IGMessageContextInfo {
    /** Predefined idempotency key. Generated when absent. */
    readonly id?: string
    readonly clientContext?: string
    readonly navChain?: string
    readonly sendAttribute?:
        | 'message_button'
        | 'inbox_search'
        | 'inbox'
        | 'feed_timeline'
        | 'direct_composer'
        | 'message_reaction'
    readonly caption?: string
    readonly mimetype?: string
    readonly fileName?: string
    readonly waveform?: ReadonlyArray<number>
    readonly durationMs?: number
    readonly width?: number
    readonly height?: number
    /** Voice effect applied locally before the attachment upload. */
    readonly recordingEffect?: IGRecordingEffect
    /** Ergonomic alias for `recordingEffect`. */
    readonly voiceEffect?: IGRecordingEffect
    /** Native effect with an injected mapper for the private wire field. */
    readonly nativeVoiceEffect?: IGNativeVoiceEffect
    /** Send image/video as a one-time view. Equivalent to viewMode: 'once'. */
    readonly viewOnce?: boolean
    /** Private raven view mode. Defaults to 'permanent'. */
    readonly viewMode?: IGMediaViewMode
    readonly ackTimeoutMs?: number
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
    readonly quiet?: boolean
    readonly signal?: AbortSignal
    readonly headers?: Readonly<Record<string, string>>
    readonly targetItemType?: string
    readonly reactionType?: string
    readonly reactionStatus?: 'created' | 'deleted'
    readonly actionSource?: string
}

export interface IGHttpMediaOptions {
    readonly headers?: Readonly<Record<string, string>>
    readonly signal?: AbortSignal
    readonly redirect?: RequestRedirect
}

export interface IGSendTextMessage {
    readonly type: 'text'
    readonly text: string
}

export interface IGSendReplyMessage {
    readonly type: 'reply'
    readonly text: string
    /** Message id, IGMessage instance, or a client_context from an earlier send. */
    readonly quote: IGQuote
}

export interface IGSendMediaMessage {
    readonly type: 'image' | 'video' | 'audio' | 'document'
    readonly media: IGMediaInput
    readonly mimetype?: string
    readonly fileName?: string
    readonly caption?: string
    readonly waveform?: ReadonlyArray<number>
    readonly durationMs?: number
    readonly width?: number
    readonly height?: number
    readonly recordingEffect?: IGRecordingEffect
    readonly voiceEffect?: IGRecordingEffect
    readonly nativeVoiceEffect?: IGNativeVoiceEffect
    /** Send image/video as a one-time view. Equivalent to viewMode: 'once'. */
    readonly viewOnce?: boolean
    /** Private raven view mode. Defaults to 'permanent'. */
    readonly viewMode?: IGMediaViewMode
}

export interface IGSendReactionMessage {
    readonly type: 'reaction'
    readonly emoji: string
    readonly target: IGQuote
    readonly action?: 'created' | 'deleted'
    readonly targetItemType?: string
    readonly reactionType?: string
}

export interface IGSendRevokeMessage {
    readonly type: 'revoke'
    readonly target: string | number
}

export interface IGSendMediaShareMessage {
    readonly type: 'media_share' | 'story_share' | 'profile_share'
    readonly target: string | number
    readonly mediaType?: 'photo' | 'video'
}

export interface IGSendStickerMessage {
    readonly type: 'sticker'
    readonly stickerPk: string | number
}

export interface IGSendLinkMessage {
    readonly type: 'link'
    readonly text: string
    readonly links?: ReadonlyArray<string>
}

/** Options for the Reels audio card sent through the `reels_audio_share` broadcast. */
export interface IGReelsAudioCardOptions {
    /**
     * Audio cluster id, sent as `audio_id` in the broadcast. This is the value
     * Instagram uses in `reels_audio_page?audio_id=...`.
     */
    readonly audioClusterId?: string | number
    /** Alias for `audioClusterId`, kept for compatibility. */
    readonly audioId?: string | number
    /** Audio asset id of the track, sent when available. */
    readonly audioAssetId?: string | number
}

export interface IGSendReelsAudioCardMessage {
    readonly type: 'reels_audio_card'
    /** Audio cluster id, equivalent to the broadcast `audio_id` field. */
    readonly audioId: string | number
    /** Audio asset id, when the source provides one. */
    readonly audioAssetId?: string | number
}

/**
 * Compatibility alias: `sendMusicCard` keeps sending the Reels audio card
 * (`reels_audio_share`), which is validated as a native card.
 */
export type IGMusicCardOptions = IGReelsAudioCardOptions

export type IGSendMusicCardMessage = IGSendReelsAudioCardMessage

export type IGSendMessageContent =
    | string
    | IGSendTextMessage
    | IGSendReplyMessage
    | IGSendMediaMessage
    | IGSendReactionMessage
    | IGSendRevokeMessage
    | IGSendMediaShareMessage
    | IGSendStickerMessage
    | IGSendLinkMessage
    | IGSendMusicCardMessage
    | IGSendReelsAudioCardMessage

export interface IGMessagePublishResult {
    readonly id: string
    readonly threadId: string | null
    readonly attempts: number
    readonly status: string
    readonly clientContext: string
    readonly message?: unknown
}

export interface IGStickerUploadResult {
    readonly uploadId: string
    readonly stickerPk: string
    readonly media: Record<string, unknown>
}

export interface IGMediaUploadResult {
    readonly attachmentFbid: string
    readonly uploadId: string
    readonly entityName: string
    readonly type: 'image' | 'video' | 'audio' | 'document'
    readonly mimeType: string
    readonly width?: number
    readonly height?: number
    readonly durationMs?: number
    readonly waveform?: readonly number[]
}

export type IGDirectMediaType = 'photo' | 'video'
export type IGSendAttribute = 'message_button' | 'inbox_search' | 'inbox'

/** Disappearing Direct media modes supported by the private raven endpoint. */
export type IGDisappearingViewMode = 'once' | 'replayable'
export type IGMediaViewMode = 'permanent' | IGDisappearingViewMode
