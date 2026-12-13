import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import {
    createHttpMcpTransport,
    createInMemoryMcpTransports,
    createSseMcpTransport,
    createStreamMcpTransport
} from '@mcp/transport.js'
import type { McpMessage, McpNotification } from '@mcp/types.js'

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

    it('posts NDJSON messages and dispatches NDJSON responses', async () => {
        const response: McpMessage = { jsonrpc: '2.0', id: 1, result: { ok: true } }
        let body = ''
        const fetchImpl: typeof fetch = async (_input, init) => {
            body = String(init?.body)
            return new Response(`${JSON.stringify(response)}\n`, {
                status: 200,
                headers: { 'content-type': 'application/x-ndjson' }
            })
        }
        const transport = createHttpMcpTransport('https://example.test/mcp', {
            fetch: fetchImpl
        })
        const received = new Promise<McpMessage>((resolve) => transport.onMessage(resolve))
        const request: McpMessage = { jsonrpc: '2.0', id: 1, method: 'ping' }
        await transport.send(request)
        assert.equal(body, `${JSON.stringify(request)}\n`)
        assert.deepEqual(await received, response)
        transport.close?.()
    })

    it('dispatches SSE data frames and posts through the same transport', async () => {
        const message: McpMessage = { jsonrpc: '2.0', id: 2, result: { ok: true } }
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(message)}\n\n`))
                controller.close()
            }
        })
        let posts = 0
        const fetchImpl: typeof fetch = async (_input, init) => {
            if (init?.method === 'POST') {
                posts += 1
                return new Response('{}', { status: 200 })
            }
            return new Response(stream, {
                status: 200,
                headers: { 'content-type': 'text/event-stream' }
            })
        }
        const transport = createSseMcpTransport('https://example.test/mcp/events', {
            postUrl: 'https://example.test/mcp/messages',
            fetch: fetchImpl
        })
        const received = new Promise<McpMessage>((resolve) => transport.onMessage(resolve))
        assert.deepEqual(await received, message)
        await transport.send({ jsonrpc: '2.0', id: 2, method: 'ping' })
        assert.equal(posts, 1)
        transport.close?.()
    })

    it('requires HTTPS unless private hosts are explicitly allowed', async () => {
        assert.throws(() => createHttpMcpTransport('http://example.test/mcp'), /HTTPS is required/)
        assert.throws(
            () => createHttpMcpTransport('http://127.0.0.1:9/mcp'),
            /Private or reserved host|HTTPS is required/
        )
        const fetchImpl: typeof fetch = async () => new Response('{}', { status: 200 })
        const transport = createHttpMcpTransport('http://127.0.0.1:9/mcp', {
            fetch: fetchImpl,
            allowPrivateHosts: true
        })
        await transport.send(ping)
        transport.close?.()
    })

    it('rejects redirects to private hosts and downgrades', async () => {
        const calls: string[] = []
        const toPrivate: typeof fetch = async (input) => {
            calls.push(String(input))
            return new Response(null, {
                status: 307,
                headers: { location: 'https://169.254.169.254/latest/meta-data/' }
            })
        }
        const transport = createHttpMcpTransport('https://example.test/mcp', {
            fetch: toPrivate
        })
        await assert.rejects(transport.send(ping), /Private or reserved host/)
        assert.deepEqual(calls, ['https://example.test/mcp'])
        transport.close?.()

        const downgrade: typeof fetch = async () =>
            new Response(null, {
                status: 307,
                headers: { location: 'http://example.test/mcp' }
            })
        const second = createHttpMcpTransport('https://example.test/mcp', {
            fetch: downgrade
        })
        await assert.rejects(second.send(ping), /HTTPS is required/)
        second.close?.()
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
