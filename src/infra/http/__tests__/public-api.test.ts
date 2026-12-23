import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { ClientNotFoundError, InstagramError } from '@domain/errors.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { PublicApi } from '@infra/http/public-api.js'

interface FetchCall {
    readonly url: string
    readonly init: RequestInit
}

const jsonResponse = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {}
): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers }
    })

const makeContext = (
    responses: ReadonlyArray<Response | Error>,
    options: { readonly retries?: number; readonly cookies?: Record<string, string> } = {}
): { context: RequestContext; calls: FetchCall[] } => {
    const calls: FetchCall[] = []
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
        userAgent: 'test-agent',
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
        cookies: options.cookies ?? {},
        token: '',
        logger: createNoopLogger(),
        fetchImpl,
        requestTimeout: 0,
        retries: options.retries ?? 0,
        lastJson: {}
    }
    return { context, calls }
}

const headersOf = (call: FetchCall): Record<string, string> =>
    call.init.headers as Record<string, string>

describe('PublicApi', () => {
    it('heads a short link with manual redirects and no login', async () => {
        const response = new Response(null, {
            status: 302,
            headers: { Location: 'https://www.instagram.com/p/abc/' }
        })
        const { context, calls } = makeContext([response])

        const result = await new PublicApi(context).head('https://ig.me/abc', false)

        assert.equal(context.userId, undefined)
        assert.equal(calls[0].url, 'https://ig.me/abc')
        assert.equal(calls[0].init.method, 'HEAD')
        assert.equal(calls[0].init.redirect, 'manual')
        assert.equal(result.status, 302)
        assert.equal(result.location, 'https://www.instagram.com/p/abc/')
        assert.equal(
            (result.headers as Record<string, string>).location,
            'https://www.instagram.com/p/abc/'
        )
    })

    it('follows redirects inside the allowlist and rejects leaving it', async () => {
        const inside = makeContext([
            new Response(null, {
                status: 302,
                headers: { location: 'https://www.instagram.com/final/' }
            }),
            jsonResponse({ status: 'ok' })
        ])
        assert.deepEqual(await new PublicApi(inside.context).request('https://ig.me/abc'), {
            status: 'ok'
        })
        assert.equal(inside.calls.length, 2)
        assert.equal(inside.calls[0].init.redirect, 'manual')

        const outside = makeContext([
            new Response(null, {
                status: 302,
                headers: { location: 'https://169.254.169.254/latest/meta-data/' }
            })
        ])
        await assert.rejects(
            () => new PublicApi(outside.context).request('https://www.instagram.com/x/'),
            /Private or reserved host|Host is not allowed/
        )
        assert.equal(outside.calls.length, 1)

        const downgrade = makeContext([
            new Response(null, {
                status: 302,
                headers: { location: 'http://www.instagram.com/x/' }
            })
        ])
        await assert.rejects(
            () => new PublicApi(downgrade.context).request('https://www.instagram.com/x/'),
            /HTTPS is required/
        )
        assert.equal(downgrade.calls.length, 1)
    })

    it('sends GET params and returns the parsed body while retaining lastJson', async () => {
        const body = { status: 'ok', users: [{ pk: 1 }] }
        const { context, calls } = makeContext([jsonResponse(body)])

        const result = await new PublicApi(context).request(
            'https://www.instagram.com/api/v1/users/search/',
            {
                params: { q: 'a b', cursor: undefined },
                headers: { 'X-Test': 'yes' }
            }
        )

        const url = new URL(calls[0].url)
        assert.equal(url.origin + url.pathname, 'https://www.instagram.com/api/v1/users/search/')
        assert.equal(url.searchParams.get('q'), 'a b')
        assert.equal(url.searchParams.has('cursor'), false)
        assert.equal(calls[0].init.method, 'GET')
        assert.equal(headersOf(calls[0])['X-Test'], 'yes')
        assert.equal(headersOf(calls[0]).Cookie, undefined)
        assert.deepEqual(result, body)
        assert.deepEqual(context.lastJson, body)
    })

    it('supports JSON bodies, form bodies and returnJson=false', async () => {
        const { context, calls } = makeContext([
            jsonResponse({ status: 'ok' }),
            new Response('plain text', { status: 200 })
        ])
        const api = new PublicApi(context)

        assert.deepEqual(
            await api.request('https://www.instagram.com/x/', {
                json: { a: 1, b: { c: 2 } }
            }),
            { status: 'ok' }
        )
        assert.equal(calls[0].init.method, 'POST')
        assert.equal(headersOf(calls[0])['Content-Type'], 'application/json')
        assert.equal(calls[0].init.body, '{"a":1,"b":{"c":2}}')

        const textResult = await api.request('https://www.instagram.com/x/', {
            form: { doc_id: '1', variables: '{"a":1}', skip: null },
            returnJson: false
        })
        const form = new URLSearchParams(String(calls[1].init.body))
        assert.deepEqual(textResult, { text: 'plain text' })
        assert.equal(
            headersOf(calls[1])['Content-Type'],
            'application/x-www-form-urlencoded; charset=UTF-8'
        )
        assert.equal(form.get('doc_id'), '1')
        assert.equal(form.get('variables'), '{"a":1}')
        assert.equal(form.has('skip'), false)
    })

    it('retries network errors and retryable statuses using the context budget', async () => {
        const { context, calls } = makeContext(
            [
                new Error('offline'),
                jsonResponse({ status: 'fail', message: 'later' }, 500),
                jsonResponse({ status: 'ok', value: 42 })
            ],
            { retries: 2 }
        )

        const result = await new PublicApi(context).request('https://www.instagram.com/x/')

        assert.equal(calls.length, 3)
        assert.deepEqual(result, { status: 'ok', value: 42 })
        assert.deepEqual(context.lastJson, { status: 'ok', value: 42 })
    })

    it('maps HTTP failures and status fail bodies to InstagramError', async () => {
        const missing = makeContext([jsonResponse({ message: 'Not found' }, 404)])
        await assert.rejects(
            () => new PublicApi(missing.context).request('https://www.instagram.com/missing/'),
            (error: unknown) => error instanceof ClientNotFoundError && error.status === 404
        )
        assert.deepEqual(missing.context.lastJson, { message: 'Not found' })

        const failed = makeContext([jsonResponse({ status: 'fail', message: 'bad request' })])
        await assert.rejects(
            () => new PublicApi(failed.context).request('https://www.instagram.com/x/'),
            (error: unknown) => error instanceof InstagramError && error.message === 'bad request'
        )
        assert.deepEqual(failed.context.lastJson, { status: 'fail', message: 'bad request' })
    })

    it('runs a legacy GraphQL query with compact variables and returns data', async () => {
        const data = { user: { pk: 1 } }
        const { context, calls } = makeContext([jsonResponse({ status: 'ok', data })])

        const result = await new PublicApi(context).graphqlRequest(
            { id: '1' },
            'hash-123',
            'query-456'
        )

        const url = new URL(calls[0].url)
        assert.equal(url.origin + url.pathname, 'https://www.instagram.com/graphql/query/')
        assert.equal(url.searchParams.get('variables'), '{"id":"1"}')
        assert.equal(url.searchParams.get('query_hash'), 'hash-123')
        assert.equal(url.searchParams.get('query_id'), 'query-456')
        assert.equal(headersOf(calls[0])['X-IG-App-ID'], '936619743392459')
        assert.deepEqual(result, data)

        const empty = makeContext([])
        await assert.rejects(() => new PublicApi(empty.context).graphqlRequest({}), InstagramError)
        assert.equal(empty.calls.length, 0)
    })

    it('posts doc_id queries to the public web GraphQL endpoint', async () => {
        const data = { xdt_shortcode_media: { id: '1' } }
        const { context, calls } = makeContext([jsonResponse({ data })], {
            cookies: { csrftoken: 'csrf-1' }
        })

        const result = await new PublicApi(context).docIdGraphqlRequest(
            '12345',
            { shortcode: 'abc' },
            { headers: { 'X-Extra': '1' }, referer: 'https://www.instagram.com/p/abc/' }
        )

        assert.equal(calls[0].url, 'https://www.instagram.com/api/graphql')
        assert.equal(calls[0].init.method, 'POST')
        const form = new URLSearchParams(String(calls[0].init.body))
        assert.equal(form.get('doc_id'), '12345')
        assert.equal(form.get('variables'), '{"shortcode":"abc"}')
        assert.equal(form.get('server_timestamps'), 'true')
        assert.equal(headersOf(calls[0])['X-CSRFToken'], 'csrf-1')
        assert.equal(headersOf(calls[0])['X-Extra'], '1')
        assert.equal(headersOf(calls[0]).Referer, 'https://www.instagram.com/p/abc/')
        assert.deepEqual(result, data)
    })

    it('performs anonymous top search', async () => {
        const body = { status: 'ok', users: [], has_more: true }
        const { context, calls } = makeContext([jsonResponse(body)])

        const result = await new PublicApi(context).topSearch('instagram')

        const url = new URL(calls[0].url)
        assert.equal(url.origin + url.pathname, 'https://www.instagram.com/web/search/topsearch/')
        assert.equal(url.searchParams.get('context'), 'blended')
        assert.equal(url.searchParams.get('query'), 'instagram')
        assert.equal(url.searchParams.get('include_reel'), 'true')
        assert.ok(url.searchParams.get('rank_token'))
        assert.equal(context.userId, undefined)
        assert.deepEqual(result, body)
    })

    it('bootstraps lsd/fb_dtsg tokens and sends them with doc-id requests', async () => {
        const html = new Response(
            '<script>["LSD",[],{"token":"lsd-token"}]</script>' +
                '<script>["DTSGInitData",[],{"token":"dtsg-token"}]</script>',
            { status: 200, headers: { 'content-type': 'text/html' } }
        )
        const query = jsonResponse({ data: { ok: true } })
        const { context, calls } = makeContext([html, query])

        const result = await new PublicApi(context).docIdGraphqlRequest(
            '999',
            { shortcode: 'abc' },
            { includeLsd: true, includeFbDtsg: true, friendlyName: 'PolarisTestQuery' }
        )

        assert.equal(calls[0].url, 'https://www.instagram.com/')
        assert.equal(calls[1].url, 'https://www.instagram.com/api/graphql')
        const form = new URLSearchParams(String(calls[1].init.body))
        assert.equal(form.get('doc_id'), '999')
        assert.equal(form.get('lsd'), 'lsd-token')
        assert.equal(form.get('fb_dtsg'), 'dtsg-token')
        assert.equal(headersOf(calls[1])['X-FB-LSD'], 'lsd-token')
        assert.equal(headersOf(calls[1])['X-FB-Friendly-Name'], 'PolarisTestQuery')
        assert.deepEqual(result, { ok: true })
    })

    it('captures www Set-Cookie values into the jar with scopes', async () => {
        const headers = new Headers({ 'content-type': 'text/html' })
        headers.append('set-cookie', 'csrftoken=csrf-web; Domain=.instagram.com; Path=/; Secure')
        headers.append('set-cookie', 'mid=mid-web; Domain=.instagram.com; Path=/; Secure')
        headers.append('set-cookie', 'ig_did=did-web; Path=/; Secure')
        const home = new Response('<html></html>', { status: 200, headers })
        const { context } = makeContext([home], {
            cookies: { sessionid: 'saved-1', ds_user_id: '42' }
        })
        let changed = 0
        context.onSessionChanged = () => {
            changed += 1
        }

        const ready = await new PublicApi(context).ensureWebSession()

        assert.equal(ready, true)
        assert.equal(context.cookies.csrftoken, 'csrf-web')
        assert.equal(context.cookies.mid, 'mid-web')
        assert.equal(context.cookies.ig_did, 'did-web')
        assert.equal(context.cookieScopes?.csrftoken?.domain, 'instagram.com')
        assert.equal(context.cookieScopes?.ig_did?.hostOnly, true)
        assert.equal(context.token, 'csrf-web')
        assert.ok(changed >= 1)
    })

    it('skips the web bootstrap when csrftoken already exists', async () => {
        const { context, calls } = makeContext([], {
            cookies: { sessionid: 'saved-1', csrftoken: 'csrf-1' }
        })

        assert.equal(await new PublicApi(context).ensureWebSession(), true)
        assert.equal(calls.length, 0)
    })

    it('sends web cookies, not mobile headers, on www requests', async () => {
        const { context, calls } = makeContext([jsonResponse({ data: { user: { pk: 7 } } })], {
            cookies: { sessionid: 'saved-1', csrftoken: 'csrf-1', ds_user_id: '42' }
        })
        context.authorization = 'Bearer mobile-token'

        await new PublicApi(context).request(
            'https://www.instagram.com/api/v1/users/web_profile_info/?username=ana',
            { headers: { 'X-IG-App-ID': '936619743392459' } }
        )

        const headers = headersOf(calls[0])
        assert.match(headers.Cookie ?? '', /sessionid=saved-1/)
        assert.match(headers.Cookie ?? '', /csrftoken=csrf-1/)
        assert.equal(headers.Authorization, undefined)
        assert.ok(!/instagram|android/i.test(headers['User-Agent'] ?? ''))
    })
})
