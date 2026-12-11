/** Validate send retry settings before a Direct broadcast. */
export const validateSendOptions = (options: {
    readonly ackTimeoutMs?: number
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
}): void => {
    if (options.ackTimeoutMs !== undefined && options.ackTimeoutMs <= 0) {
        throw new TypeError('ackTimeoutMs must be greater than zero')
    }
    if (options.maxAttempts !== undefined && options.maxAttempts < 1) {
        throw new TypeError('maxAttempts must be at least one')
    }
    if (options.retryDelayMs !== undefined && options.retryDelayMs < 0) {
        throw new TypeError('retryDelayMs cannot be negative')
    }
}

/** Transport error codes that indicate a retryable Direct send failure. */
const RETRYABLE_SEND_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EPIPE'])

/**
 * Whether a Direct send failure is worth retrying, decided from structured
 * error fields (`status`/`code`/`name`, following `cause`) instead of
 * matching substrings in the message. HTTP 429 / 5xx, transient socket
 * errors and fetch timeouts are retryable; anything else — including
 * caller aborts (`AbortError`) and 4xx rejections — is not.
 */
export const isRetryableSendError = (error: unknown): boolean => {
    let current: unknown = error
    for (let depth = 0; depth < 3; depth += 1) {
        if (!current || typeof current !== 'object') return false
        const candidate = current as {
            status?: unknown
            response?: { status?: unknown }
            code?: unknown
            name?: unknown
            cause?: unknown
        }
        const status = candidate.status ?? candidate.response?.status
        if (typeof status === 'number') {
            return status === 429 || (status >= 500 && status < 600)
        }
        if (typeof candidate.code === 'string' && RETRYABLE_SEND_CODES.has(candidate.code)) {
            return true
        }
        if (candidate.name === 'TimeoutError') return true
        current = candidate.cause
    }
    return false
}
