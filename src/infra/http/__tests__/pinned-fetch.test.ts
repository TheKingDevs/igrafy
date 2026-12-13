import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { describe, it } from 'node:test'
import {
    createPinnedFetch,
    fetchWithValidatedRedirects,
    isPinnedFetch,
    resolveValidatedAddresses
} from '@infra/http/pinned-fetch.js'
import { assertSafeHttpUrl } from '@shared/url-guard.js'

describe('resolveValidatedAddresses', () => {
    it('rejects a hostname resolving to a private address (rebinding)', async () => {
        await assert.rejects(
            resolveValidatedAddresses('cdn.example.test', {
                resolver: async () => [{ address: '169.254.169.254', family: 4 }]
            }),
            /resolves to 169\.254\.169\.254/
        )
    })

    it('rejects mixed public and private answers', async () => {
        await assert.rejects(
            resolveValidatedAddresses('cdn.example.test', {
                resolver: async () => [
                    { address: '93.184.216.34', family: 4 },
                    { address: 'fd00:ec2::254', family: 6 }
                ]
            }),
            /Private or reserved host/
        )
        await assert.rejects(
            resolveValidatedAddresses('cdn.example.test', {
                resolver: async () => [
                    { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
                    { address: '10.0.0.5', family: 4 }
                ]
            }),
            /Private or reserved host/
        )
    })

    it('accepts public answers and IP literals without DNS', async () => {
        const answers = await resolveValidatedAddresses('cdn.example.test.', {
            resolver: async (hostname) => {
                assert.equal(hostname, 'cdn.example.test')
                return [{ address: '93.184.216.34', family: 4 }]
            }
        })
        assert.deepEqual(answers, [{ address: '93.184.216.34', family: 4 }])
        assert.deepEqual(await resolveValidatedAddresses('93.184.216.34'), [
            { address: '93.184.216.34', family: 4 }
        ])
        await assert.rejects(resolveValidatedAddresses('127.0.0.1'), /Private or reserved/)
        await assert.rejects(resolveValidatedAddresses('localhost'), /Private or reserved/)
    })

    it('allows private answers only with the explicit opt-out', async () => {
        const answers = await resolveValidatedAddresses('localhost', {
            allowPrivateHosts: true,
            resolver: async () => [{ address: '127.0.0.1', family: 4 }]
        })
        assert.deepEqual(answers, [{ address: '127.0.0.1', family: 4 }])
    })
})

describe('createPinnedFetch', () => {
    it('connects to the validated address keeping the original Host', async (t) => {
        let seenHost = ''
        const server = createServer((request, response) => {
            seenHost = request.headers.host ?? ''
            if (request.url === '/redirect') {
                response.writeHead(302, { location: '/final' })
                response.end()
                return
            }
            response.writeHead(200, { 'content-type': 'text/plain' })
            response.end('pinned-ok')
        })
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
        t.after(() => server.close())
        const port = (server.address() as { port: number }).port
        const pinned = createPinnedFetch({
            allowPrivateHosts: true,
            keepAlive: false,
            resolver: async () => [{ address: '127.0.0.1', family: 4 }]
        })
        assert.equal(isPinnedFetch(pinned), true)
        const response = await pinned(`http://media.example.test:${port}/redirect`)
        assert.equal(response.status, 200)
        assert.equal(response.redirected, true)
        assert.equal(await response.text(), 'pinned-ok')
        assert.equal(seenHost, `media.example.test:${port}`)
    })

    it('never connects when DNS answers private (rebinding)', async () => {
        let resolutions = 0
        const pinned = createPinnedFetch({
            resolver: async () => {
                resolutions += 1
                return [{ address: '127.0.0.1', family: 4 }]
            }
        })
        await assert.rejects(
            pinned('https://media.example.test/file.jpg'),
            /resolves to 127\.0\.0\.1/
        )
        assert.equal(resolutions, 1)
    })

    it('survives a null-body response carrying content-encoding', async (t) => {
        const server = createServer((_request, response) => {
            response.writeHead(304, { 'content-encoding': 'gzip' })
            response.end()
        })
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
        t.after(() => server.close())
        const port = (server.address() as { port: number }).port
        const pinned = createPinnedFetch({
            allowPrivateHosts: true,
            keepAlive: false,
            resolver: async () => [{ address: '127.0.0.1', family: 4 }]
        })
        const response = await pinned(`http://media.example.test:${port}/cached`)
        assert.equal(response.status, 304)
    })

    it('rejects instead of crashing when the signal aborts during DNS', async () => {
        const controller = new AbortController()
        const pinned = createPinnedFetch({
            resolver: async () => {
                controller.abort(new Error('deadline'))
                return [{ address: '93.184.216.34', family: 4 }]
            }
        })
        await assert.rejects(
            pinned('https://media.example.test/file.jpg', { signal: controller.signal }),
            /deadline/
        )
        const preAborted = new AbortController()
        preAborted.abort(new Error('already aborted'))
        await assert.rejects(
            pinned('https://media.example.test/file.jpg', { signal: preAborted.signal }),
            /already aborted/
        )
    })

    it('rejects credentials in the URL and non-http protocols', async () => {
        const pinned = createPinnedFetch()
        await assert.rejects(pinned('https://user:pass@example.com/'), /Credentials in URLs/)
        await assert.rejects(pinned('file:///etc/passwd'), /Unsupported URL protocol/)
    })
})

describe('fetchWithValidatedRedirects', () => {
    it('rejects a redirect to a private host before requesting it', async () => {
        const calls: string[] = []
        const fetchImpl: typeof fetch = async (input) => {
            calls.push(String(input))
            return new Response(null, {
                status: 302,
                headers: { location: 'http://169.254.169.254/latest/meta-data/' }
            })
        }
        await assert.rejects(
            fetchWithValidatedRedirects(
                fetchImpl,
                'https://example.com/start',
                { method: 'GET', headers: { Cookie: 'session=secret' } },
                {
                    validateUrl: (next) => {
                        assertSafeHttpUrl(next.toString(), { requireHttps: true })
                    }
                }
            ),
            /Private or reserved host|HTTPS is required/
        )
        assert.deepEqual(calls, ['https://example.com/start'])
    })

    it('strips credential headers when the host changes', async () => {
        const seen: Array<Record<string, string>> = []
        const fetchImpl: typeof fetch = async (input, init) => {
            seen.push({ ...(init?.headers as Record<string, string>) })
            if (String(input).includes('one.example')) {
                return new Response(null, {
                    status: 307,
                    headers: { location: 'https://two.example/final' }
                })
            }
            return new Response('ok', { status: 200 })
        }
        const response = await fetchWithValidatedRedirects(
            fetchImpl,
            'https://one.example/start',
            {
                method: 'POST',
                body: 'payload',
                headers: {
                    Cookie: 'session=secret',
                    Authorization: 'Bearer x',
                    'X-Api-Key': 'key-1',
                    'X-CSRFToken': 'csrf-1',
                    'X-Keep': '1'
                }
            },
            {
                validateUrl: (next) => {
                    assertSafeHttpUrl(next.toString(), { requireHttps: true })
                }
            }
        )
        assert.equal(response.status, 200)
        assert.equal(seen[1]?.Cookie, undefined)
        assert.equal(seen[1]?.Authorization, undefined)
        assert.equal(seen[1]?.['X-Api-Key'], undefined)
        assert.equal(seen[1]?.['X-CSRFToken'], undefined)
        assert.equal(seen[1]?.['X-Keep'], '1')
    })
})
