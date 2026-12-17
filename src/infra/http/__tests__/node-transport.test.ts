import assert from 'node:assert/strict'
import { createServer as createHttp1Server } from 'node:http'
import { createServer as createHttp2Server } from 'node:http2'
import { after, describe, it } from 'node:test'
import { UnsupportedError } from '@domain/errors.js'
import {
    closeHttp2Sessions,
    createHttp2FetchImpl,
    http2TlsOptions
} from '@infra/http/node-transport.js'

after(() => {
    closeHttp2Sessions()
})

describe('createHttp2FetchImpl', () => {
    it('serves GET and POST over a local HTTP/2 cleartext server', async (t) => {
        const server = createHttp2Server()
        server.on('stream', (stream, headers) => {
            const chunks: Buffer[] = []
            stream.on('data', (chunk: Buffer) => chunks.push(chunk))
            stream.on('end', () => {
                const body = Buffer.concat(chunks).toString('utf8')
                stream.respond({
                    ':status': 200,
                    'content-type': 'application/json',
                    'x-echo-method': String(headers[':method'] ?? ''),
                    'x-echo-header': String(headers['x-test-header'] ?? ''),
                    'x-echo-content-length': String(headers['content-length'] ?? '')
                })
                stream.end(JSON.stringify({ ok: true, body }))
            })
        })
        await new Promise<void>((resolve) => server.listen(0, resolve))
        const port = (server.address() as { port: number }).port
        t.after(() => {
            server.close()
            closeHttp2Sessions()
        })
        const http2Fetch = createHttp2FetchImpl({ allowPrivateHosts: true })

        const get = await http2Fetch(`http://127.0.0.1:${port}/ping`, {
            headers: { 'x-test-header': 'hello' }
        })
        assert.equal(get.status, 200)
        assert.equal(get.headers.get('x-echo-method'), 'GET')
        assert.equal(get.headers.get('x-echo-header'), 'hello')
        assert.equal(get.headers.get('x-echo-content-length'), '')
        assert.deepEqual(await get.json(), { ok: true, body: '' })

        // A buffered form body carries its exact content-length, like the
        // HTTP/1.1 transports: strict form edges answer 404 to the same
        // POST framed without it. A caller length that disagrees with
        // the buffered body is overwritten, never trusted.
        const post = await http2Fetch(`http://127.0.0.1:${port}/echo`, {
            method: 'POST',
            headers: { 'content-type': 'text/plain', 'content-length': '999' },
            body: 'payload'
        })
        assert.equal(post.status, 200)
        assert.equal(post.headers.get('x-echo-content-length'), '7')
        assert.deepEqual(await post.json(), { ok: true, body: 'payload' })
    })

    it('rejects plain HTTP/1.1 servers instead of downgrading', async (t) => {
        const server = createHttp1Server((_request, response) => {
            response.writeHead(200, { 'content-type': 'application/json' })
            response.end('{}')
        })
        await new Promise<void>((resolve) => server.listen(0, resolve))
        const port = (server.address() as { port: number }).port
        t.after(() => {
            server.close()
            closeHttp2Sessions()
        })

        await assert.rejects(() =>
            createHttp2FetchImpl({ allowPrivateHosts: true })(`http://127.0.0.1:${port}/`)
        )
    })

    it('rejects private destinations by default', async () => {
        await assert.rejects(
            () => createHttp2FetchImpl()('http://127.0.0.1:9/'),
            /Private or reserved host/
        )
        await assert.rejects(
            () =>
                createHttp2FetchImpl({
                    // '' disables environment-proxy parity: with a proxy the
                    // origin resolver is never called, by design.
                    proxyUrl: '',
                    resolver: async () => [{ address: '169.254.169.254', family: 4 }]
                })('https://cdn.example.test/'),
            /resolves to 169\.254\.169\.254/
        )
    })

    it('rejects non-HTTP protocols', async () => {
        await assert.rejects(
            () => createHttp2FetchImpl()('ftp://example.com/file'),
            UnsupportedError
        )
    })

    it('uses TLS 1.3 minimum with ALPN h2', () => {
        assert.deepEqual(http2TlsOptions(), {
            minVersion: 'TLSv1.3',
            ALPNProtocols: ['h2'],
            rejectUnauthorized: true
        })
        assert.equal(http2TlsOptions({ rejectUnauthorized: false }).rejectUnauthorized, false)
    })
})
