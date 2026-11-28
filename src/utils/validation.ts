/** Validate send retry settings using the same invariants as zapo-js. */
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

export const isRetryableSendError = (error: unknown): boolean =>
    /timeout|socket|connection|closed|fetch failed|econnreset/i.test(
        error instanceof Error ? error.message : String(error)
    )
