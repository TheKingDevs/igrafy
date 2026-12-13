import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { DnsResolver } from '@shared/dns.js'
import { assertSafeHttpUrl } from '@shared/url-guard.js'
import {
    createPinnedFetch,
    fetchWithValidatedRedirects,
    isPinnedFetch,
    type PinnedFetch
} from '@infra/http/pinned-fetch.js'
import { parseMcpMessage } from './json-rpc.js'
import type { McpMessage, McpTransport } from './types.js'

/** Shared options for the fetch-based MCP transports. */
export interface HttpMcpTransportOptions {
    readonly fetch?: typeof fetch
    readonly headers?: Readonly<Record<string, string>>
    readonly signal?: AbortSignal
    /**
     * Allow localhost/private destinations (and plain http) for local
     * agents and tests. Without it, HTTPS is required and destinations
     * resolving to private/reserved addresses are rejected.
     */
    readonly allowPrivateHosts?: boolean
    /** DNS resolver for the built-in pinned transport, mainly for tests. */
    readonly resolver?: DnsResolver
    /** Redirect hops followed, each revalidated. Defaults to 5. */
    readonly maxRedirects?: number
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

/** Validate an MCP endpoint: HTTPS unless private hosts were opted into. */
const assertMcpUrl = (url: string, options: HttpMcpTransportOptions): URL =>
    assertSafeHttpUrl(url, {
        allowPrivateHosts: options.allowPrivateHosts,
        requireHttps: !options.allowPrivateHosts
    })

/**
 * Fetch for MCP transports: the built-in pinned transport unless the
 * caller injected a custom fetch (a trusted override). Redirects are
 * followed manually and every hop is revalidated either way.
 */
const mcpTransportFetch = (options: HttpMcpTransportOptions): typeof fetch =>
    options.fetch ??
    createPinnedFetch({
        allowPrivateHosts: options.allowPrivateHosts,
        resolver: options.resolver
    })

const mcpFetch = (
    transport: typeof fetch,
    options: HttpMcpTransportOptions,
    url: URL,
    init: RequestInit
): Promise<Response> =>
    fetchWithValidatedRedirects(transport, url.toString(), init, {
        maxRedirects: options.maxRedirects ?? 5,
        validateUrl: (next) => {
            assertMcpUrl(next.toString(), options)
        }
    })

/** Dispatch each MCP message as an NDJSON POST and read NDJSON responses. */
export const createHttpMcpTransport = (
    url: string,
    options: HttpMcpTransportOptions = {}
): McpTransport => {
    const target = assertMcpUrl(url, options)
    const transport = mcpTransportFetch(options)
    const handlers = new Set<(message: McpMessage) => void>()
    let closed = false

    return {
        send: async (message) => {
            if (closed) return
            const signal = combinedSignal(
                options.signal,
                options.requestTimeoutMs ? AbortSignal.timeout(options.requestTimeoutMs) : undefined
            )
            const response = await mcpFetch(transport, options, target, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
                    Accept: 'application/json, application/x-ndjson',
                    ...options.headers
                },
                body: `${JSON.stringify(message)}\n`,
                ...(signal ? { signal } : {})
            })
            if (!response.ok) {
                await response.body?.cancel().catch(() => undefined)
                throw new Error(`MCP HTTP transport failed: ${response.status}`)
            }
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
            } catch (error) {
                await reader.cancel().catch(() => undefined)
                throw error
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
            if (isPinnedFetch(transport)) (transport as PinnedFetch).close()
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
    const stream = assertMcpUrl(url, options)
    const post = options.postUrl ? assertMcpUrl(options.postUrl, options) : stream
    const sender = createHttpMcpTransport(post.toString(), options)
    const transport = mcpTransportFetch(options)
    const handlers = new Set<(message: McpMessage) => void>()
    let closed = false
    const abort = new AbortController()

    const consume = async (): Promise<void> => {
        const requestSignal = combinedSignal(abort.signal, options.signal) ?? abort.signal
        const response = await mcpFetch(transport, options, stream, {
            headers: { Accept: 'text/event-stream', ...options.headers },
            signal: requestSignal
        })
        if (!response.ok) {
            await response.body?.cancel().catch(() => undefined)
            throw new Error(`MCP SSE transport failed: ${response.status}`)
        }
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
            if (isPinnedFetch(transport)) (transport as PinnedFetch).close()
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
