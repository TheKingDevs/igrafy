import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    normalizeRequestOptions,
    type PrivateApiPort,
    type PrivateRequestOptions
} from '@application/ports/private-api.js'
import { createNoopLogger } from '@application/ports/logger.js'
import { ClientForbiddenError, InstagramError } from '@domain/errors.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { GraphQlApi } from '@infra/http/graphql-api.js'

interface PrivateCall {
    readonly endpoint: string
    readonly options: PrivateRequestOptions
}

const jsonResponse = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
    })

const makeContext = (
    responses: ReadonlyArray<Response | Error> = [],
    options: {
        readonly cookies?: Record<string, string>
        readonly lastJson?: Record<string, unknown>
    } = {}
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
        retries: 0,
        lastJson: options.lastJson ?? {}
    }
    return { context, calls }
}

const fakePrivateApi = (result: Record<string, unknown> = { status: 'ok' }) => {
    const calls: PrivateCall[] = []
    const api = {
        headers: () => ({ Host: 'i.instagram.com' }),
        request: async (
            endpoint: string,
            optionsOrData?: PrivateRequestOptions | Record<string, unknown>,
            extra?: PrivateRequestOptions
        ) => {
            calls.push({ endpoint, options: normalizeRequestOptions(optionsOrData, extra) })
            return result
        }
    } as unknown as PrivateApiPort
    return { api, calls }
}

describe('GraphQlApi', () => {
    it('routes raw private queries through PrivateApi with signed headers disabled', async () => {
        const { context } = makeContext()
        const { api, calls } = fakePrivateApi({ status: 'ok', data: { value: 1 } })
        const graphql = new GraphQlApi(context, api)

        const result = await graphql.privateRequest({
            fb_api_req_friendly_name: 'UserInfoQuery',
            variables: '{"pk":1}'
        })

        assert.deepEqual(result, { status: 'ok', data: { value: 1 } })
        assert.equal(calls[0].endpoint, '/graphql')
        assert.equal(calls[0].options.url, 'https://i.instagram.com/api/graphql')
        assert.equal(calls[0].options.method, 'POST')
        assert.equal(calls[0].options.signed, false)
        assert.equal(
            (calls[0].options.headers as Record<string, string>)['X-FB-Friendly-Name'],
            'UserInfoQuery'
        )
        assert.deepEqual(calls[0].options.data, {
            fb_api_req_friendly_name: 'UserInfoQuery',
            variables: '{"pk":1}'
        })

        await graphql.privateRequest(
            { a: 1 },
            {
                domain: 'custom.instagram.com',
                purpose: 'fetch',
                extraHeaders: { 'X-Extra': 'yes' }
            }
        )
        assert.equal(calls[1].options.url, 'https://custom.instagram.com/api/graphql')
        assert.deepEqual(calls[1].options.data, { a: 1, purpose: 'fetch' })
        assert.equal((calls[1].options.headers as Record<string, string>)['X-Extra'], 'yes')
    })

    it('sends www queries with doc_id, tokens and extra headers without login', async () => {
        const { context, calls } = makeContext(
            [jsonResponse({ status: 'ok', data: { ok: true } })],
            {
                cookies: { lsd: 'lsd-cookie', fb_dtsg: 'dtsg-cookie', csrftoken: 'csrf-1' }
            }
        )
        const graphql = new GraphQlApi(context)

        const result = await graphql.wwwRequest('ProfileQuery', { id: '1' }, 'doc-9', {
            domain: 'www.example.com',
            extraHeaders: { 'X-Custom': 'yes' }
        })

        assert.equal(context.userId, undefined)
        assert.equal(calls[0].url, 'https://www.example.com/graphql_www')
        assert.equal(calls[0].init.method, 'POST')
        const headers = calls[0].init.headers as Record<string, string>
        assert.equal(headers['X-FB-Friendly-Name'], 'ProfileQuery')
        assert.equal(headers['X-Client-Doc-Id'], 'doc-9')
        assert.equal(headers['X-FB-LSD'], 'lsd-cookie')
        assert.equal(headers['X-CSRFToken'], 'csrf-1')
        assert.equal(headers['X-Custom'], 'yes')
        assert.equal(headers.Authorization, undefined)

        const form = new URLSearchParams(String(calls[0].init.body))
        assert.equal(form.get('fb_api_req_friendly_name'), 'ProfileQuery')
        assert.equal(form.get('variables'), '{"id":"1"}')
        assert.equal(form.get('purpose'), 'fetch')
        assert.equal(form.get('client_doc_id'), 'doc-9')
        assert.equal(form.get('lsd'), 'lsd-cookie')
        assert.equal(form.get('fb_dtsg'), 'dtsg-cookie')
        assert.deepEqual(result, { status: 'ok', data: { ok: true } })
        assert.deepEqual(context.lastJson, { status: 'ok', data: { ok: true } })
    })

    it('rejects www redirects leaving the allowlist', async () => {
        const { context, calls } = makeContext([
            new Response(null, {
                status: 307,
                headers: { location: 'https://169.254.169.254/latest/meta-data/' }
            })
        ])
        await assert.rejects(
            () => new GraphQlApi(context).wwwRequest('Foo'),
            /Private or reserved host|Host is not allowed/
        )
        assert.equal(calls.length, 1)
        assert.equal(calls[0].init.redirect, 'manual')
    })

    it('reuses fb_dtsg and lsd from a previous JSON response', async () => {
        const { context, calls } = makeContext([jsonResponse({ status: 'ok' })], {
            lastJson: {
                DTSGInitialData: { token: 'dtsg-json' },
                data: { LSD: { token: 'lsd-json' } }
            }
        })

        await new GraphQlApi(context).wwwRequest('Foo')

        const form = new URLSearchParams(String(calls[0].init.body))
        assert.equal(form.get('fb_dtsg'), 'dtsg-json')
        assert.equal(form.get('lsd'), 'lsd-json')
    })

    it('adds root field and doc id headers for private query requests', async () => {
        const { context } = makeContext()
        const { api, calls } = fakePrivateApi()
        const graphql = new GraphQlApi(context, api)

        await graphql.queryRequest(
            'FollowersList',
            'xdt_api__v1__friendships__followers',
            { pk: 1 },
            'doc-77',
            { priority: 'u=3, i', extraHeaders: { 'X-Extra': 'e' } }
        )

        const headers = calls[0].options.headers as Record<string, string>
        assert.equal(headers['X-FB-Friendly-Name'], 'FollowersList')
        assert.equal(headers['X-Root-Field-Name'], 'xdt_api__v1__friendships__followers')
        assert.equal(headers['X-Client-Doc-Id'], 'doc-77')
        assert.equal(headers.Priority, 'u=3, i')
        assert.equal(headers['X-Extra'], 'e')
        assert.equal(calls[0].options.data?.client_doc_id, 'doc-77')
        assert.equal(calls[0].options.data?.purpose, 'fetch')
        assert.equal(calls[0].options.data?.variables, '{"pk":1}')
    })

    it('maps www failures and GraphQL errors to InstagramError', async () => {
        const forbidden = makeContext([jsonResponse({ message: 'forbidden' }, 403)])
        await assert.rejects(
            () => new GraphQlApi(forbidden.context).wwwRequest('Foo'),
            (error: unknown) => error instanceof ClientForbiddenError && error.status === 403
        )
        assert.deepEqual(forbidden.context.lastJson, { message: 'forbidden' })

        const failed = makeContext([jsonResponse({ status: 'fail', message: 'bad' })])
        await assert.rejects(
            () => new GraphQlApi(failed.context).wwwRequest('Foo'),
            (error: unknown) => error instanceof InstagramError && error.message === 'bad'
        )

        const errored = makeContext([
            jsonResponse({ errors: [{ summary: 'oops', description: 'bad' }] })
        ])
        await assert.rejects(
            () => new GraphQlApi(errored.context).wwwRequest('Foo'),
            (error: unknown) => error instanceof InstagramError && error.message === 'oops: bad'
        )

        const { context } = makeContext()
        const { api } = fakePrivateApi({ errors: [{ message: 'boom' }] })
        await assert.rejects(() => new GraphQlApi(context, api).privateRequest({}), InstagramError)
    })
})
