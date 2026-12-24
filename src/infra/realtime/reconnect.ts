import type { IGRealtimeOptions } from '@domain/types/client.js'

export interface ReconnectPolicyOptions {
    readonly enabled: boolean
    readonly maxAttempts: number
    readonly delayMs: number
    readonly maxDelayMs: number
    readonly backoff: number
    readonly jitter: number
    /**
     * How long a connection must survive before it counts as stable and
     * clears the attempt counter. A socket the server drops inside this
     * window (for example at the MQTT keepalive deadline) is a failed
     * attempt, not a success: resetting on every CONNACK would reconnect
     * forever at the initial delay and never reach `maxAttempts`.
     */
    readonly stableAfterMs?: number
}

/** Default stability window before a connection clears reconnect attempts. */
export const RECONNECT_STABLE_AFTER_MS = 60_000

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
    private connectedAt: number | null = null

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
        this.connectedAt = null
    }

    /** Records an established connection; attempts clear only once it proves stable. */
    public noteConnected(now = Date.now()): void {
        this.connectedAt = now
    }

    /**
     * Records the loss of an established connection. Surviving the
     * stability window clears the counter; dropping sooner keeps it, so
     * the reconnect that produced this socket stays counted, the delay
     * keeps growing (up to its cap) and a finite `maxAttempts`
     * eventually stops a flapping socket instead of resetting on every
     * CONNACK. Each reconnect try itself is counted by `advance()` when
     * it starts.
     */
    public noteFailure(now = Date.now()): void {
        if (this.connectedAt === null) return
        const stableAfterMs = this.options.stableAfterMs ?? RECONNECT_STABLE_AFTER_MS
        if (now - this.connectedAt >= stableAfterMs) this.attempts = 0
        this.connectedAt = null
    }

    public delayForNext(): number {
        const exponential = this.options.delayMs * this.options.backoff ** this.attempts
        const capped = Math.min(exponential, this.options.maxDelayMs)
        const variance = capped * this.options.jitter * (Math.random() * 2 - 1)
        return Math.max(0, Math.round(capped + variance))
    }
}

/**
 * Resolves the PINGREQ interval for a read loop. The CONNECT packet
 * advertises a keepalive and the server closes a socket that sends
 * nothing within roughly 1.5x that window, so pinging cannot default to
 * off: omitted means half the keepalive, an explicit `0` disables it.
 */
export const resolvePingIntervalMs = (
    options: IGRealtimeOptions | undefined,
    keepAliveSeconds: number
): number => {
    if (options?.pingIntervalMs !== undefined) return Math.max(0, options.pingIntervalMs)
    return Math.max(1_000, Math.round(keepAliveSeconds * 500))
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
