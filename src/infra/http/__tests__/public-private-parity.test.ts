import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeApi, makeRequestContext, makeSession } from '../../../__tests__/factories.js'
import { GraphQlApi } from '@infra/http/graphql-api.js'
import { PublicApi } from '@infra/http/public-api.js'

interface SeenRequest {
    readonly url: string
    readonly method: string
    readonly headers: Record<string, string>
    readonly body: string
}

const jsonResponse = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
    })

const makePublic = (handler: (request: SeenRequest) => Response | Promise<Response>) => {
    const seen: SeenRequest[] = []
    const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
        const request: SeenRequest = {
            url: String(input),
            method: init.method ?? 'GET',
            headers: { ...((init.headers ?? {}) as Record<string, string>) },
            body: typeof init.body === 'string' ? init.body : ''
        }
        seen.push(request)
        return handler(request)
    }) as typeof fetch
    const context = makeRequestContext(fetchImpl)
    context.domain = 'www.instagram.com'
    context.cookies = { csrftoken: 'csrf-1', sessionid: 'session-1' }
    return { api: new PublicApi(context), context, seen }
}

describe('public dedicated helpers', () => {
    it('setPublicUserAgent applies to public and GraphQL requests', async () => {
        const { api, seen } = makePublic(async (request) =>
            request.url.includes('/graphql/query/')
                ? jsonResponse({ status: 'ok', data: { ok: true } })
                : jsonResponse({ status: 'ok' })
        )
        assert.equal(api.setPublicUserAgent('public-agent', 'graphql-agent'), true)
        await api.publicRequest('https://www.instagram.com/api/v1/users/web_profile_info/')
        assert.equal(seen[0]?.headers['User-Agent'], 'public-agent')
        await api.publicGraphqlRequest({ id: '1' }, 'hash-1')
        assert.equal(seen[1]?.headers['User-Agent'], 'graphql-agent')
        assert.ok(seen[1]?.url.includes('query_hash=hash-1'))
        assert.ok(seen[1]?.url.includes(encodeURIComponent('{"id":"1"}')))
    })

    it('publicHead does not follow redirects by default', async () => {
        const { api, seen } = makePublic(
            async () =>
                new Response(null, {
                    status: 302,
                    headers: { location: 'https://www.instagram.com/accounts/login/' }
                })
        )
        const result = await api.publicHead('https://www.instagram.com/someone/')
        assert.equal(seen[0]?.method, 'HEAD')
        assert.equal(result.status, 302)
        assert.equal(result.location, 'https://www.instagram.com/accounts/login/')
    })

    it('publicRequest honors per-call retries and header overrides', async () => {
        let attempts = 0
        const { api, seen } = makePublic(async () => {
            attempts += 1
            return attempts < 3
                ? jsonResponse({ message: 'busy' }, 503)
                : jsonResponse({ status: 'ok' })
        })
        const result = await api.publicRequest('https://www.instagram.com/api/v1/feed/', {
            retriesCount: 2,
            updateHeaders: { 'X-Test': '1' }
        })
        assert.equal(result.status, 'ok')
        assert.equal(attempts, 3)
        assert.equal(seen[0]?.headers['X-Test'], '1')
        await assert.rejects(
            api.publicRequest('https://www.instagram.com/api/v1/feed/', { retriesCount: 99 }),
            /retriesCount/
        )
    })

    it('publicDocIdGraphqlRequest posts doc_id and returns data', async () => {
        const { api, seen } = makePublic(async () => jsonResponse({ data: { user: { id: '42' } } }))
        const data = await api.publicDocIdGraphqlRequest('doc-1', { id: '42' })
        assert.deepEqual(data, { user: { id: '42' } })
        assert.ok(seen[0]?.url.endsWith('/api/graphql'))
        const body = new URLSearchParams(seen[0]?.body)
        assert.equal(body.get('doc_id'), 'doc-1')
        assert.equal(body.get('variables'), '{"id":"42"}')
        assert.equal(seen[0]?.headers['X-CSRFToken'], 'csrf-1')
    })

    it('locationFeed uses the legacy query hash and caps count at 50', async () => {
        const { api, seen } = makePublic(async () =>
            jsonResponse({
                status: 'ok',
                data: { location: { id: '123', name: 'Place' } }
            })
        )
        const location = await api.locationFeed('123', 16, 'cursor-1')
        assert.deepEqual(location, { id: '123', name: 'Place' })
        assert.ok(seen[0]?.url.includes('query_hash=1b84447a4d8b6d6d0426fefb34514485'))
        const variables = new URL(seen[0]?.url ?? '').searchParams.get('variables')
        assert.deepEqual(JSON.parse(variables ?? '{}'), {
            id: '123',
            first: 16,
            after: 'cursor-1'
        })
        await assert.rejects(api.locationFeed('123', 51), /greater than 50/)
    })
})

describe('private GraphQL dedicated helper', () => {
    it('posts the raw payload to the private GraphQL endpoint', async () => {
        const { api, calls } = makeApi({ data: { ok: true } })
        const context = makeRequestContext()
        const session = makeSession()
        context.uuids = session.uuids
        const graphql = new GraphQlApi(context, api)
        const result = await graphql.privateGraphqlRequest(
            { fb_api_req_friendly_name: 'SomeQuery', variables: '{}' },
            { 'X-Test': '1' }
        )
        assert.deepEqual(result, { data: { ok: true } })
        assert.equal(calls[0]?.endpoint, '/graphql')
        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/api/graphql')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(calls[0]?.options.headers?.['X-FB-Friendly-Name'], 'SomeQuery')
        assert.equal(calls[0]?.options.headers?.['X-Test'], '1')
        assert.equal(calls[0]?.options.data?.variables, '{}')
    })
})
