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

    it('spaces login requests by about one second by default', async () => {
        const startedAt: number[] = []
        const fetchImpl: typeof fetch = async () => {
            startedAt.push(Date.now())
            return new Response(JSON.stringify({ status: 'ok' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
        const api = new PrivateApi(makeContext(fetchImpl))

        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })
        await api.request('accounts/login/', { _uuid: 'uuid-1' }, { login: true })

        assert.equal(startedAt.length, 2)
        const gap = (startedAt[1] ?? 0) - (startedAt[0] ?? 0)
        assert.ok(gap >= 900, `expected a ~1000ms login gap, got ${gap}ms`)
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
