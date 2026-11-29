import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { assertSafeHttpUrl } from '../shared/url-guard.js'
import { parseMcpMessage } from './json-rpc.js'
import type { McpMessage, McpTransport } from './types.js'

/** Shared options for the fetch-based MCP transports. */
export interface HttpMcpTransportOptions {
    readonly fetch?: typeof fetch
    readonly headers?: Readonly<Record<string, string>>
    readonly signal?: AbortSignal
    /** Allow localhost/private destinations for local agents and tests. */
    readonly allowPrivateHosts?: boolean
    /** Maximum accepted response line, in bytes; prevents unbounded buffering. */
    readonly maxLineBytes?: number
    readonly requestTimeoutMs?: number
}

/** Combine caller and transport cancellation without requiring a newer Node runtime. */
const combinedSignal = (
    ...signals: ReadonlyArray<AbortSignal | undefined>
): AbortSignal | undefined => {
    const active = signals.filter((signal): signal is AbortSignal => Boolean(signal))
    if (!active.length) return undefined
    if (typeof AbortSignal.any === 'function') return AbortSignal.any(active)
    const controller = new AbortController()
    for (const signal of active) {
        if (signal.aborted) controller.abort()
        else signal.addEventListener('abort', () => controller.abort(), { once: true })
    }
    return controller.signal
}

/** Dispatch each MCP message as an NDJSON POST and read NDJSON responses. */
export const createHttpMcpTransport = (
    url: string,
    options: HttpMcpTransportOptions = {}
): McpTransport => {
    const target = assertSafeHttpUrl(url, { allowPrivateHosts: options.allowPrivateHosts })
    const handlers = new Set<(message: McpMessage) => void>()
    let closed = false

    return {
        send: async (message) => {
            if (closed) return
            const signal = combinedSignal(
                options.signal,
                options.requestTimeoutMs ? AbortSignal.timeout(options.requestTimeoutMs) : undefined
            )
            const response = await (options.fetch ?? fetch)(target.toString(), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
                    Accept: 'application/json, application/x-ndjson',
                    ...options.headers
                },
                body: `${JSON.stringify(message)}\n`,
                ...(signal ? { signal } : {})
            })
            if (!response.ok) throw new Error(`MCP HTTP transport failed: ${response.status}`)
            if (!response.body) return
            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            const limit = options.maxLineBytes ?? 1024 * 1024
            try {
                for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    buffer += decoder.decode(value, { stream: true })
                    let index = buffer.indexOf('\n')
                    while (index >= 0) {
                        const line = buffer.slice(0, index)
                        buffer = buffer.slice(index + 1)
                        if (line.length > limit) throw new Error('MCP response line is too large')
                        const parsed = parseMcpMessage(line)
                        if (parsed) for (const handler of handlers) handler(parsed)
                        index = buffer.indexOf('\n')
                    }
                    if (buffer.length > limit) throw new Error('MCP response line is too large')
                }
            } finally {
                reader.releaseLock()
            }
        },
        onMessage: (handler) => {
            handlers.add(handler)
            return () => handlers.delete(handler)
        },
        close: () => {
            closed = true
            handlers.clear()
        }
    }
}

export interface SseMcpTransportOptions extends HttpMcpTransportOptions {
    /** Endpoint used to POST client messages; defaults to the event stream URL. */
    readonly postUrl?: string
    readonly reconnectDelayMs?: number
}

/** Event stream for server messages plus NDJSON POST for client messages. */
export const createSseMcpTransport = (
    url: string,
    options: SseMcpTransportOptions = {}
): McpTransport => {
    const stream = assertSafeHttpUrl(url, { allowPrivateHosts: options.allowPrivateHosts })
    const post = options.postUrl
        ? assertSafeHttpUrl(options.postUrl, { allowPrivateHosts: options.allowPrivateHosts })
        : stream
    const sender = createHttpMcpTransport(post.toString(), options)
    const handlers = new Set<(message: McpMessage) => void>()
    let closed = false
    const abort = new AbortController()

    const consume = async (): Promise<void> => {
        const requestSignal = combinedSignal(abort.signal, options.signal) ?? abort.signal
        const response = await (options.fetch ?? fetch)(stream.toString(), {
            headers: { Accept: 'text/event-stream', ...options.headers },
            signal: requestSignal
        })
        if (!response.ok) throw new Error(`MCP SSE transport failed: ${response.status}`)
        if (!response.body) return
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        const limit = options.maxLineBytes ?? 1024 * 1024
        try {
            for (;;) {
                const { done, value } = await reader.read()
                if (done) break
                if (closed) break
                buffer += decoder.decode(value, { stream: true })
                const events = buffer.split(/\r?\n\r?\n/)
                buffer = events.pop() ?? ''
                for (const event of events) {
                    for (const line of event.split(/\r?\n/)) {
                        if (!line.startsWith('data:')) continue
                        const payload = line.slice(5).trimStart()
                        if (payload.length > limit) throw new Error('MCP event is too large')
                        const parsed = parseMcpMessage(payload)
                        if (parsed) for (const handler of handlers) handler(parsed)
                    }
                }
                if (buffer.length > limit) throw new Error('MCP event is too large')
            }
        } finally {
            reader.releaseLock()
        }
    }

    void consume().catch(() => undefined)

    return {
        send: (message) => sender.send(message),
        onMessage: (handler) => {
            handlers.add(handler)
            return () => handlers.delete(handler)
        },
        close: () => {
            closed = true
            abort.abort()
            handlers.clear()
            sender.close?.()
        }
    }
}

/** Create a pair of directly connected in-memory transports for tests or embedding. */
export const createInMemoryMcpTransports = (): {
    readonly client: McpTransport
    readonly server: McpTransport
} => {
    const clientHandlers = new Set<(message: McpMessage) => void>()
    const serverHandlers = new Set<(message: McpMessage) => void>()

    const relay = (handlers: ReadonlySet<(message: McpMessage) => void>) => ({
        send: async (message: McpMessage): Promise<void> => {
            for (const handler of handlers) handler(message)
        }
    })

    return {
        client: {
            ...relay(serverHandlers),
            onMessage: (handler) => {
                clientHandlers.add(handler)
                return () => clientHandlers.delete(handler)
            },
            close: () => clientHandlers.clear()
        },
        server: {
            ...relay(clientHandlers),
            onMessage: (handler) => {
                serverHandlers.add(handler)
                return () => serverHandlers.delete(handler)
            },
            close: () => serverHandlers.clear()
        }
    }
}

/** Create a newline-delimited JSON-RPC transport over arbitrary Node streams. */
export const createStreamMcpTransport = (input: Readable, output: Writable): McpTransport => {
    const handlers = new Set<(message: McpMessage) => void>()
    const reader = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY })
    reader.on('line', (line) => {
        const message = parseMcpMessage(line)
        if (message) for (const handler of handlers) handler(message)
    })

    return {
        send: async (message) => {
            output.write(`${JSON.stringify(message)}\n`)
        },
        onMessage: (handler) => {
            handlers.add(handler)
            return () => handlers.delete(handler)
        },
        close: () => {
            handlers.clear()
            reader.close()
        }
    }
}

/** Create a stdio transport using the current process streams. */
export const createStdioMcpTransport = (
    input: Readable = process.stdin,
    output: Writable = process.stdout
): McpTransport => createStreamMcpTransport(input, output)
