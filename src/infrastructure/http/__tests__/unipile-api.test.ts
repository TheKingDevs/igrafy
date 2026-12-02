import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '../../../application/ports/logger.js'
import { IG_DEFAULT_DEVICE } from '../../config/constants.js'
import type { RequestContext } from '../private-api.js'
import { UnipileApi, UnipileError } from '../unipile-api.js'

const makeContext = (
    responses: ReadonlyArray<Response | Error> = []
): {
    context: RequestContext
    calls: Array<{ url: string; init: RequestInit }>
} => {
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
        cookies: {},
        token: '',
        logger: createNoopLogger(),
        fetchImpl,
        requestTimeout: 0,
        retries: 0,
        lastJson: {}
    }
    return { context, calls }
}

const jsonResponse = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
    })

describe('UnipileApi', () => {
    it('pins a chat message with the confirmed contract', async () => {
        const { context, calls } = makeContext([jsonResponse({ object: 'Message' })])
        const api = new UnipileApi(context, {
            apiKey: 'secret-key',
            accountId: 'acc_123',
            baseUrl: 'https://api.unipile.com/v2',
            headers: { 'X-Custom': 'yes', 'X-API-KEY': 'must-not-override' }
        })

        assert.equal(await api.pinMessage('chat-1', 'msg-1'), true)
        assert.equal(
            calls[0].url,
            'https://api.unipile.com/v2/acc_123/chats/chat-1/messages/msg-1/pin'
        )
        assert.equal(calls[0].init.method, 'POST')
        assert.equal(calls[0].init.body, JSON.stringify({ pin_status: true }))
        const headers = calls[0].init.headers as Record<string, string>
        assert.equal(headers['X-API-KEY'], 'secret-key')
        assert.equal(headers['X-Custom'], 'yes')
        assert.equal(headers['Content-Type'], 'application/json')
    })

    it('unpins by sending pin_status false', async () => {
        const { context, calls } = makeContext([jsonResponse({})])
        const api = new UnipileApi(context, {
            apiKey: 'secret-key',
            baseUrl: 'https://api.unipile.com/api/v2'
        })

        assert.equal(await api.unpinMessage('chat-2', 'msg-2'), true)
        assert.equal(calls[0].url, 'https://api.unipile.com/api/v2/chats/chat-2/messages/msg-2/pin')
        assert.equal(calls[0].init.body, JSON.stringify({ pin_status: false }))
    })

    it('updates a chat picture with a base64 PATCH body', async () => {
        const { context, calls } = makeContext([jsonResponse({ object: 'Chat' })])
        const api = new UnipileApi(context, {
            apiKey: 'secret-key',
            accountId: 'acc_123'
        })

        assert.equal(
            await api.setChatPicture('chat-1', {
                data: Buffer.from('image-bytes'),
                mimeType: 'image/jpeg',
                filename: 'foto.jpg'
            }),
            true
        )
        assert.equal(calls[0].url, 'https://api.unipile.com/v2/acc_123/chats/chat-1')
        assert.equal(calls[0].init.method, 'PATCH')
        assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
            picture: {
                content: Buffer.from('image-bytes').toString('base64'),
                content_type: 'image/jpeg',
                filename: 'foto.jpg'
            }
        })
    })

    it('rejects non-image chat pictures before fetching', async () => {
        const { context, calls } = makeContext()
        const api = new UnipileApi(context, { apiKey: 'secret-key' })

        await assert.rejects(
            () =>
                api.setChatPicture('chat-1', {
                    data: Buffer.from('text'),
                    mimeType: 'text/plain',
                    filename: 'nota.txt'
                }),
            /must be an image/
        )
        assert.equal(calls.length, 0)
    })

    it('updates other chat fields through PATCH', async () => {
        const { context, calls } = makeContext([jsonResponse({ object: 'Chat' })])
        const api = new UnipileApi(context, { apiKey: 'secret-key', accountId: 'acc_123' })

        await api.updateChat('chat-1', { name: 'Novo nome' })
        assert.equal(calls[0].url, 'https://api.unipile.com/v2/acc_123/chats/chat-1')
        assert.equal(calls[0].init.method, 'PATCH')
        assert.deepEqual(JSON.parse(String(calls[0].init.body)), { name: 'Novo nome' })
    })

    it('encodes identifiers and rejects empty values', async () => {
        const { context, calls } = makeContext([jsonResponse({})])
        const api = new UnipileApi(context, { apiKey: 'secret-key' })

        assert.equal(await api.pinMessage('chat/1', 'msg 1'), true)
        assert.equal(calls[0].url, 'https://api.unipile.com/v2/chats/chat%2F1/messages/msg%201/pin')
        await assert.rejects(() => api.pinMessage('', 'msg-1'), UnipileError)
        await assert.rejects(() => api.pinMessage('chat-1', '  '), UnipileError)
        assert.equal(calls.length, 1)
    })

    it('throws before fetching when the API key is missing', async () => {
        const { context, calls } = makeContext()
        const api = new UnipileApi(context, { apiKey: '   ' })

        assert.equal(api.configured, false)
        await assert.rejects(
            () => api.pinMessage('chat-1', 'msg-1'),
            (error: unknown) =>
                error instanceof UnipileError && error.message.includes('unipile.apiKey')
        )
        assert.equal(calls.length, 0)
    })

    it('surfaces Unipile HTTP errors with status and body', async () => {
        const { context } = makeContext([
            jsonResponse({ message: 'Message not found', object: 'Error' }, 404)
        ])
        const api = new UnipileApi(context, {
            apiKey: 'secret-key',
            accountId: 'acc_123'
        })

        await assert.rejects(
            () => api.pinMessage('chat-1', 'missing'),
            (error: unknown) =>
                error instanceof UnipileError &&
                error.status === 404 &&
                error.message === 'Message not found' &&
                error.data.object === 'Error'
        )
    })

    it('uses a fallback message for non-JSON failures', async () => {
        const { context } = makeContext([new Response('bad gateway', { status: 502 })])
        const api = new UnipileApi(context, { apiKey: 'secret-key' })

        await assert.rejects(
            () => api.pinMessage('chat-1', 'msg-1'),
            (error: unknown) =>
                error instanceof UnipileError &&
                error.status === 502 &&
                error.message === 'Unipile request failed with HTTP 502'
        )
    })

    it('rejects non-HTTPS base URLs', async () => {
        const { context, calls } = makeContext()
        const api = new UnipileApi(context, {
            apiKey: 'secret-key',
            baseUrl: 'http://api.unipile.com/v2'
        })

        await assert.rejects(() => api.pinMessage('chat-1', 'msg-1'), TypeError)
        assert.equal(calls.length, 0)
    })

    it('parses empty successful responses as an empty object', async () => {
        const { context } = makeContext([new Response(null, { status: 204 })])
        const api = new UnipileApi(context, { apiKey: 'secret-key' })

        assert.deepEqual(await api.request('chats/chat-1/messages/msg-1/pin'), {})
    })
})
