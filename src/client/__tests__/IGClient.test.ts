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

    it('delegates message pin and unpin to the Unipile adapter', async () => {
        const urls: string[] = []
        const bodies: string[] = []
        const fetchImpl: typeof fetch = async (input, init) => {
            urls.push(String(input))
            bodies.push(String(init?.body ?? ''))
            return new Response(JSON.stringify({ object: 'Message' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const client = new IGClient(
            {
                sessionStore: new MemorySessionStore(),
                fetchImpl,
                realtime: { autoConnect: false },
                unipile: { apiKey: 'secret-key', accountId: 'acc_123' }
            },
            createNoopLogger()
        )

        assert.equal(client.unipile.configured, true)
        assert.equal(client.lowlevel.unipile, client.unipile)
        assert.equal(await client.pinMessage('chat-1', 'msg-1'), true)
        assert.equal(await client.unpinMessage('chat-1', 'msg-1'), true)
        assert.equal(
            await client.setChatPicture('chat-1', {
                data: Buffer.from('image-bytes'),
                mimeType: 'image/jpeg',
                filename: 'foto.jpg'
            }),
            true
        )
        assert.deepEqual(bodies.slice(0, 2), [
            JSON.stringify({ pin_status: true }),
            JSON.stringify({ pin_status: false })
        ])
        assert.equal(urls[0], 'https://api.unipile.com/v2/acc_123/chats/chat-1/messages/msg-1/pin')
        assert.equal(urls[2], 'https://api.unipile.com/v2/acc_123/chats/chat-1')
        assert.deepEqual(JSON.parse(bodies[2]), {
            picture: {
                content: Buffer.from('image-bytes').toString('base64'),
                content_type: 'image/jpeg',
                filename: 'foto.jpg'
            }
        })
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

    it('captures raw events with onAny and optional body capture', async () => {
        const fetchImpl: typeof fetch = async (input) => {
            const url = String(input)
            if (url.includes('/users/') && url.includes('/info/')) {
                return new Response(
                    JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            return new Response(JSON.stringify({ status: 'ok', theme: { id: '1' } }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const client = new IGClient(
            { sessionStore: new MemorySessionStore(), fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        const seen: Array<{ event: string; payload: unknown }> = []
        const off = client.onAny((event, payload) => {
            seen.push({ event: String(event), payload })
        })
        client.setHttpCapture(true)
        await client.loginBySessionId(SESSION_ID)
        await client.request('direct_v2/threads/123/', { signed: false })

        const rawRequest = seen.find((entry) => entry.event === 'raw_request')
        const rawResponse = seen.find(
            (entry) =>
                entry.event === 'raw_response' &&
                (entry.payload as { endpoint?: string }).endpoint === 'direct_v2/threads/123/'
        )
        assert.ok(rawRequest)
        assert.ok(rawResponse)
        assert.deepEqual((rawResponse?.payload as { response?: unknown }).response, {
            status: 'ok',
            theme: { id: '1' }
        })
        off()
    })

    it('exposes unredacted raw HTTP bodies when explicitly requested', async () => {
        const fetchImpl: typeof fetch = async (input) => {
            const url = String(input)
            if (url.includes('/users/') && url.includes('/info/')) {
                return new Response(
                    JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            return new Response(
                JSON.stringify({ status: 'ok', sessionid: 'secret-session', value: 1 }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        }
        const client = new IGClient(
            { sessionStore: new MemorySessionStore(), fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        const seen: Array<{ event: string; payload: unknown }> = []
        client.onAny((event, payload) => seen.push({ event: String(event), payload }))
        client.setHttpCapture(true, { raw: true })
        await client.loginBySessionId(SESSION_ID)
        await client.request('direct_v2/threads/broadcast/theme/', {
            data: { thread_id: '123', theme_id: 'abc', _uuid: 'uuid' },
            signed: false
        })
        const rawRequest = seen.find(
            (entry) =>
                entry.event === 'raw_request' &&
                (entry.payload as { endpoint?: string }).endpoint ===
                    'direct_v2/threads/broadcast/theme/'
        )
        const rawResponse = seen.find(
            (entry) =>
                entry.event === 'raw_response' &&
                (entry.payload as { endpoint?: string }).endpoint ===
                    'direct_v2/threads/broadcast/theme/'
        )
        assert.deepEqual((rawRequest?.payload as { body?: unknown }).body, {
            thread_id: '123',
            theme_id: 'abc',
            _uuid: 'uuid'
        })
        assert.deepEqual((rawResponse?.payload as { response?: unknown }).response, {
            status: 'ok',
            sessionid: 'secret-session',
            value: 1
        })
    })

    it('lê o tema atual da thread a partir da resposta privada', async () => {
        const fetchImpl: typeof fetch = async (input) => {
            const url = String(input)
            if (url.includes('/users/') && url.includes('/info/')) {
                return new Response(
                    JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            if (url.includes('/direct_v2/threads/')) {
                return new Response(
                    JSON.stringify({
                        status: 'ok',
                        thread: {
                            pk: '123',
                            theme: { id: '456' },
                            theme_data: {
                                theme_id: 456,
                                name: 'Pixel Dreamscape',
                                theme_type: 2,
                                gradient_colors: ['FF0D3F61'],
                                alternative_themes: [
                                    {
                                        theme_id: 789,
                                        name: 'Pixel Dreamscape',
                                        theme_type: 2,
                                        is_deprecated: true
                                    }
                                ]
                            }
                        }
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            return new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const client = new IGClient(
            { sessionStore: new MemorySessionStore(), fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        await client.loginBySessionId(SESSION_ID)
        const theme = await client.threadTheme('123')
        assert.deepEqual(theme, {
            id: '456',
            name: 'Pixel Dreamscape',
            themeType: 2,
            gradientColors: ['FF0D3F61'],
            alternatives: [
                {
                    id: '789',
                    name: 'Pixel Dreamscape',
                    themeType: 2,
                    isDeprecated: true
                }
            ],
            raw: {
                theme_id: 456,
                name: 'Pixel Dreamscape',
                theme_type: 2,
                gradient_colors: ['FF0D3F61'],
                alternative_themes: [
                    {
                        theme_id: 789,
                        name: 'Pixel Dreamscape',
                        theme_type: 2,
                        is_deprecated: true
                    }
                ]
            }
        })
    })

    it('lista os temas oferecidos pelo seletor do Direct', async () => {
        const urls: string[] = []
        const fetchImpl: typeof fetch = async (input) => {
            const url = String(input)
            urls.push(url)
            if (url.includes('/users/') && url.includes('/info/')) {
                return new Response(
                    JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            return new Response(
                JSON.stringify({
                    status: 'ok',
                    status_code: '200',
                    themes: [
                        {
                            theme_id: 741311439775765,
                            name: 'Love',
                            subtitle: 'Romance',
                            theme_type: 2,
                            is_deprecated: false,
                            gradient_colors: ['FF0D3F61', 'FF7B2D2D'],
                            background_preview_url: 'https://example.test/bg.png',
                            icon_url: 'https://example.test/icon.png',
                            alternative_themes: [{ theme_id: 789, name: 'Pixel Dreamscape' }]
                        }
                    ]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        }
        const client = new IGClient(
            { sessionStore: new MemorySessionStore(), fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        await client.loginBySessionId(SESSION_ID)
        const themes = await client.selectableThreadThemes()

        assert.ok(urls.some((url) => url.includes('/direct_v2/selectable_themes/')))
        assert.equal(themes.length, 1)
        assert.deepEqual(themes[0], {
            id: '741311439775765',
            name: 'Love',
            subtitle: 'Romance',
            themeType: 2,
            isDeprecated: false,
            gradientColors: ['FF0D3F61', 'FF7B2D2D'],
            backgroundPreviewUrl: 'https://example.test/bg.png',
            iconUrl: 'https://example.test/icon.png',
            alternatives: [
                {
                    id: '789',
                    name: 'Pixel Dreamscape',
                    subtitle: null,
                    themeType: null,
                    isDeprecated: false,
                    gradientColors: [],
                    backgroundPreviewUrl: null,
                    iconUrl: null,
                    alternatives: [],
                    raw: { theme_id: 789, name: 'Pixel Dreamscape' }
                }
            ],
            raw: themes[0]?.raw
        })
    })

    it('aplica um tema com o contrato set_theme do Direct', async () => {
        const calls: Array<{ url: string; body: string }> = []
        const fetchImpl: typeof fetch = async (input, init) => {
            const url = String(input)
            if (url.includes('/users/') && url.includes('/info/')) {
                return new Response(
                    JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            }
            calls.push({ url, body: String(init?.body ?? '') })
            return new Response(JSON.stringify({ status: 'ok', status_code: '200' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const client = new IGClient(
            { sessionStore: new MemorySessionStore(), fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        await client.loginBySessionId(SESSION_ID)
        const result = await client.setThreadTheme('123', 741311439775765)

        const call = calls.find((entry) => entry.url.includes('/set_theme/'))
        assert.ok(call)
        assert.ok(call.url.includes('/direct_v2/threads/123/set_theme/741311439775765/'))
        const form = new URLSearchParams(call.body)
        assert.equal(form.get('theme_id'), '741311439775765')
        assert.equal(form.get('thread_v2_id'), '123')
        assert.ok(form.get('_uuid'))
        assert.deepEqual(result, { ok: true, status: 'ok', statusCode: 200 })
    })

    it('rejeita ids de tema que possam alterar o path antes de requisitar', async () => {
        const urls: string[] = []
        const fetchImpl: typeof fetch = async (input) => {
            const url = String(input)
            urls.push(url)
            return new Response(
                JSON.stringify({ status: 'ok', user: { pk: 123456789, username: 'teste' } }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        }
        const client = new IGClient(
            { sessionStore: new MemorySessionStore(), fetchImpl, realtime: { autoConnect: false } },
            createNoopLogger()
        )
        await client.loginBySessionId(SESSION_ID)
        const before = urls.length

        await assert.rejects(() => client.setThreadTheme('123', '../456'), TypeError)
        assert.equal(urls.length, before)
    })
})
