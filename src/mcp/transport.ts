import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { parseMcpMessage } from './json-rpc.js'
import type { McpMessage, McpTransport } from './types.js'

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
