import { sleep } from '../utils/time.js'

export interface RetryOptions {
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
    readonly isRetryable?: (error: unknown) => boolean
    readonly onRetry?: (error: unknown, attempt: number) => void | Promise<void>
    readonly delay?: (ms: number) => Promise<void>
}

/** Small dependency-free retry loop shared by application services. */
export const retryOperation = async <T>(
    operation: (attempt: number) => Promise<T>,
    options: RetryOptions = {}
): Promise<T> => {
    const attempts = Math.max(1, options.maxAttempts ?? 1)
    const retryDelayMs = options.retryDelayMs ?? 0
    const delay = options.delay ?? sleep
    const isRetryable = options.isRetryable ?? (() => true)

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
