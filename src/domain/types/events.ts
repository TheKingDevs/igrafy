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

export interface IGClientEventMap {
    connection: (event: IGConnectionEvent) => void
    reconnecting: (event: IGConnectionEvent) => void
    reconnected: (event: IGConnectionEvent) => void
    disconnected: (event: IGConnectionEvent) => void
    message: (event: unknown) => void
    message_send: (event: IGMessagePublishResult) => void
    message_update: (event: unknown) => void
    typing: (event: IGDirectRealtimeEvent) => void
    seen: (event: IGDirectRealtimeEvent) => void
    presence: (event: IGDirectRealtimeEvent) => void
    reaction: (event: unknown) => void
    direct: (event: IGDirectRealtimeEvent) => void
    receive: (event: IGReceiveEvent) => void
    realtime_sub: (event: unknown) => void
    send_response: (event: unknown) => void
    iris_sub_response: (event: unknown) => void
    thread_update: (event: unknown) => void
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
