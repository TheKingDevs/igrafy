import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttp2Server } from 'node:http2'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import type { SessionStore } from '@domain/types/session.js'
import { MemorySessionStore } from '@infra/session/session-store.js'
import { IGClient } from '@client/IGClient.js'
import { createIGClientDependencies } from '@client/IGClientFactory.js'

const listen = async (server: {
    listen: (port: number, host: string, callback: () => void) => unknown
    address: () => { port: number } | string | null
}): Promise<number> => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    return typeof address === 'object' && address ? address.port : 0
}

const waitFor = async (condition: () => boolean, timeoutMs = 3000): Promise<void> => {
    const deadline = Date.now() + timeoutMs
    while (!condition()) {
        if (Date.now() > deadline) throw new Error('condition not met in time')
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
}

describe('IGClient close', () => {
    it('is idempotent and leaves injected fetch/store to the caller', async () => {
        let fetchCloseCalls = 0
        let storeCloseCalls = 0
        const fetchImpl = Object.assign(async () => new Response('{}'), {
            close: () => {
                fetchCloseCalls += 1
            }
        }) as typeof fetch
        const store: SessionStore = Object.assign(new MemorySessionStore(), {
            close: async () => {
                storeCloseCalls += 1
            }
        })
        const client = new IGClient(
            { fetchImpl, sessionStore: store, realtime: { autoConnect: false } },
            createNoopLogger()
        )

        await Promise.all([client.close(), client.close()])
        await client.dispose()

        assert.equal(fetchCloseCalls, 0)
        assert.equal(storeCloseCalls, 0)
    })

    it('destroys cached HTTP/2 sessions and stays usable afterwards', async (t) => {
        const server = createHttp2Server()
        let sessions = 0
        let closedSessions = 0
        server.on('session', (session) => {
            sessions += 1
            session.once('close', () => {
                closedSessions += 1
            })
        })
        server.on('stream', (stream) => {
            stream.respond({ ':status': 200 })
            stream.end('ok')
        })
        const port = await listen(server)
        t.after(() => server.close())

        const dependencies = createIGClientDependencies(
            {
                httpTransport: 'native-http2',
                allowPrivateHosts: true,
                realtime: { autoConnect: false }
            },
            createNoopLogger()
        )
        const client = new IGClient(dependencies)
        const fetchImpl = dependencies.env.context.fetchImpl

        assert.equal(await (await fetchImpl(`http://127.0.0.1:${port}/`)).text(), 'ok')
        assert.equal(sessions, 1)

        await client.close()
        await client.close()
        await waitFor(() => closedSessions === 1)

        // Close releases resources, it is not a logout or a terminal
        // state: the next request opens a fresh session.
        assert.equal(await (await fetchImpl(`http://127.0.0.1:${port}/`)).text(), 'ok')
        assert.equal(sessions, 2)
        await client.close()
        await waitFor(() => closedSessions === 2)
    })

    it('destroys pooled pinned sockets and stays usable afterwards', async (t) => {
        const server = createHttpServer((_request, response) => {
            response.writeHead(200, { 'content-type': 'text/plain' })
            response.end('ok')
        })
        let connections = 0
        let closedConnections = 0
        server.on('connection', (socket) => {
            connections += 1
            socket.once('close', () => {
                closedConnections += 1
            })
        })
        const port = await listen(server)
        t.after(() => server.close())

        const dependencies = createIGClientDependencies(
            { allowPrivateHosts: true, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        const client = new IGClient(dependencies)
        const fetchImpl = dependencies.env.context.fetchImpl

        assert.equal(await (await fetchImpl(`http://127.0.0.1:${port}/`)).text(), 'ok')
        assert.equal(connections, 1)
        assert.equal(closedConnections, 0)

        await client.close()
        await waitFor(() => closedConnections === 1)

        assert.equal(await (await fetchImpl(`http://127.0.0.1:${port}/`)).text(), 'ok')
        assert.equal(connections, 2)
        await client.dispose()
        await waitFor(() => closedConnections === 2)
    })

    it('lets a child process exit on its own after close (h2 and pinned proxy)', async () => {
        const fixture = join(process.cwd(), 'src/client/__tests__/fixtures/close-child.mts')
        for (const mode of ['h2', 'pinned-proxy']) {
            const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) => {
                execFile(
                    process.execPath,
                    ['--import', 'tsx', fixture, mode],
                    { timeout: 15_000, cwd: process.cwd() },
                    (error, stdout) => {
                        if (error) reject(error)
                        else resolve({ stdout })
                    }
                )
            })
            assert.match(stdout, /200/)
            assert.match(stdout, /closed/)
        }
    })
})
