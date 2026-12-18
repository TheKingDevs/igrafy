import type { IGRealtimeOptions } from '@domain/types/client.js'

export interface ReconnectPolicyOptions {
    readonly enabled: boolean
    readonly maxAttempts: number
    readonly delayMs: number
    readonly maxDelayMs: number
    readonly backoff: number
    readonly jitter: number
}

/** Resolves reconnect settings with defensive defaults. */
export const resolveReconnectOptions = (
    options: IGRealtimeOptions | undefined = {}
): ReconnectPolicyOptions => ({
    enabled: options.autoReconnect ?? true,
    maxAttempts: Math.max(0, options.maxReconnectAttempts ?? 5),
    delayMs: Math.max(0, options.reconnectDelayMs ?? 1_000),
    maxDelayMs: Math.max(0, options.reconnectMaxDelayMs ?? 30_000),
    backoff: Math.max(1, options.reconnectBackoff ?? 2),
    jitter: Math.min(1, Math.max(0, options.reconnectJitter ?? 0.2))
})

/** Tracks reconnect attempts and computes capped exponential delays. */
export class ReconnectPolicy {
    private attempts = 0

    public constructor(private readonly options: ReconnectPolicyOptions) {}

    public get enabled(): boolean {
        return this.options.enabled
    }

    public get attemptCount(): number {
        return this.attempts
    }

    public get nextAttempt(): number {
        return this.attempts + 1
    }

    public shouldRetry(): boolean {
        if (!this.options.enabled) return false
        return this.options.maxAttempts === 0 || this.attempts < this.options.maxAttempts
    }

    public advance(): void {
        this.attempts += 1
    }

    public reset(): void {
        this.attempts = 0
    }

    public delayForNext(): number {
        const exponential = this.options.delayMs * this.options.backoff ** this.attempts
        const capped = Math.min(exponential, this.options.maxDelayMs)
        const variance = capped * this.options.jitter * (Math.random() * 2 - 1)
        return Math.max(0, Math.round(capped + variance))
    }
}

/** Timer that does not keep a Node process alive solely for a reconnect. */
export const reconnectDelay = (ms: number): Promise<void> => reconnectWait(ms).promise

/** A reconnect backoff wait that shutdown can cut short instead of awaiting. */
export interface ReconnectWait {
    readonly promise: Promise<void>
    wake(): void
}

export const reconnectWait = (ms: number): ReconnectWait => {
    let wake: () => void = () => undefined
    const promise = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        timer.unref?.()
        wake = () => {
            clearTimeout(timer)
            resolve()
        }
    })
    return { promise, wake: () => wake() }
}
