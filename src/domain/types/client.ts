import type { ThrottleRetryOptions } from '@core/retry.js'
import type { DnsResolver } from '@shared/dns.js'
import type { DeviceSettings } from './device.js'
import type { SessionStore, SessionStoreKind } from './session.js'
import type { IGCaptchaHandler, IGChallengeCodeHandler } from './auth.js'

/** HTTP transport used for private API requests. */
export type IGHttpTransport = 'fetch' | 'native-http2'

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
    /**
     * @deprecated Use `retryConfig.transport.proxy` instead.
     */
    readonly proxy?: string
    /**
     * Custom fetch implementation. This is a trusted override: DNS
     * validation and address pinning are the injected transport's
     * responsibility. Without it, the built-in pinned transport resolves
     * and validates DNS, then connects only to the validated addresses.
     */
    readonly fetchImpl?: typeof fetch
    /** DNS resolver for the built-in pinned transport. Answers are validated. */
    readonly dnsResolver?: DnsResolver
    /**
     * Allow the built-in transport to reach private/reserved addresses
     * (local development mocks). Defaults to false.
     */
    readonly allowPrivateHosts?: boolean
    /**
     * HTTP transport for private API requests. `'fetch'` (default) uses the
     * injected `fetchImpl`; `'native-http2'` uses the Node `http2` adapter
     * with ALPN `h2` and TLS 1.3 minimum. No new runtime dependency either way.
     *
     * @deprecated Use `retryConfig.transport.httpTransport` instead.
     */
    readonly httpTransport?: IGHttpTransport
    /**
     * @deprecated Use `retryConfig.timing.requestTimeout` instead.
     */
    readonly requestTimeout?: number
    /**
     * @deprecated Use `retryConfig.retry.retries` instead.
     */
    readonly retries?: number
    /**
     * Jitter range in seconds applied between transport retries of idempotent
     * requests. This is retry jitter, not login pacing: login steps are
     * spaced by `loginRequestIntervalMs` instead.
     *
     * @deprecated Use `retryConfig.timing.delayRange` instead.
     */
    readonly delayRange?: readonly [number, number]
    /**
     * Minimum spacing in milliseconds between login (`login: true`) requests.
     * Defaults to 1000. Set `0` to disable the spacing.
     *
     * @deprecated Use `retryConfig.timing.loginRequestIntervalMs` instead.
     */
    readonly loginRequestIntervalMs?: number
    /** Default challenge-code handler for password logins (see `IGPasswordLoginOptions`). */
    readonly challengeCodeHandler?: IGChallengeCodeHandler
    /** Default captcha handler for password logins (see `IGPasswordLoginOptions`). */
    readonly captchaHandler?: IGCaptchaHandler
    readonly navChain?: string
    /**
     * @deprecated Use `retryConfig.retry.maxAttempts` instead.
     */
    readonly maxAttempts?: number
    /**
     * @deprecated Use `retryConfig.retry.retryDelayMs` instead.
     */
    readonly retryDelayMs?: number
    readonly ackTimeoutMs?: number
    readonly realtime?: IGRealtimeOptions
    /**
     * Opt-in bounded retry for HTTP 429 on credential-sending login requests.
     *
     * @deprecated Use `retryConfig.retry.loginThrottleRetry` instead.
     */
    readonly loginThrottleRetry?: ThrottleRetryOptions
    /**
     * Single place for pacing, retry and transport tuning. Takes precedence
     * over the legacy flat options; a legacy option still fills any slot
     * `retryConfig` leaves empty. The client resolves the merged result
     * with {@link resolveRetryConfig}.
     */
    readonly retryConfig?: RetryConfigOptions
}

/** Pacing between requests (seconds) and the HTTP request timeout. */
export interface RetryTimingOptions {
    /** Delay range in seconds between requests. Defaults to `[0.75, 3.75]`. */
    readonly delayRange?: readonly [number, number]
    /** Request timeout in milliseconds; 0 means no timeout. */
    readonly requestTimeout?: number
    /** Minimum spacing in milliseconds between login requests. Defaults to 1000. */
    readonly loginRequestIntervalMs?: number
}

/** Retry policy for failed requests. */
export interface RetryPolicyOptions {
    /** Retries for failed HTTP requests. Defaults to 2. */
    readonly retries?: number
    /** Maximum attempts for an operation (including the first). */
    readonly maxAttempts?: number
    /** Base delay in milliseconds between retries. */
    readonly retryDelayMs?: number
    /** Opt-in bounded retry for HTTP 429 on credential-sending login requests. */
    readonly loginThrottleRetry?: ThrottleRetryOptions
}

/** Transport tuning. */
export interface RetryTransportOptions {
    /** HTTP proxy URL. */
    readonly proxy?: string
    /** HTTP transport for private API requests (`'fetch'` or `'native-http2'`). */
    readonly httpTransport?: IGHttpTransport
}

/**
 * Unified retry configuration: one option that centralizes pacing, retry
 * and transport, replacing the scattered flat `IGClientOptions` fields.
 *
 * ```ts
 * new IGClient({
 *     retryConfig: {
 *         timing: { delayRange: [1, 3], requestTimeout: 30_000 },
 *         retry: { retries: 2, retryDelayMs: 500 },
 *         transport: { proxy: 'http://127.0.0.1:8080' }
 *     }
 * })
 * ```
 */
export interface RetryConfigOptions {
    readonly timing?: RetryTimingOptions
    readonly retry?: RetryPolicyOptions
    readonly transport?: RetryTransportOptions
}

/** Merged retry configuration, with defaults applied where the client has them. */
export interface ResolvedRetryConfig {
    readonly delayRange: readonly [number, number] | undefined
    readonly requestTimeout: number | undefined
    readonly loginRequestIntervalMs: number | undefined
    readonly retries: number
    readonly maxAttempts: number | undefined
    readonly retryDelayMs: number | undefined
    readonly loginThrottleRetry: ThrottleRetryOptions | undefined
    readonly proxy: string | undefined
    readonly httpTransport: IGHttpTransport | undefined
}

/**
 * Merge `retryConfig` with the legacy flat options. `retryConfig` wins
 * whenever it sets a slot; legacy options fill the gaps. Pure function, no
 * I/O, so the client factory and tests share the same resolution.
 */
export const resolveRetryConfig = (options: IGClientOptions): ResolvedRetryConfig => {
    const config = options.retryConfig ?? {}
    const delayRange = config.timing?.delayRange ?? options.delayRange
    return {
        delayRange:
            delayRange === undefined
                ? undefined
                : [Math.min(delayRange[0], delayRange[1]), Math.max(delayRange[0], delayRange[1])],
        requestTimeout: config.timing?.requestTimeout ?? options.requestTimeout,
        loginRequestIntervalMs:
            config.timing?.loginRequestIntervalMs ?? options.loginRequestIntervalMs,
        retries: config.retry?.retries ?? options.retries ?? 2,
        maxAttempts: config.retry?.maxAttempts ?? options.maxAttempts,
        retryDelayMs: config.retry?.retryDelayMs ?? options.retryDelayMs,
        loginThrottleRetry: config.retry?.loginThrottleRetry ?? options.loginThrottleRetry,
        proxy: config.transport?.proxy ?? options.proxy,
        httpTransport: config.transport?.httpTransport ?? options.httpTransport
    }
}
