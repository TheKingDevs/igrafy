import { sleep } from '@utils/time.js'
import { ClientThrottledError } from '@domain/errors.js'

export interface RetryOptions {
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
    /**
     * Decides whether a failure may be retried. When omitted, only transient
     * failures are retried (see `isTransientRetryableError`); callers that
     * need a broader policy must pass an explicit predicate.
     */
    readonly isRetryable?: (error: unknown) => boolean
    readonly onRetry?: (error: unknown, attempt: number) => void | Promise<void>
    readonly delay?: (ms: number) => Promise<void>
}

/** Error codes that indicate a transient transport failure. */
const TRANSIENT_ERROR_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EPIPE'])

/**
 * Safe default retry predicate: only HTTP 429 / 5xx responses and transient
 * transport errors (reset/timeout/aborted connections). Anything else —
 * notably 4xx client errors and aborts requested by the caller — is not
 * retried, so side effects are never replayed by default.
 */
export const isTransientRetryableError = (error: unknown): boolean => {
    let current: unknown = error
    for (let depth = 0; depth < 3; depth += 1) {
        if (!current || typeof current !== 'object') return false
        const candidate = current as {
            status?: unknown
            response?: { status?: unknown }
            code?: unknown
            cause?: unknown
        }
        const status = candidate.status ?? candidate.response?.status
        if (typeof status === 'number' && (status === 429 || (status >= 500 && status < 600))) {
            return true
        }
        if (typeof candidate.code === 'string' && TRANSIENT_ERROR_CODES.has(candidate.code)) {
            return true
        }
        current = candidate.cause
    }
    return false
}

/** Bounded, opt-in retry policy for HTTP 429 responses. */
export interface ThrottleRetryOptions {
    readonly maxAttempts?: number
    readonly baseDelayMs?: number
    readonly maxDelayMs?: number
    readonly factor?: number
    readonly jitter?: number
    readonly respectRetryAfter?: boolean
    readonly delay?: (ms: number) => Promise<void>
    readonly random?: () => number
}

/** Small dependency-free retry loop shared by application services. */
export const retryOperation = async <T>(
    operation: (attempt: number) => Promise<T>,
    options: RetryOptions = {}
): Promise<T> => {
    const attempts = Math.max(1, options.maxAttempts ?? 1)
    const retryDelayMs = options.retryDelayMs ?? 0
    const delay = options.delay ?? sleep
    const isRetryable = options.isRetryable ?? isTransientRetryableError

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            return await operation(attempt)
        } catch (error) {
            if (attempt === attempts || !isRetryable(error)) throw error
            await options.onRetry?.(error, attempt)
            await delay(retryDelayMs * attempt)
        }
    }
    throw new Error('Retry operation failed')
}

/** Parse `Retry-After` in delta-seconds or HTTP-date form. */
export const parseRetryAfterMs = (
    value: string | null | undefined,
    nowMs = Date.now()
): number | undefined => {
    if (!value) return undefined
    const seconds = Number(value.trim())
    if (Number.isFinite(seconds)) {
        return seconds >= 0 ? Math.floor(seconds * 1000) : undefined
    }
    const date = Date.parse(value)
    if (!Number.isFinite(date)) return undefined
    return Math.max(0, date - nowMs)
}

/** Compute a bounded exponential delay with optional jitter. */
export const throttleDelayMs = (
    attempt: number,
    options: ThrottleRetryOptions = {},
    retryAfter?: string | null
): number => {
    if (options.respectRetryAfter !== false) {
        const parsed = parseRetryAfterMs(retryAfter)
        if (parsed !== undefined) return Math.min(options.maxDelayMs ?? 60000, parsed)
    }
    const base = options.baseDelayMs ?? 1500
    const factor = options.factor ?? 2
    const max = options.maxDelayMs ?? 60000
    const exponential = Math.min(max, base * factor ** Math.max(0, attempt - 1))
    const jitter = Math.max(0, Math.min(1, options.jitter ?? 0.25))
    const random = (options.random ?? Math.random)()
    return Math.round(exponential * (1 - jitter + jitter * random))
}

/** Whether an error represents an HTTP 429 throttling response. */
export const isThrottledError = (error: unknown): boolean => {
    if (error instanceof ClientThrottledError) return true
    if (!error || typeof error !== 'object') return false
    const status = (error as { status?: unknown }).status
    return status === 429
}

/** Retry only throttled operations; never replay arbitrary side effects. */
export const retryOnThrottle = async <T>(
    operation: (attempt: number) => Promise<T>,
    options: ThrottleRetryOptions = {}
): Promise<T> => {
    const attempts = Math.max(1, options.maxAttempts ?? 2)
    const delay = options.delay ?? sleep
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await operation(attempt)
        } catch (error) {
            if (attempt >= attempts || !isThrottledError(error)) throw error
            const retryAfter = (error as { response?: Response }).response?.headers.get(
                'retry-after'
            )
            await delay(throttleDelayMs(attempt + 1, options, retryAfter))
        }
    }
}

/** Allow-list for throttle diagnostics; no credentials or payloads can pass. */
export const redactThrottleContext = (
    context: Readonly<Record<string, unknown>>
): Record<string, unknown> => {
    const allowed = ['status', 'endpoint', 'attempt', 'delayMs', 'retryAfter'] as const
    const result: Record<string, unknown> = {}
    for (const key of allowed) {
        if (context[key] !== undefined) result[key] = context[key]
    }
    return result
}
