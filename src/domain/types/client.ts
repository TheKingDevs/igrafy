import type { ThrottleRetryOptions } from '../../core/retry.js'
import type { DeviceSettings } from './device.js'
import type { SessionStore, SessionStoreKind } from './session.js'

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
    /** Reconnect automatically when the transport closes unexpectedly. Defaults to true. */
    readonly autoReconnect?: boolean
    /** Maximum reconnect attempts; 0 means unlimited. Defaults to 5. */
    readonly maxReconnectAttempts?: number
    /** Initial reconnect delay in milliseconds. Defaults to 1000. */
    readonly reconnectDelayMs?: number
    /** Exponential delay multiplier. Defaults to 2. */
    readonly reconnectBackoff?: number
    /** Random delay variation from 0 to 1. Defaults to 0.2. */
    readonly reconnectJitter?: number
    /** Upper bound for a single reconnect delay. Defaults to 30000. */
    readonly reconnectMaxDelayMs?: number
}

export interface IGUnipileOptions {
    /** Unipile API key sent as the `X-API-KEY` header. */
    readonly apiKey: string
    /** Unipile account id appended to the base URL when present. */
    readonly accountId?: string
    /** Unipile API base URL. Defaults to `https://api.unipile.com/v2`. */
    readonly baseUrl?: string
    /** Extra headers merged into every Unipile request. */
    readonly headers?: Readonly<Record<string, string>>
}

export interface IGClientOptions {
    /** Path to the JSON session file or SQLite database. Defaults to no persistence. */
    readonly sessionPath?: string
    /** Built-in store name or a custom store. `'json'` and `'sqlite'` need `sessionPath`. */
    readonly sessionStore?: SessionStoreKind | SessionStore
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
    /** Opt-in bounded retry for HTTP 429 on credential-sending login requests. */
    readonly loginThrottleRetry?: ThrottleRetryOptions
    /** Optional Unipile credentials for chat actions that Instagram does not expose. */
    readonly unipile?: IGUnipileOptions
}
