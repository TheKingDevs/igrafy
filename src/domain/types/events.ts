import type { IGMessagePublishResult } from './message.js'

export type IGConnectionStatus = 'open' | 'close' | 'reconnecting' | 'reconnected' | 'error'

export interface IGConnectionEvent {
    readonly status: IGConnectionStatus
    readonly reason: string
    readonly code: number | null
    readonly isLogout: boolean
    readonly attempt?: number
    readonly error?: string
}

export interface IGReceiveEvent {
    readonly topic: string
    readonly payload: unknown
}

export interface IGDirectRealtimeEvent {
    readonly path?: string
    readonly op?: string
    readonly thread_id?: string | null
    readonly action?: unknown
    readonly value?: unknown
    readonly raw?: unknown
    readonly kind?: 'typing' | 'seen' | 'presence'
}

export interface IGPushEvent {
    readonly collapse_key: string | null
    readonly payload: Record<string, unknown>
}

export interface IGRevokeMessageEvent {
    readonly threadId: string | number
    readonly messageId: string | number
    readonly success: boolean
}

export interface IGMessageReactionEvent {
    readonly threadId: string | null
    readonly messageId: string | null
    readonly emoji: string
    readonly action: 'created' | 'deleted'
    readonly success: boolean
}

export interface IGMessageSeenEvent {
    readonly threadId: string | null
    readonly messageId: string | null
    readonly clientContext?: string
}

export interface IGTypingEvent extends IGDirectRealtimeEvent {
    readonly active: boolean
}

export interface IGMediaUploadEvent {
    readonly type: 'image' | 'video' | 'audio' | 'document'
    readonly attachmentFbid: string
    readonly uploadId: string
    readonly entityName: string
}

/** Sanitized transport metadata; bodies are included only when capture is explicitly enabled. */
export interface IGRawRequestEvent {
    readonly method: string
    readonly url: string
    readonly endpoint: string
    readonly attempt: number
    readonly hasBody: boolean
    readonly bodyBytes: number
    readonly body?: unknown
}

export interface IGRawResponseEvent {
    readonly method: string
    readonly url: string
    readonly endpoint: string
    readonly status: number
    readonly ok: boolean
    readonly durationMs: number
    readonly attempt: number
    readonly response?: unknown
}

export interface IGClientEventMap {
    connection: (event: IGConnectionEvent) => void
    reconnecting: (event: IGConnectionEvent) => void
    reconnected: (event: IGConnectionEvent) => void
    disconnected: (event: IGConnectionEvent) => void
    message: (event: unknown) => void
    message_send: (event: IGMessagePublishResult) => void
    revoke_message: (event: IGRevokeMessageEvent) => void
    message_reaction: (event: IGMessageReactionEvent) => void
    message_seen: (event: IGMessageSeenEvent | IGDirectRealtimeEvent) => void
    message_update: (event: unknown) => void
    typing: (event: IGDirectRealtimeEvent) => void
    typing_start: (event: IGTypingEvent) => void
    typing_stop: (event: IGTypingEvent) => void
    seen: (event: IGDirectRealtimeEvent) => void
    presence: (event: IGDirectRealtimeEvent) => void
    reaction: (event: unknown) => void
    direct: (event: IGDirectRealtimeEvent) => void
    receive: (event: IGReceiveEvent) => void
    realtime_sub: (event: unknown) => void
    send_response: (event: unknown) => void
    iris_sub_response: (event: unknown) => void
    thread_update: (event: IGDirectRealtimeEvent | unknown) => void
    media_upload: (event: IGMediaUploadEvent) => void
    raw_request: (event: IGRawRequestEvent) => void
    raw_response: (event: IGRawResponseEvent) => void
    iris: (event: unknown) => void
    push: (event: IGPushEvent) => void
    auth: (event: Record<string, unknown>) => void
    registered: (event: { token: string; response: unknown }) => void
    reg_response: (event: unknown) => void
    logging: (event: unknown) => void
    pp: (event: unknown) => void
    error: (event: Error) => void
    debug_transport_frame_in: (event: { topic: string; length: number }) => void
}
