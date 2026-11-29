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
        assert.ok(
            bodies.some((body) => new URLSearchParams(body).get('client_context') === 'ctx-2')
        )
    })

    it('exports and imports settings and applies runtime setters', async () => {
        const client = new IGClient(
            {
                sessionStore: new MemorySessionStore(),
                fetchImpl: async () => new Response('{}'),
                realtime: { autoConnect: false }
            },
            createNoopLogger()
        )
        const exported = client.exportSettings()
        assert.equal(exported.version, 1)

        await client.importSettings({
            ...exported,
            userId: '777',
            username: 'importado',
            cookies: { sessionid: SESSION_ID, csrftoken: 'csrf-importado' }
        })
        assert.equal(client.userId, '777')
        assert.equal(client.sessionId, SESSION_ID)
        assert.equal(client.csrfToken, 'csrf-importado')

        client.setLocale('pt_BR')
        client.setDevice({ model: 'Pixel 9' })
        client.setCountry('BR', 55)
        client.setTimezoneOffset(-3 * 3600)
        client.setUuids({ uuid: 'uuid-personalizado' })
        client.setProxy('http://proxy.local:8080')

        assert.equal(client.uuid, 'uuid-personalizado')
        assert.equal(client.proxy, 'http://proxy.local:8080')
        assert.match(client.userAgent, /pt_BR/)
        assert.equal(client.exportSettings().userId, '777')
        assert.equal(client.lowlevel.publicApi, client.publicApi)
        assert.equal(client.lowlevel.graphql, client.graphql)
        assert.ok(client.authExtra)
        assert.ok(client.authFlow)
        assert.ok(client.mediaUpload)
        assert.ok(client.mediaExtras)
        assert.ok(client.musicUpload)
        assert.ok(client.misc)
        assert.ok(client.relationships)
        assert.ok(client.signupFlow)
        assert.equal(
            client.authExtra.generateTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59),
            '287082'
        )
    })

    it('normalizes quoted RUR values on import', async () => {
        const client = new IGClient(
            {
                sessionStore: new MemorySessionStore(),
                fetchImpl: async () => new Response('{}'),
                realtime: { autoConnect: false }
            },
            createNoopLogger()
        )
        await client.importSettings({ igURur: '"MAZ,123,456:abc"' })
        assert.equal(client.exportSettings().igURur, 'MAZ,123,456:abc')
    })

    it('rejects invalid imported settings', async () => {
        const client = new IGClient({ sessionStore: new MemorySessionStore() }, createNoopLogger())
        await assert.rejects(() => client.importSettings('{'))
        await assert.rejects(() => client.importSettings({ version: 2 }))
    })
})
