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
    locale?: string
    country?: string
    countryCode?: number
    timezoneOffset?: number
    /** IANA timezone name reported to the API (`setTimezoneName`). */
    timezoneName?: string
    /** Whether push notifications are reported as disabled (`setPushDisabled`). */
    pushDisabled?: boolean
    /** User agent for public web requests; falls back to `userAgent`. */
    publicUserAgent?: string
    /** User agent for public GraphQL requests; falls back to `publicUserAgent`. */
    publicGraphqlUserAgent?: string
    requestTimeout?: number
    retries?: number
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
