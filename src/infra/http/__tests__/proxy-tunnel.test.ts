import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createSecureServer as createHttp2Server } from 'node:http2'
import { createServer as createHttpsServer } from 'node:https'
import { connect as netConnect, createServer as createNetServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createServer as createTlsServer } from 'node:tls'
import { UnsupportedError } from '@domain/errors.js'
import { createHttp2FetchImpl, createNodeHttpTransport } from '../node-transport.js'
import { createPinnedFetch } from '../pinned-fetch.js'
import { openProxyTunnel, resolveProxyForUrl } from '../proxy-tunnel.js'

type TestCert = { cert: Buffer; key: Buffer }

const makeCert = (): TestCert | undefined => {
    try {
        const dir = mkdtempSync(join(tmpdir(), 'igrafy-proxy-test-'))
        const keyPath = join(dir, 'key.pem')
        const certPath = join(dir, 'cert.pem')
        execFileSync(
            'openssl',
            [
                'req',
                '-x509',
                '-newkey',
                'rsa:2048',
                '-keyout',
                keyPath,
                '-out',
                certPath,
                '-days',
                '1',
                '-nodes',
                '-subj',
                '/CN=localhost',
                '-addext',
                'subjectAltName=DNS:localhost,IP:127.0.0.1'
            ],
            { stdio: 'ignore' }
        )
        return { cert: readFileSync(certPath), key: readFileSync(keyPath) }
    } catch {
        return undefined
    }
}

const testCert = makeCert()

type FakeProxy = {
    url: string
    connects: Array<{ line: string; authorization?: string }>
    close: () => Promise<void>
}

const handleConnect = (
    socket: Socket,
    connects: FakeProxy['connects'],
    status: number,
    extraHead = ''
): void => {
    let buffer = Buffer.alloc(0)
    const onData = (chunk: Buffer): void => {
        buffer = Buffer.concat([buffer, chunk])
        const end = buffer.indexOf('\r\n\r\n')
        if (end === -1) return
        socket.off('data', onData)
        const head = buffer.subarray(0, end).toString('latin1')
        const rest = buffer.subarray(end + 4)
        const lines = head.split('\r\n')
        const authorization = lines
            .find((line) => line.toLowerCase().startsWith('proxy-authorization:'))
            ?.split(':')
            .slice(1)
            .join(':')
            .trim()
        connects.push({ line: lines[0] ?? '', authorization })
        if (status !== 200) {
            socket.end(`HTTP/1.1 ${status} Nope\r\nContent-Length: 0\r\n\r\n`)
            return
        }
        const target = (lines[0] ?? '').split(' ')[1] ?? ''
        const [host, port] = target.split(':') as [string, string]
        const upstream = netConnect({ host, port: Number(port) }, () => {
            socket.write(`HTTP/1.1 200 Connection Established\r\n\r\n${extraHead}`)
            if (rest.length) upstream.write(rest)
            socket.pipe(upstream)
            upstream.pipe(socket)
        })
        upstream.once('error', () => socket.destroy())
        socket.once('error', () => upstream.destroy())
        socket.once('close', () => upstream.destroy())
        upstream.once('close', () => socket.destroy())
    }
    socket.on('data', onData)
}

const startProxy = async (
    options: { status?: number; tls?: TestCert; extraHead?: string } = {}
): Promise<FakeProxy> => {
    const connects: FakeProxy['connects'] = []
    const sockets = new Set<Socket>()
    const track = (socket: Socket): Socket => {
        sockets.add(socket)
        socket.once('close', () => sockets.delete(socket))
        return socket
    }
    const server = options.tls
        ? createTlsServer({ cert: options.tls.cert, key: options.tls.key }, (socket) =>
              handleConnect(track(socket), connects, options.status ?? 200, options.extraHead)
          )
        : createNetServer((socket) =>
              handleConnect(track(socket), connects, options.status ?? 200, options.extraHead)
          )
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    return {
        url: `${options.tls ? 'https' : 'http'}://127.0.0.1:${port}`,
        connects,
        close: () =>
            new Promise<void>((resolve) => {
                for (const socket of sockets) socket.destroy()
                server.close(() => resolve())
                ;(server as { closeAllConnections?: () => void }).closeAllConnections?.()
            })
    }
}

type Listenable = {
    listen: (port: number, host: string, callback: () => void) => unknown
    address: () => { port: number } | string | null
}

const listen = async (server: Listenable): Promise<number> => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    return typeof address === 'object' && address ? address.port : 0
}

const closeServer = (server: { close: (cb?: () => void) => void }): void => {
    ;(server as { closeAllConnections?: () => void }).closeAllConnections?.()
    server.close()
}

const withEnv = async (values: Record<string, string | undefined>, run: () => Promise<void>) => {
    const previous = new Map<string, string | undefined>()
    for (const [key, value] of Object.entries(values)) {
        previous.set(key, process.env[key])
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
    }
    try {
        await run()
    } finally {
        for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
        }
    }
}

describe('resolveProxyForUrl', () => {
    const https = new URL('https://i.instagram.com/api/v1/feed/')
    const http = new URL('http://i.instagram.com/api/v1/feed/')

    it('requires the Node env opt-in and honours NO_PROXY', () => {
        assert.equal(resolveProxyForUrl(https, undefined, { HTTPS_PROXY: 'http://p:1' }), undefined)
        const env = {
            NODE_USE_ENV_PROXY: '1',
            HTTPS_PROXY: 'http://p:1',
            HTTP_PROXY: 'http://p:2',
            NO_PROXY: '.instagram.com'
        }
        assert.equal(resolveProxyForUrl(https, undefined, env), undefined)
        assert.equal(
            resolveProxyForUrl(new URL('https://example.com/'), undefined, env),
            'http://p:1'
        )
        assert.equal(
            resolveProxyForUrl(new URL('http://example.com/'), undefined, env),
            'http://p:2'
        )
    })

    it('falls back to HTTP_PROXY for HTTPS and explicit wins over NO_PROXY', () => {
        const env = { NODE_USE_ENV_PROXY: '1', HTTP_PROXY: 'http://p:2', NO_PROXY: '*' }
        assert.equal(resolveProxyForUrl(https, undefined, env), undefined)
        assert.equal(
            resolveProxyForUrl(https, undefined, {
                NODE_USE_ENV_PROXY: '1',
                HTTP_PROXY: 'http://p:2'
            }),
            'http://p:2'
        )
        assert.equal(resolveProxyForUrl(https, 'http://explicit:3', env), 'http://explicit:3')
        assert.equal(resolveProxyForUrl(http, '', env), undefined)
    })
})

describe('openProxyTunnel', () => {
    it('rejects socks and invalid proxies clearly', async () => {
        await assert.rejects(
            () => openProxyTunnel('socks5://127.0.0.1:1080', { host: 'example.com', port: 443 }),
            UnsupportedError
        )
        await assert.rejects(
            () => openProxyTunnel('not a url', { host: 'example.com', port: 443 }),
            UnsupportedError
        )
    })

    it('fails by status on 407 and 502 without hanging', async () => {
        for (const status of [407, 502]) {
            const proxy = await startProxy({ status })
            try {
                await assert.rejects(
                    () =>
                        openProxyTunnel(
                            proxy.url,
                            { host: 'example.com', port: 443 },
                            { timeoutMs: 2000 }
                        ),
                    new RegExp(`status ${status}`)
                )
            } finally {
                await proxy.close()
            }
        }
    })

    it('times out and aborts against a silent proxy', async () => {
        const silent = createNetServer((socket) => socket.on('data', () => undefined))
        const port = await listen(silent as never)
        try {
            await assert.rejects(
                () =>
                    openProxyTunnel(
                        `http://127.0.0.1:${port}`,
                        { host: 'example.com', port: 443 },
                        { timeoutMs: 100 }
                    ),
                /timed out/
            )
            const controller = new AbortController()
            const pending = openProxyTunnel(
                `http://127.0.0.1:${port}`,
                { host: 'example.com', port: 443 },
                { signal: controller.signal, timeoutMs: 5000 }
            )
            controller.abort(new Error('stop'))
            await assert.rejects(pending, /stop/)
        } finally {
            silent.close()
            ;(silent as { closeAllConnections?: () => void }).closeAllConnections?.()
        }
    })

    it('preserves bytes sent right after the CONNECT reply', async () => {
        const origin = createNetServer((socket) => socket.end('origin-bytes'))
        const originPort = await listen(origin as never)
        const proxy = await startProxy({ extraHead: 'head-bytes' })
        try {
            const socket = await openProxyTunnel(proxy.url, {
                host: '127.0.0.1',
                port: originPort
            })
            const received = await new Promise<string>((resolve) => {
                let text = ''
                socket.on('data', (chunk) => {
                    text += chunk.toString()
                })
                socket.once('end', () => resolve(text))
            })
            assert.equal(received, 'head-bytesorigin-bytes')
        } finally {
            await proxy.close()
            closeServer(origin)
        }
    })
})

describe('proxied transports', () => {
    it('tunnels native HTTP/2 with auth, ALPN h2 and session reuse', async (t) => {
        if (!testCert) return t.skip('openssl unavailable')
        let sessions = 0
        let alpn: string | undefined
        const origin = createHttp2Server(
            { cert: testCert.cert, key: testCert.key, allowHTTP1: false },
            (_req, res) => {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.end('{"ok":true}')
            }
        )
        origin.on('session', (session) => {
            sessions += 1
            alpn = (session.socket as { alpnProtocol?: string }).alpnProtocol
        })
        const originPort = await listen(origin as never)
        const proxy = await startProxy()
        const secondProxy = await startProxy()
        let resolverCalls = 0
        const fetchImpl = createHttp2FetchImpl({
            allowPrivateHosts: true,
            proxyUrl: proxy.url.replace('http://', 'http://user:pass@'),
            ca: testCert.cert,
            resolver: async () => {
                resolverCalls += 1
                return [{ address: '127.0.0.1', family: 4 }]
            }
        })
        try {
            const url = `https://localhost:${originPort}/feed/`
            assert.equal(await (await fetchImpl(url)).text(), '{"ok":true}')
            assert.equal(await (await fetchImpl(url)).text(), '{"ok":true}')
            assert.equal(resolverCalls, 0)
            assert.equal(proxy.connects.length, 1)
            assert.equal(proxy.connects[0]?.line, `CONNECT localhost:${originPort} HTTP/1.1`)
            assert.equal(
                proxy.connects[0]?.authorization,
                `Basic ${Buffer.from('user:pass').toString('base64')}`
            )
            assert.equal(alpn, 'h2')
            assert.equal(sessions, 1)

            fetchImpl.setProxy(secondProxy.url)
            assert.equal(await (await fetchImpl(url)).text(), '{"ok":true}')
            assert.equal(secondProxy.connects.length, 1)
            assert.equal(sessions, 2)
        } finally {
            fetchImpl.close()
            await proxy.close()
            await secondProxy.close()
            closeServer(origin)
        }
    })

    it('uses environment proxy parity for native HTTP/2', async (t) => {
        if (!testCert) return t.skip('openssl unavailable')
        const origin = createHttp2Server(
            { cert: testCert.cert, key: testCert.key, allowHTTP1: false },
            (_req, res) => res.end('ok')
        )
        const originPort = await listen(origin as never)
        const proxy = await startProxy()
        const fetchImpl = createHttp2FetchImpl({ allowPrivateHosts: true, ca: testCert.cert })
        try {
            await withEnv(
                {
                    NODE_USE_ENV_PROXY: '1',
                    HTTPS_PROXY: proxy.url,
                    https_proxy: undefined,
                    HTTP_PROXY: undefined,
                    http_proxy: undefined,
                    NO_PROXY: undefined,
                    no_proxy: undefined
                },
                async () => {
                    const response = await fetchImpl(`https://localhost:${originPort}/`)
                    assert.equal(await response.text(), 'ok')
                }
            )
            assert.equal(proxy.connects.length, 1)
        } finally {
            fetchImpl.close()
            await proxy.close()
            closeServer(origin)
        }
    })

    it('tunnels pinned fetch through an https proxy', async (t) => {
        if (!testCert) return t.skip('openssl unavailable')
        const origin = createHttpsServer(
            { cert: testCert.cert, key: testCert.key, ALPNProtocols: ['http/1.1'] },
            (_req, res) => res.end('pinned-ok')
        )
        const originPort = await listen(origin as never)
        const proxy = await startProxy({ tls: testCert })
        let resolverCalls = 0
        const fetchImpl = createPinnedFetch({
            allowPrivateHosts: true,
            proxyUrl: proxy.url,
            ca: testCert.cert,
            resolver: async () => {
                resolverCalls += 1
                return [{ address: '127.0.0.1', family: 4 }]
            }
        })
        try {
            const response = await fetchImpl(`https://localhost:${originPort}/`)
            assert.equal(await response.text(), 'pinned-ok')
            assert.equal(resolverCalls, 0)
            assert.equal(proxy.connects[0]?.line, `CONNECT localhost:${originPort} HTTP/1.1`)
        } finally {
            fetchImpl.close()
            await proxy.close()
            closeServer(origin)
        }
    })

    it('bypasses the environment proxy for NO_PROXY hosts', async () => {
        const origin = createHttpServer((_req, res) => res.end('direct-ok'))
        const originPort = await listen(origin as never)
        let resolverCalls = 0
        const fetchImpl = createPinnedFetch({
            allowPrivateHosts: true,
            resolver: async () => {
                resolverCalls += 1
                return [{ address: '127.0.0.1', family: 4 }]
            }
        })
        try {
            await withEnv(
                {
                    NODE_USE_ENV_PROXY: '1',
                    HTTP_PROXY: 'http://127.0.0.1:9',
                    http_proxy: undefined,
                    NO_PROXY: 'localhost',
                    no_proxy: undefined
                },
                async () => {
                    const response = await fetchImpl(`http://localhost:${originPort}/`)
                    assert.equal(await response.text(), 'direct-ok')
                }
            )
            assert.equal(resolverCalls, 1)
        } finally {
            fetchImpl.close()
            closeServer(origin)
        }
    })

    it('releases pinned proxy tunnels after the body and on close', async () => {
        const origin = createHttpServer((_req, res) => res.end('tunnel-ok'))
        let connections = 0
        let closedConnections = 0
        origin.on('connection', (socket) => {
            connections += 1
            socket.once('close', () => {
                closedConnections += 1
            })
        })
        const originPort = await listen(origin as never)
        const proxy = await startProxy()
        const fetchImpl = createPinnedFetch({ allowPrivateHosts: true, proxyUrl: proxy.url })
        const waitClosed = async (count: number): Promise<void> => {
            const deadline = Date.now() + 3000
            while (closedConnections < count) {
                if (Date.now() > deadline) throw new Error('tunnel socket was not released')
                await new Promise((resolve) => setTimeout(resolve, 10))
            }
        }
        try {
            // Consumed body: the tunnel is not pooled, so it must be
            // released even without close() — a keep-alive origin would
            // otherwise hold the process open after the response.
            const consumed = await fetchImpl(`http://127.0.0.1:${originPort}/`)
            assert.equal(await consumed.text(), 'tunnel-ok')
            await waitClosed(1)

            // Unread body: only close() can release the tunnel socket.
            const unread = await fetchImpl(`http://127.0.0.1:${originPort}/`)
            assert.equal(unread.status, 200)
            assert.equal(connections, 2)
            fetchImpl.close()
            fetchImpl.close()
            await waitClosed(2)
        } finally {
            fetchImpl.close()
            await proxy.close()
            closeServer(origin)
        }
    })

    it('tunnels the node transport request through the proxy', async (t) => {
        if (!testCert) return t.skip('openssl unavailable')
        const origin = createHttpsServer(
            { cert: testCert.cert, key: testCert.key, ALPNProtocols: ['http/1.1'] },
            (_req, res) => res.end('node-ok')
        )
        const originPort = await listen(origin as never)
        const proxy = await startProxy()
        let resolverCalls = 0
        const transport = createNodeHttpTransport({
            allowPrivateHosts: true,
            proxyUrl: proxy.url,
            verify: false,
            resolver: async () => {
                resolverCalls += 1
                return [{ address: '127.0.0.1', family: 4 }]
            }
        })
        try {
            const response = await transport.request('GET', `https://localhost:${originPort}/feed/`)
            assert.equal(await response.text(), 'node-ok')
            assert.equal(resolverCalls, 0)
            assert.equal(proxy.connects.length, 1)
        } finally {
            await proxy.close()
            closeServer(origin)
        }
    })
})
