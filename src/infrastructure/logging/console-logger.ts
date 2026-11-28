import type { Logger, LogLevel } from '../../application/ports/logger.js'

const LEVELS: Readonly<Record<LogLevel, number>> = Object.freeze({
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
    silent: 100
})

/** Zero-dependency default logger, matching zapo-js `ConsoleLogger` behaviour. */
export class ConsoleLogger implements Logger {
    public constructor(private readonly level: LogLevel = 'warn') {}

    private write(
        level: Exclude<LogLevel, 'silent'>,
        message: string,
        context?: Readonly<Record<string, unknown>>
    ): void {
        if (LEVELS[level] < LEVELS[this.level]) return
        const prefix = `[zapigram] ${level}`
        const method = level === 'debug' ? 'debug' : level
        // eslint-disable-next-line no-console
        console[method](prefix, message, context ?? {})
    }

    public debug(message: string, context?: Readonly<Record<string, unknown>>): void {
        this.write('debug', message, context)
    }

    public info(message: string, context?: Readonly<Record<string, unknown>>): void {
        this.write('info', message, context)
    }

    public warn(message: string, context?: Readonly<Record<string, unknown>>): void {
        this.write('warn', message, context)
    }

    public error(message: string, context?: Readonly<Record<string, unknown>>): void {
        this.write('error', message, context)
    }
}
