import type { DeviceSettings } from './device.js'

export interface SessionUuids {
    readonly phoneId: string
    readonly uuid: string
    readonly clientSessionId: string
    readonly advertisingId: string
    readonly androidDeviceId: string
    readonly requestId: string
    readonly traySessionId: string
}

/** Everything required to restore an authenticated Instagram session. */
export interface SessionData {
    readonly version: 1
    username?: string
    userId?: string
    cookies: Record<string, string>
    token?: string
    deviceSettings: DeviceSettings
    uuids: SessionUuids
    userAgent?: string
    authorization?: string
    authorizationData?: Record<string, unknown>
    mid?: string
    igURur?: string
    igWwwClaim?: string
    fbnsAuth?: Record<string, unknown>
    realtime?: Record<string, unknown>
    [key: string]: unknown
}

/** Built-in session persistence kinds accepted by the client factory. */
export type SessionStoreKind = 'memory' | 'json' | 'sqlite'

/** Session persistence port (hexagonal boundary). */
export interface SessionStore {
    load(): Promise<SessionData | null>
    save(session: SessionData): Promise<void>
    clear(): Promise<void>
}
