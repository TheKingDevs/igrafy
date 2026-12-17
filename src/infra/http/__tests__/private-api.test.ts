import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { ClientThrottledError } from '@domain/errors.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { PrivateApi } from '@infra/http/private-api.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'

const makeContext = (fetchImpl: typeof fetch): RequestContext => ({
    domain: 'i.instagram.com',
    locale: 'en_US',
    country: 'US',
    countryCode: 1,
    timezoneOffset: 0,
    userAgent: 'Instagram test',
    device: IG_DEFAULT_DEVICE,
    uuids: {
        phoneId: 'phone-1',
        uuid: 'uuid-1',
        clientSessionId: 'session-1',
        advertisingId: 'adid-1',
        androidDeviceId: 'android-1',
        requestId: 'request-1',
        traySessionId: 'tray-1'
    },
    cookies: { csrftoken: 'old-csrf' },
    token: 'old-csrf',
    userId: '42',
    logger: createNoopLogger(),
    fetchImpl,
    requestTimeout: 0,
    retries: 0,
    lastJson: {}
})

describe('PrivateApi', () => {
    it('rejects non-platform URLs and never signs credentials to them', async () => {
        let called = false
        const fetchImpl: typeof fetch = async () => {
            called = true
            return new Response('{}', { status: 200 })
        }
        const context = makeContext(fetchImpl)
        context.authorization = 'Bearer super-secret-token'
        const api = new PrivateApi(context)

        await assert.rejects(
            api.request('accounts/login/', {}, { url: 'https://evil.example/steal' }),
            /not allowed/
        )
        const headers = api.headers('https://evil.example/steal')
        assert.equal(headers.Cookie, undefined)
        assert.equal(headers.Authorization, undefined)
        assert.equal(called, false)
    })

    it('sends signed bodies and updates cookies from responses', async () => {
        let captured: RequestInit | undefined
        const fetchImpl: typeof fetch = async (_input, init) => {
            captured = init
            return new Response(JSON.stringify({ status: 'ok', user: { pk: 42 } }), {
                status: 200,
                headers: {
                    'set-cookie': 'csrftoken=new-csrf; Path=/',
                    'ig-set-x-mid': 'MID-1',
                    'content-type': 'application/json'
                }
            })
        }
        const context = makeContext(fetchImpl)
        const api = new PrivateApi(context)

        const json = await api.request('accounts/login/', { username: 'teste' }, { login: true })

        assert.deepEqual(json, { status: 'ok', user: { pk: 42 } })
        const body = String(captured?.body)
        const prefix = 'signed_body=SIGNATURE.'
        assert.ok(body.startsWith(prefix))
        assert.deepEqual(JSON.parse(decodeURIComponent(body.slice(prefix.length))), {
            username: 'teste'
        })
        assert.equal(captured?.method, 'POST')
        const headers = new Headers(captured?.headers)
        assert.equal(headers.get('X-IG-App-ID'), '567067343352427')
        assert.match(headers.get('Cookie') ?? '', /csrftoken=old-csrf/)
        assert.equal(context.token, 'new-csrf')
        assert.equal(context.mid, 'MID-1')
        assert.deepEqual(context.lastJson, json)
    })

    it('emits sanitized raw request and response events', async () => {
        const events: Array<{ event: string; payload: Record<string, unknown> }> = []
        const fetchImpl: typeof fetch = async () =>
            new Response('{"status":"ok"}', {
                status: 201,
                headers: { 'content-type': 'application/json' }
            })
        const context = {
            ...makeContext(fetchImpl),
            emit: (event: string, payload: unknown) =>
                events.push({ event, payload: payload as Record<string, unknown> })
        }
        const api = new PrivateApi(context)

        await api.request('direct_v2/inbox/', { cursor: 'secret-value' }, { signed: false })

        const request = events.find((entry) => entry.event === 'raw_request')?.payload
        const response = events.find((entry) => entry.event === 'raw_response')?.payload
        assert.ok(request)
        assert.ok(response)
        assert.equal(request.url, 'https://i.instagram.com/api/v1/direct_v2/inbox/')
        assert.equal(request.method, 'POST')
        assert.equal(request.hasBody, true)
        assert.equal(response.status, 201)
        assert.equal(response.ok, true)
        assert.ok(!JSON.stringify(events).includes('secret-value'))
    })

    it('form-encodes unsigned POST data', async () => {
        let captured: RequestInit | undefined
        const fetchImpl: typeof fetch = async (_input, init) => {
            captured = init
            return new Response('{"status":"ok"}', {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const api = new PrivateApi(makeContext(fetchImpl))

        await api.request('direct_v2/threads/broadcast/text/', { text: 'oi' }, { signed: false })

        const headers = new Headers(captured?.headers)
        assert.match(headers.get('Content-Type') ?? '', /^application\/x-www-form-urlencoded/)
        const form = new URLSearchParams(String(captured?.body))
        assert.equal(form.get('text'), 'oi')
    })

    it('supports options-only calls and transparent GET requests', async () => {
        const urls: string[] = []
        const fetchImpl: typeof fetch = async (input) => {
            urls.push(String(input))
            return new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const api = new PrivateApi(makeContext(fetchImpl))

        await api.request('direct_v2/inbox/', { params: { limit: 10 } })

        assert.equal(urls[0], 'https://i.instagram.com/api/v1/direct_v2/inbox/?limit=10')
    })

    it('does not replay login requests on throttling', async () => {
        let calls = 0
        const fetchImpl: typeof fetch = async () => {
            calls += 1
            return new Response('', { status: 429 })
        }
        const api = new PrivateApi({ ...makeContext(fetchImpl), retries: 2 })

        await assert.rejects(
            () => api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true }),
            ClientThrottledError
        )
        assert.equal(calls, 1)
    })

    it('keeps the transport retry budget for non-login requests', async () => {
        let calls = 0
        const fetchImpl: typeof fetch = async () => {
            calls += 1
            return calls === 1
                ? new Response('', { status: 429 })
                : new Response(JSON.stringify({ status: 'ok' }), {
                      status: 200,
                      headers: { 'content-type': 'application/json' }
                  })
        }
        const api = new PrivateApi({ ...makeContext(fetchImpl), retries: 2 })

        assert.deepEqual(await api.request('direct_v2/inbox/'), { status: 'ok' })
        assert.equal(calls, 2)
    })

    it('keeps request options separate from payload data', async () => {
        let captured: RequestInit | undefined
        const fetchImpl: typeof fetch = async (_input, init) => {
            captured = init
            return new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const api = new PrivateApi(makeContext(fetchImpl))

        await api.request('accounts/logout/', { _uuid: 'uuid-1' }, { signed: false })

        assert.equal(captured?.method, 'POST')
        assert.equal(new URLSearchParams(String(captured?.body)).get('_uuid'), 'uuid-1')
    })

    it('paces login requests randomly after a fast previous response', async () => {
        const sleeps: number[] = []
        let now = 10_000
        const fetchImpl: typeof fetch = async () =>
            new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        const api = new PrivateApi({
            ...makeContext(fetchImpl),
            loginPacing: {
                now: () => now,
                random: () => 0,
                sleep: async (ms) => {
                    sleeps.push(ms)
                    now += ms
                }
            }
        })

        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })
        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })
        // Previous response is now older than the 1s threshold: no pacing.
        now += 1000
        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })

        assert.deepEqual(sleeps, [750])
    })

    it('does not space non-login requests', async () => {
        const startedAt: number[] = []
        const fetchImpl: typeof fetch = async () => {
            startedAt.push(Date.now())
            return new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const api = new PrivateApi(makeContext(fetchImpl))

        await api.request('direct_v2/inbox/')
        await api.request('direct_v2/inbox/')

        const gap = (startedAt[1] ?? 0) - (startedAt[0] ?? 0)
        assert.ok(gap < 500, `expected no login pacing, got ${gap}ms`)
    })

    it('honours an explicit login interval of zero', async () => {
        const startedAt: number[] = []
        const fetchImpl: typeof fetch = async () => {
            startedAt.push(Date.now())
            return new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const api = new PrivateApi({ ...makeContext(fetchImpl), loginRequestIntervalMs: 0 })

        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })
        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })

        const gap = (startedAt[1] ?? 0) - (startedAt[0] ?? 0)
        assert.ok(gap < 500, `expected no login pacing, got ${gap}ms`)
    })
})

describe('PrivateApi Android headers and pacing', () => {
    it('sends Android headers without browser fetch metadata', () => {
        const context = makeContext(async () => new Response('{}'))
        context.timezoneOffset = -14400
        context.igURur = '"rur-value"'
        context.igWwwClaim = 'claim-value'
        const headers = new PrivateApi(context).headers('https://i.instagram.com/api/v1/feed/')
        assert.equal(headers.Origin, undefined)
        assert.equal(headers.Referer, undefined)
        assert.equal(headers['Sec-Fetch-Site'], undefined)
        assert.equal(headers['Sec-Fetch-Mode'], undefined)
        assert.equal(headers['Sec-Fetch-Dest'], undefined)
        assert.equal(headers['Accept-Encoding'], 'gzip, deflate')
        assert.equal(headers['X-IG-Timezone-Offset'], '-14400')
        assert.ok(Number(headers['X-Pigeon-Rawclienttime']) > 1_000_000_000_000)
        assert.equal(headers['IG-U-RUR'], 'rur-value')
        assert.equal(headers['X-IG-WWW-Claim'], 'claim-value')
        assert.equal(headers['IG-U-DS-USER-ID'], '42')
    })

    it('does not echo region or claim hints before login', () => {
        const context = makeContext(async () => new Response('{}'))
        context.userId = undefined
        context.igURur = 'rur-stale'
        context.igWwwClaim = 'claim-stale'
        const headers = new PrivateApi(context).headers('https://i.instagram.com/api/v1/feed/')
        assert.equal(headers['IG-U-RUR'], undefined)
        assert.equal(headers['X-IG-WWW-Claim'], '0')
        assert.equal(headers['IG-U-DS-USER-ID'], undefined)
        assert.equal(headers['IG-INTENDED-USER-ID'], '0')
    })

    it('never sends an expired device identity header', () => {
        const context = makeContext(async () => new Response('{}'))
        const expired = Math.floor(Date.now() / 1000) - 10
        context.usdidHeader = `device.${expired}.signature`
        context.usdidHeaderExpiresAt = expired
        const api = new PrivateApi(context)
        assert.equal(api.headers('https://i.instagram.com/api/v1/feed/')['X-Meta-Usdid'], undefined)
        context.usdidHeaderExpiresAt = undefined
        assert.equal(api.headers('https://i.instagram.com/api/v1/feed/')['X-Meta-Usdid'], undefined)
    })

    it('honours cookie domain, path, secure and expiry scopes', async () => {
        const seen: string[] = []
        const fetchImpl: typeof fetch = async (input, init) => {
            seen.push(new Headers(init?.headers).get('Cookie') ?? '')
            if (String(input).includes('set-cookies')) {
                const headers = new Headers({ 'content-type': 'application/json' })
                headers.append(
                    'set-cookie',
                    'sessionid=shared; Domain=.instagram.com; Path=/; Secure'
                )
                headers.append('set-cookie', 'apionly=1; Domain=.instagram.com; Path=/api')
                headers.append('set-cookie', 'gone=1; Domain=.instagram.com; Path=/; Max-Age=0')
                return new Response('{"status":"ok"}', { status: 200, headers })
            }
            return new Response('{"status":"ok"}', {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const context = makeContext(fetchImpl)
        context.cookies = { wwwonly: '1' }
        context.cookieScopes = {
            wwwonly: { domain: 'www.instagram.com', path: '/', hostOnly: true }
        }
        const api = new PrivateApi(context)
        await api.request('set-cookies/', { login: true })
        await api.request('direct_v2/inbox/')
        const wwwHeaders = api.headers('https://www.instagram.com/api/v1/users/web_profile_info/')
        assert.match(seen[1] ?? '', /sessionid=shared/)
        assert.match(seen[1] ?? '', /apionly=1/)
        assert.ok(!(seen[1] ?? '').includes('wwwonly'))
        assert.ok(!(seen[1] ?? '').includes('gone'))
        assert.match(wwwHeaders.Cookie ?? '', /wwwonly=1/)
        assert.equal(context.cookieScopes?.sessionid?.domain, 'instagram.com')
    })

    it('creates a fresh timeout signal for every attempt', async () => {
        const signals: AbortSignal[] = []
        let calls = 0
        const fetchImpl: typeof fetch = async (_input, init) => {
            calls += 1
            if (init?.signal) signals.push(init.signal)
            return calls === 1
                ? new Response('', { status: 503 })
                : new Response('{"status":"ok"}', {
                      status: 200,
                      headers: { 'content-type': 'application/json' }
                  })
        }
        const api = new PrivateApi({
            ...makeContext(fetchImpl),
            retries: 1,
            requestTimeout: 60_000,
            delayRange: [0, 0],
            loginPacing: { sleep: async () => undefined, random: () => 0 }
        })
        assert.deepEqual(await api.request('direct_v2/inbox/'), { status: 'ok' })
        assert.equal(signals.length, 2)
        assert.notEqual(signals[0], signals[1])
    })
})
