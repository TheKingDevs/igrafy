import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalizeRequestOptions } from '@application/ports/private-api.js'
import { createNoopLogger } from '@application/ports/logger.js'
import {
    BadCredentials,
    ChallengeRequired,
    ClientGraphqlError,
    ClientJSONDecodeError,
    ClientNotFoundError,
    ClientStatusFail,
    DirectMessageRequestsDisabled,
    InvalidMediaId,
    InvalidTargetUser,
    ProxyAddressIsBlocked,
    VideoTooLongException
} from '@domain/errors.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import { GraphQlApi } from '@infra/http/graphql-api.js'
import { PrivateApi, type RequestContext } from '@infra/http/private-api.js'
import { isReplayableRequest, PublicApi } from '@infra/http/public-api.js'

const makeContext = (
    responses: ReadonlyArray<Response | Error>,
    patch: Partial<RequestContext> = {}
): { context: RequestContext; calls: Array<{ url: string; init: RequestInit }> } => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const queue = [...responses]
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} })
        const next = queue.shift()
        if (next instanceof Error) throw next
        if (!next) throw new Error('Unexpected fetch call')
        return next
    }) as unknown as typeof fetch
    const context: RequestContext = {
        domain: 'i.instagram.com',
        locale: 'en_US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: 0,
        userAgent: 'Instagram 400.0.0.0 Android',
        device: IG_DEFAULT_DEVICE,
        uuids: {
            phoneId: 'phone',
            uuid: 'uuid',
            clientSessionId: 'session',
            advertisingId: 'ad',
            androidDeviceId: 'android',
            requestId: 'request',
            traySessionId: 'tray'
        },
        cookies: {},
        token: '',
        logger: createNoopLogger(),
        fetchImpl,
        requestTimeout: 0,
        retries: 0,
        lastJson: {},
        ...patch
    }
    return { context, calls }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers }
    })

describe('private transport behavior', () => {
    it('rejects a non-JSON 200 instead of returning an empty object', async () => {
        const { context } = makeContext([
            new Response('<html>interstitial</html>', { status: 200 })
        ])
        const api = new PrivateApi({ ...context, userId: '42' })
        await assert.rejects(api.request('direct_v2/inbox/'), ClientJSONDecodeError)
    })

    it('keeps typed errors for status fail bodies', async () => {
        const cases: Array<[Record<string, unknown>, unknown]> = [
            [
                { status: 'fail', message: 'Direct messaging is disabled' },
                DirectMessageRequestsDisabled
            ],
            [{ status: 'fail', message: 'Invalid target user' }, InvalidTargetUser],
            [{ status: 'fail', message: 'Invalid media_id' }, InvalidMediaId],
            [{ status: 'fail', message: 'Video is too long' }, VideoTooLongException],
            [
                {
                    status: 'fail',
                    message: "The username you entered doesn't belong to an account"
                },
                BadCredentials
            ],
            [
                { status: 'fail', message: 'Instagram blocked this IP address' },
                ProxyAddressIsBlocked
            ],
            [{ status: 'fail', message: 'something else' }, ClientStatusFail]
        ]
        for (const [body, expected] of cases) {
            const { context } = makeContext([json(body)])
            const api = new PrivateApi({ ...context, userId: '42' })
            await assert.rejects(
                api.request('direct_v2/inbox/'),
                expected as never,
                JSON.stringify(body)
            )
        }
    })

    it('does not mask a challenge behind 404 as not found', async () => {
        const { context } = makeContext([
            json({ status: 'fail', message: 'challenge_required', challenge: { url: '/x/' } }, 404)
        ])
        const api = new PrivateApi({ ...context, userId: '42' })
        await assert.rejects(api.request('direct_v2/inbox/'), (error: unknown) => {
            assert.ok(error instanceof ChallengeRequired)
            assert.ok(!(error instanceof ClientNotFoundError))
            return true
        })
    })

    it('accepts a cookie-only session without a user id', async () => {
        const { context, calls } = makeContext([json({ status: 'ok' })], {
            cookies: { sessionid: 'cookie-session' }
        })
        const api = new PrivateApi(context)
        assert.deepEqual(await api.request('direct_v2/inbox/'), { status: 'ok' })
        assert.equal(calls.length, 1)
    })

    it('still rejects a session with no credential at all', async () => {
        const { context, calls } = makeContext([])
        const api = new PrivateApi(context)
        await assert.rejects(api.request('direct_v2/inbox/'), /Authentication required/)
        assert.equal(calls.length, 0)
    })
})

describe('normalizeRequestOptions', () => {
    it('keeps payloads that merely contain option-like keys as data', () => {
        assert.deepEqual(normalizeRequestOptions({ url: 'https://x', caption: 'hi' }), {
            data: { url: 'https://x', caption: 'hi' }
        })
        assert.deepEqual(normalizeRequestOptions({ method: 'share' }), {
            data: { method: 'share' }
        })
        assert.deepEqual(normalizeRequestOptions({ url: 'https://x' }), {
            data: { url: 'https://x' }
        })
    })

    it('treats the second argument as data when options follow', () => {
        assert.deepEqual(normalizeRequestOptions({ method: 'POST' }, { login: true }), {
            login: true,
            data: { method: 'POST' }
        })
    })

    it('recognizes real options', () => {
        assert.deepEqual(normalizeRequestOptions({ method: 'GET', signed: false }), {
            method: 'GET',
            signed: false
        })
        assert.deepEqual(normalizeRequestOptions({ params: { a: '1' } }), {
            params: { a: '1' }
        })
    })
})

describe('public transport behavior', () => {
    it('never replays a POST without an idempotency key', async () => {
        const { context, calls } = makeContext([json({ message: 'busy' }, 503)], { retries: 3 })
        const api = new PublicApi(context)
        await assert.rejects(
            api.request('https://www.instagram.com/api/graphql', {
                method: 'POST',
                data: { doc_id: '1' }
            })
        )
        assert.equal(calls.length, 1)
        assert.equal(isReplayableRequest({ method: 'POST', body: 'doc_id=1' }), false)
        assert.equal(
            isReplayableRequest({ method: 'POST', body: 'client_context=abc&doc_id=1' }),
            true
        )
    })

    it('retries an idempotent POST with backoff, reusing client_context', async () => {
        const delays: number[] = []
        const { context, calls } = makeContext(
            [json({ message: 'busy' }, 429, { 'retry-after': '2' }), json({ status: 'ok' })],
            {
                retries: 2,
                loginPacing: {
                    sleep: async (ms: number) => {
                        delays.push(ms)
                    }
                }
            }
        )
        const api = new PublicApi(context)
        const result = await api.request('https://www.instagram.com/api/graphql', {
            method: 'POST',
            data: { doc_id: '1', client_context: 'ctx-1' }
        })
        assert.deepEqual(result, { status: 'ok' })
        assert.equal(calls.length, 2)
        assert.equal(String(calls[0].init.body), String(calls[1].init.body))
        assert.match(String(calls[1].init.body), /client_context=ctx-1/)
        assert.deepEqual(delays, [2000])
    })

    it('uses a browser user agent on web surfaces', async () => {
        const { context, calls } = makeContext([json({ status: 'ok' })])
        await new PublicApi(context).request('https://www.instagram.com/api/graphql', {
            method: 'POST',
            data: { doc_id: '1' }
        })
        const headers = calls[0].init.headers as Record<string, string>
        assert.match(headers['User-Agent'], /Mozilla\/5\.0/)
        assert.doesNotMatch(headers['User-Agent'], /Instagram|Android/)
    })

    it('does not cache empty web tokens', async () => {
        const page = (html: string): Response =>
            new Response(html, { status: 200, headers: { 'content-type': 'text/html' } })
        const { context, calls } = makeContext([
            page('<html>login wall</html>'),
            page('["LSD",[],{"token":"lsd-1"}] ["DTSGInitData",[],{"token":"dtsg-1"}]'),
            page('<html>should not be fetched</html>')
        ])
        const api = new PublicApi(context)
        assert.deepEqual(await api.webTokens(), { lsd: '', fbDtsg: '' })
        assert.deepEqual(await api.webTokens(), { lsd: 'lsd-1', fbDtsg: 'dtsg-1' })
        assert.deepEqual(await api.webTokens(), { lsd: 'lsd-1', fbDtsg: 'dtsg-1' })
        assert.equal(calls.length, 2)
    })
})

describe('www GraphQL surface', () => {
    it('strips private Authorization and Android headers', async () => {
        const { context, calls } = makeContext([json({ data: { ok: true } })], {
            cookies: { sessionid: 'cookie-session', csrftoken: 'csrf' }
        })
        context.authorization = 'Bearer private-token'
        const api = new GraphQlApi(context)
        await api.wwwRequest('FriendlyName', {}, undefined, {
            headers: {
                Authorization: 'Bearer private-token',
                'X-IG-Android-ID': 'android-1',
                'IG-U-DS-USER-ID': '42',
                'X-Custom': 'kept'
            }
        })
        const headers = calls[0].init.headers as Record<string, string>
        assert.equal(headers.Authorization, undefined)
        assert.equal(headers['X-IG-Android-ID'], undefined)
        assert.equal(headers['IG-U-DS-USER-ID'], undefined)
        assert.equal(headers['X-Custom'], 'kept')
        assert.match(headers['User-Agent'], /Mozilla\/5\.0/)
        assert.doesNotMatch(JSON.stringify(headers), /private-token/)
    })

    it('throws a typed GraphQL error for errors payloads', async () => {
        const { context } = makeContext([
            json({ errors: [{ message: 'bad field', summary: 'Bad field' }] })
        ])
        const api = new GraphQlApi(context)
        await assert.rejects(api.wwwRequest('FriendlyName'), ClientGraphqlError)
    })
})
