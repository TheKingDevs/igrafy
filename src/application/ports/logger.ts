export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'

/** Structured logger contract. Values belong in `context`, never in the message. */
export interface Logger {
    debug(message: string, context?: Readonly<Record<string, unknown>>): void
    info(message: string, context?: Readonly<Record<string, unknown>>): void
    warn(message: string, context?: Readonly<Record<string, unknown>>): void
    error(message: string, context?: Readonly<Record<string, unknown>>): void
}

export const createNoopLogger = (): Logger => ({
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined
})
