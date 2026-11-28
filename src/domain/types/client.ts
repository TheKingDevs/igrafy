import type { DeviceSettings } from './device.js'
import type { SessionStore } from './session.js'

export interface IGRealtimeOptions {
    /** Connect MQTT automatically in `client.connect()`. Defaults to true. */
    readonly autoConnect?: boolean
    /** Register an FBNS push device as well. Defaults to false. */
    readonly fbns?: boolean
    readonly host?: string
    readonly port?: number
    readonly keepAliveSeconds?: number
    readonly proxy?: string
    readonly timeoutMs?: number
}

export interface IGClientOptions {
    /** Path to the JSON session file. Defaults to no persistence. */
    readonly sessionPath?: string
    /** Custom session store (takes precedence over `sessionPath`). */
    readonly sessionStore?: SessionStore
    readonly device?: Partial<DeviceSettings>
    readonly locale?: string
    readonly country?: string
    readonly countryCode?: number
    readonly timezoneOffset?: number
    readonly domain?: string
    readonly proxy?: string
    readonly fetchImpl?: typeof fetch
    readonly requestTimeout?: number
    readonly retries?: number
    readonly delayRange?: readonly [number, number]
    readonly navChain?: string
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
    readonly ackTimeoutMs?: number
    readonly realtime?: IGRealtimeOptions
}
