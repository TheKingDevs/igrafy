import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '../../application/ports/logger.js'
import { MemorySessionStore } from '../../infrastructure/session/session-store.js'
import { IGClient } from '../IGClient.js'

const SESSION_ID = '1234567890123456789012345678901234'

describe('IGClient', () => {
    it('logs in with a session id, persists it and delegates sends', async () => {
        const urls: string[] = []
        const bodies: string[] = []
        const fetchImpl: typeof fetch = async (input, init) => {
            const url = String(input)
            urls.push(url)
            bodies.push(String(init?.body ?? ''))
            if (url.includes('/users/') && url.includes('/info/')) {
                return new Response(
                    JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            return new Response(
                JSON.stringify({
                    status: 'ok',
                    payload: { item_id: 'msg-2', thread_id: 123, client_context: 'ctx-2' }
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        }
        const store = new MemorySessionStore()
        const client = new IGClient(
            { sessionStore: store, fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        const connections: string[] = []
        client.on('connection', (event) => connections.push(event.status))

        const credentials = await client.loginBySessionId(SESSION_ID)

        assert.deepEqual(credentials, {
            userId: '123456789',
            username: 'teste',
            sessionId: SESSION_ID
        })
        assert.deepEqual(client.getCredentials(), credentials)
        const stored = await store.load()
        assert.equal(stored?.cookies.sessionid, SESSION_ID)
        assert.equal(stored?.userId, '123456789')

        await client.connect()
        assert.deepEqual(connections, ['open'])

        const result = await client.sendText({ threadId: 123 }, 'oi', { clientContext: 'ctx-2' })
        assert.equal(result.id, 'msg-2')
        assert.equal(result.clientContext, 'ctx-2')
        assert.ok(urls.some((url) => url.includes('direct_v2/threads/broadcast/text/')))
        assert.ok(bodies.some((body) => body.includes('"client_context":"ctx-2"')))
    })
})
