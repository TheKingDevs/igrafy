import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { createInMemoryMcpTransports, createStreamMcpTransport } from '../transport.js'
import type { McpMessage, McpNotification } from '../types.js'

const ping: McpNotification = { jsonrpc: '2.0', method: 'notifications/initialized' }

describe('MCP transports', () => {
    it('relays messages between in-memory client and server endpoints', async () => {
        const { client, server } = createInMemoryMcpTransports()
        const received: McpMessage[] = []
        const unsubscribe = server.onMessage((message) => received.push(message))

        await client.send(ping)
        assert.deepEqual(received, [ping])

        unsubscribe()
        await client.send(ping)
        assert.equal(received.length, 1)
        server.close?.()
        client.close?.()
    })

    it('serializes and parses newline-delimited JSON over streams', async () => {
        const input = new PassThrough()
        const output = new PassThrough()
        const chunks: string[] = []
        output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()))
        const transport = createStreamMcpTransport(input, output)

        const written = new Promise<string>((resolve) =>
            output.once('data', (chunk: Buffer) => resolve(chunk.toString()))
        )
        await transport.send(ping)
        assert.equal(await written, `${JSON.stringify(ping)}\n`)

        const received = new Promise<McpMessage>((resolve) => {
            transport.onMessage(resolve)
        })
        input.write(`${JSON.stringify(ping)}\n`)
        assert.deepEqual(await received, ping)

        transport.close?.()
        input.destroy()
        output.destroy()
    })

    it('ignores malformed stream lines', async () => {
        const input = new PassThrough()
        const output = new PassThrough()
        const transport = createStreamMcpTransport(input, output)
        let calls = 0
        transport.onMessage(() => {
            calls += 1
        })

        input.write('{invalid}\n')
        await new Promise<void>((resolve) => setImmediate(resolve))
        assert.equal(calls, 0)

        transport.close?.()
        input.destroy()
        output.destroy()
    })
})
