import { open } from 'node:fs/promises'
import {
    Agent as HttpAgent,
    request as httpRequest,
    type ClientRequest,
    type ClientRequestArgs,
    type IncomingMessage
} from 'node:http'
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https'
import {
    connect as connectHttp2,
    type ClientHttp2Session,
    type IncomingHttpHeaders
} from 'node:http2'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { connect as connectTls, type ConnectionOptions } from 'node:tls'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'
import { UnsupportedError } from '@domain/errors.js'
import type { DnsResolver } from '@shared/dns.js'
import {
    assertSafeHttpUrl,
    isIpLiteral,
    isPrivateHost,
    isPrivateIpAddress,
    normalizeHost,
    UrlGuardError
} from '@shared/url-guard.js'
import {
    createPinnedFetch,
    fetchWithValidatedRedirects,
    pinnedLookup,
    resolveValidatedAddresses,
    stripCrossOriginCredentials,
    type PinnedFetch
} from './pinned-fetch.js'
import { openProxyTunnel, resolveProxyForUrl } from './proxy-tunnel.js'

/** Minimal response shape returned by a low-level HTTP transport. */
export interface CurlResponse {
    readonly status: number
    readonly url: string
    readonly text: () => Promise<string>
    readonly content: Uint8Array
}

/** Injected low-level transport contract. */
export interface NativeHttpTransport {
    request(method: string, url: string, options?: Record<string, unknown>): Promise<CurlResponse>
    /**
     * Release pooled/live sockets (proxy tunnels included) so the process
     * can exit. Idempotent; later requests reconnect lazily.
     */
    close?(): void | Promise<void>
}

/** Recognized curl option names, exposed as a constant object instead of an enum. */
export const CurlOption = {
    HttpContentDecoding: 'HTTP_CONTENT_DECODING',
    HttpVersion: 'HTTP_VERSION',
    CaInfo: 'CAINFO',
    CaPath: 'CAPATH',
    SslVersion: 'SSLVERSION',
    SslEcCurves: 'SSL_EC_CURVES',
    Proxy: 'PROXY',
    Timeout: 'TIMEOUT'
} as const
export type CurlOption = (typeof CurlOption)[keyof typeof CurlOption]

export interface NodeHttpTransportOptions {
    readonly headers?: Readonly<Record<string, string>>
    readonly timeoutMs?: number
    readonly verify?: boolean | string
    readonly alpnProtocols?: readonly string[]
    readonly followRedirects?: number
    readonly decompression?: boolean
    /**
     * Explicit `http://`/`https://` proxy; wins over the environment and
     * `NO_PROXY`. Empty string disables proxying. When omitted,
     * `NODE_USE_ENV_PROXY=1` enables environment parity. A proxy resolves
     * the destination itself, outside the DNS-pinning guarantee.
     */
    readonly proxyUrl?: string
    readonly maxResponseBytes?: number
    readonly fetchImpl?: typeof fetch
    /**
     * Allow private/reserved destinations (local development). Without it,
     * DNS answers are validated and the connection is pinned to them.
     * A configured proxy resolves the target itself and is outside the
     * pinning guarantee.
     */
    readonly allowPrivateHosts?: boolean
    /** DNS resolver for destination validation, mainly for tests. */
    readonly resolver?: DnsResolver
}

export interface NormalizedCurlOptions {
    readonly known: Readonly<Record<string, string | number | boolean>>
    readonly unsupported: readonly string[]
    readonly transport: NodeHttpTransportOptions
}

export interface NodeCurlResponse extends CurlResponse {
    readonly ok: boolean
    readonly headers: Readonly<Record<string, string>>
    json<T = Record<string, unknown>>(): Promise<T>
}

const CURL_KEY_MAP: Readonly<Record<string, keyof NodeHttpTransportOptions>> = {
    HTTP_CONTENT_DECODING: 'decompression',
    HTTP_VERSION: 'httpVersion' as keyof NodeHttpTransportOptions,
    CAINFO: 'verify',
    CAPATH: 'verify',
    SSLVERSION: 'alpnProtocols' as keyof NodeHttpTransportOptions,
    SSL_EC_CURVES: 'alpnProtocols' as keyof NodeHttpTransportOptions,
    PROXY: 'proxyUrl',
    TIMEOUT: 'timeoutMs'
}

/** Normalize curl-style options; unknown keys are reported instead of ignored. */
export const normalizeCurlOptions = (
    options: Readonly<Record<string, unknown>>
): NormalizedCurlOptions => {
    const known: Record<string, string | number | boolean> = {}
    const unsupported: string[] = []
    const transport: Record<string, unknown> = {}

    for (const [rawKey, value] of Object.entries(options)) {
        const key = rawKey.toUpperCase()
        const target = CURL_KEY_MAP[key]
        if (!target) {
            unsupported.push(rawKey)
            continue
        }
        known[rawKey] =
            typeof value === 'string' || typeof value === 'number' ? value : Boolean(value)
        if (key === 'HTTP_CONTENT_DECODING') transport.decompression = Boolean(value)
        else if (key === 'HTTP_VERSION') transport.alpnProtocols = ['http/1.1']
        else if (key === 'CAINFO' || key === 'CAPATH') transport.verify = String(value)
        else if (key === 'SSLVERSION') transport.alpnProtocols = ['h2', 'http/1.1']
        else if (key === 'SSL_EC_CURVES') continue
        else if (key === 'PROXY') transport.proxyUrl = String(value)
        else if (key === 'TIMEOUT') transport.timeoutMs = Number(value) * 1000
    }

    return { known, unsupported, transport: transport as NodeHttpTransportOptions }
}

/** Resolve TLS options from the verify option. */
export const nodeTlsOptions = async (
    verify: boolean | string,
    options: NodeHttpTransportOptions = {}
): Promise<ConnectionOptions> => {
    if (verify === true) {
        return {
            rejectUnauthorized: true,
            ...(options.alpnProtocols?.length ? { ALPNProtocols: [...options.alpnProtocols] } : {})
        }
    }
    if (verify === false) {
        return {
            // Explicit opt-in kept for callers that must reach endpoints using private CAs.
            rejectUnauthorized: false,
            ...(options.alpnProtocols?.length ? { ALPNProtocols: [...options.alpnProtocols] } : {})
        }
    }
    const handle = await open(verify, 'r')
    try {
        const info = await handle.stat()
        if (info.isDirectory())
            throw new UnsupportedError('CA directory paths require a native adapter')
        return {
            rejectUnauthorized: true,
            ca: await handle.readFile(),
            ...(options.alpnProtocols?.length ? { ALPNProtocols: [...options.alpnProtocols] } : {})
        }
    } finally {
        await handle.close()
    }
}

/** Decode response bodies compressed by the server when the caller asks for it. */
export const decompressResponseBody = (body: Buffer, encoding: string | null): Buffer => {
    const value = encoding?.toLowerCase().trim() ?? ''
    if (!value || value === 'identity') return body
    if (value === 'gzip' || value === 'x-gzip') return gunzipSync(body)
    if (value === 'deflate') return inflateSync(body)
    if (value === 'br') return brotliDecompressSync(body)
    throw new UnsupportedError(`Unsupported content encoding: ${value}`)
}

/** Fail loudly for uTLS impersonation profiles that Node cannot reproduce. */
export const impersonationUnsupported = (profile: string): never => {
    throw new UnsupportedError(`TLS impersonation (${profile}) requires a native uTLS adapter`)
}

const toCurlResponse = (
    status: number,
    url: string,
    content: Uint8Array,
    headers: Readonly<Record<string, string>>
): NodeCurlResponse => ({
    status,
    url,
    content,
    headers,
    ok: status >= 200 && status < 300,
    text: async () => Buffer.from(content).toString('utf8'),
    json: async <T>() => JSON.parse(Buffer.from(content).toString('utf8')) as T
})

const collect = async (
    response: IncomingMessage,
    maxBytes: number,
    decompression: boolean
): Promise<Buffer> => {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of response) {
        const part = Buffer.from(chunk as Uint8Array)
        total += part.length
        if (total > maxBytes) throw new Error(`HTTP response exceeded ${maxBytes} bytes`)
        chunks.push(part)
    }
    const body = Buffer.concat(chunks, total)
    return decompression
        ? decompressResponseBody(body, response.headers['content-encoding'] ?? null)
        : body
}

const headersToRecord = (headers: IncomingMessage['headers']): Record<string, string> => {
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(headers)) {
        if (value === undefined) continue
        result[key] = Array.isArray(value) ? value.join(', ') : String(value)
    }
    return result
}

interface NodeRequestConfig {
    readonly url: URL
    readonly method: string
    readonly headers: Record<string, string>
    readonly body?: Buffer
    readonly timeoutMs: number
    readonly tls: ConnectionOptions
    readonly proxyUrl?: string
    readonly decompression: boolean
    readonly maxResponseBytes: number
    readonly allowPrivateHosts?: boolean
    readonly resolver?: DnsResolver
    /** Live requests of the owning transport, so its `close()` can abort them. */
    readonly activeRequests?: Set<ClientRequest>
}

const performRequest = async (config: NodeRequestConfig): Promise<NodeCurlResponse> => {
    const { url, method, headers, body, timeoutMs, tls, decompression, maxResponseBytes } = config
    const isHttps = url.protocol === 'https:'
    const doRequest = isHttps ? httpsRequest : httpRequest
    let createConnection:
        | ((
              options: ClientRequestArgs,
              oncreate: (error: Error | null, socket: Duplex) => void
          ) => Duplex)
        | undefined
    const targetHost = normalizeHost(url.hostname)
    const targetPort = url.port ? Number(url.port) : isHttps ? 443 : 80
    const path = `${url.pathname}${url.search}`
    const requestHeaders = { ...headers }
    // Buffered bodies carry their exact length on every embedded
    // transport; without one, Node would frame the request as chunked,
    // which strict form endpoints do not always accept. A stale caller
    // length without a body is dropped for the same reason.
    for (const key of Object.keys(requestHeaders)) {
        if (key.toLowerCase() === 'content-length') delete requestHeaders[key]
    }
    if (body !== undefined) requestHeaders['content-length'] = String(body.byteLength)
    const proxyUrl = resolveProxyForUrl(url, config.proxyUrl)
    // Without a proxy, validate DNS and pin the connection to the answers.
    // With one, the proxy resolves the destination and the origin resolver
    // is never called; only an obviously private literal/name is refused.
    const addresses = proxyUrl
        ? undefined
        : await resolveValidatedAddresses(url.hostname, {
              allowPrivateHosts: config.allowPrivateHosts,
              resolver: config.resolver,
              signal: timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined
          })

    let tunnelSocket: Socket | undefined
    if (proxyUrl) {
        const host = normalizeHost(url.hostname)
        if (
            !config.allowPrivateHosts &&
            (isPrivateHost(host) || (isIpLiteral(host) && isPrivateIpAddress(host)))
        ) {
            throw new UrlGuardError(`Private or reserved host is not allowed: ${url.hostname}`)
        }
        requestHeaders.Host = url.host
        const tunnel = await openProxyTunnel(
            proxyUrl,
            { host, port: targetPort },
            {
                timeoutMs,
                rejectUnauthorized: tls.rejectUnauthorized,
                ca: tls.ca as string | Buffer | Array<string | Buffer> | undefined
            }
        )
        tunnelSocket = tunnel
        if (isHttps) {
            createConnection = (_options, oncreate) => {
                const socket = connectTls({
                    ...tls,
                    socket: tunnel,
                    servername: isIpLiteral(host) ? undefined : host
                })
                socket.once('secureConnect', () => oncreate(null, socket))
                socket.once('error', (error) => oncreate(error, socket))
                socket.once('close', () => tunnel.destroy())
                return socket
            }
        } else {
            createConnection = () => tunnel
        }
    }

    // A proxy tunnel needs a dedicated agent whose own `createConnection`
    // returns the tunnel socket: `agent: false` with a request-level
    // `createConnection` is ignored by Node, which then connects
    // directly to the origin and leaves the tunnel idle (holding the
    // event loop open). Without a proxy, `agent: false` keeps every
    // request off shared pools.
    let agent: false | HttpAgent | HttpsAgent = false
    if (createConnection) {
        const tunnelAgent = isHttps
            ? new HttpsAgent({ keepAlive: false })
            : new HttpAgent({ keepAlive: false })
        tunnelAgent.createConnection = createConnection as typeof tunnelAgent.createConnection
        agent = tunnelAgent
    }

    return new Promise<NodeCurlResponse>((resolve, reject) => {
        const options = {
            host: targetHost,
            port: targetPort,
            method,
            path,
            headers: requestHeaders,
            timeout: timeoutMs,
            agent,
            ...(addresses
                ? { lookup: pinnedLookup(addresses) as ClientRequestArgs['lookup'] }
                : {}),
            ...(isHttps
                ? {
                      ...tls,
                      ...(isIpLiteral(url.hostname)
                          ? {}
                          : { servername: normalizeHost(url.hostname) })
                  }
                : {})
        }
        const request: ClientRequest = doRequest(options, (response) => {
            void (async () => {
                try {
                    const content = await collect(response, maxResponseBytes, decompression)
                    resolve(
                        toCurlResponse(
                            response.statusCode ?? 0,
                            url.toString(),
                            content,
                            headersToRecord(response.headers)
                        )
                    )
                } catch (error) {
                    reject(error)
                } finally {
                    // The body is fully buffered here and tunnels are
                    // never pooled: release the socket instead of
                    // letting a keep-alive origin hold the process open.
                    tunnelSocket?.destroy()
                }
            })()
        })
        config.activeRequests?.add(request)
        request.once('close', () => config.activeRequests?.delete(request))
        request.once('timeout', () => request.destroy(new Error(`HTTP request timed out: ${url}`)))
        request.once('error', (error) => {
            tunnelSocket?.destroy()
            reject(error)
        })
        if (body) request.write(body)
        request.end()
    })
}

/** Node-builtin HTTP transport with redirects, compression, TLS and proxy support. */
export const createNodeHttpTransport = (
    options: NodeHttpTransportOptions = {}
): NativeHttpTransport => {
    const tlsPromise = nodeTlsOptions(options.verify ?? true, options)
    const followRedirects = options.followRedirects ?? 3
    const decompression = options.decompression !== false
    const maxResponseBytes = options.maxResponseBytes ?? 64 * 1024 * 1024
    const activeRequests = new Set<ClientRequest>()

    return {
        close(): void {
            // No pool to drain (`agent: false` per request): aborting the
            // live requests releases their sockets, proxy tunnels included.
            for (const request of activeRequests) request.destroy()
            activeRequests.clear()
        },
        async request(method, url, rawOptions = {}) {
            const tls = await tlsPromise
            const requestHeaders: Record<string, string> = {
                ...options.headers,
                ...((rawOptions.headers as Record<string, string> | undefined) ?? {})
            }
            const rawBody = rawOptions.body
            let currentMethod = method
            let body =
                rawBody === undefined
                    ? undefined
                    : Buffer.isBuffer(rawBody)
                      ? rawBody
                      : Buffer.from(rawBody as Uint8Array | string)
            let current = new URL(url)
            let redirects = 0
            for (;;) {
                assertSafeHttpUrl(current.toString(), {
                    allowPrivateHosts: options.allowPrivateHosts
                })
                const response = await performRequest({
                    url: current,
                    method: currentMethod,
                    headers: requestHeaders,
                    body,
                    timeoutMs: Number(rawOptions.timeoutMs ?? options.timeoutMs ?? 15000),
                    tls,
                    proxyUrl: (rawOptions.proxyUrl as string | undefined) ?? options.proxyUrl,
                    decompression,
                    maxResponseBytes,
                    allowPrivateHosts: options.allowPrivateHosts,
                    resolver: options.resolver,
                    activeRequests
                })
                const location = response.headers.location
                if (
                    location &&
                    [301, 302, 303, 307, 308].includes(response.status) &&
                    redirects < followRedirects
                ) {
                    const next = new URL(location, current)
                    assertSafeHttpUrl(next.toString(), {
                        allowPrivateHosts: options.allowPrivateHosts
                    })
                    if (
                        current.protocol === 'https:' &&
                        next.protocol === 'http:' &&
                        !options.allowPrivateHosts
                    ) {
                        throw new UrlGuardError(
                            `HTTPS downgrade redirect is not allowed: ${next.hostname}`
                        )
                    }
                    const stripped = stripCrossOriginCredentials(requestHeaders, current, next)
                    for (const key of Object.keys(requestHeaders)) {
                        if (!(key in stripped)) delete requestHeaders[key]
                    }
                    Object.assign(requestHeaders, stripped)
                    if (next.host !== current.host) {
                        for (const key of Object.keys(requestHeaders)) {
                            if (key.toLowerCase() === 'host') requestHeaders[key] = next.host
                        }
                    }
                    if (
                        response.status === 303 ||
                        ((response.status === 301 || response.status === 302) &&
                            currentMethod === 'POST')
                    ) {
                        if (currentMethod !== 'HEAD') currentMethod = 'GET'
                        body = undefined
                        for (const key of Object.keys(requestHeaders)) {
                            if (/^content-(length|type)$/i.test(key)) delete requestHeaders[key]
                        }
                    }
                    current = next
                    redirects += 1
                    continue
                }
                return response
            }
        }
    }
}

/** Fetch-based transport for environments that provide a compliant global fetch. */
export const createFetchHttpTransport = (
    options: NodeHttpTransportOptions = {}
): NativeHttpTransport => {
    if (options.fetchImpl && options.proxyUrl) {
        throw new UnsupportedError(
            'proxyUrl cannot be combined with an injected fetchImpl; the injected fetch owns proxying'
        )
    }
    const ownedTransport = options.fetchImpl
        ? undefined
        : createPinnedFetch({
              allowPrivateHosts: options.allowPrivateHosts,
              resolver: options.resolver,
              proxyUrl: options.proxyUrl,
              rejectUnauthorized: options.verify === false ? false : undefined
          })
    const transport = options.fetchImpl ?? (ownedTransport as PinnedFetch)
    return {
        close(): void {
            // An injected fetch belongs to the caller and is left alone;
            // only the pinned transport created here is released.
            ownedTransport?.close()
        },
        async request(method, url, rawOptions = {}) {
            assertSafeHttpUrl(url, { allowPrivateHosts: options.allowPrivateHosts })
            const timeoutMs = Number(rawOptions.timeoutMs ?? options.timeoutMs ?? 15000)
            const signal =
                (rawOptions.signal as AbortSignal | undefined) ??
                (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined)
            const response = await fetchWithValidatedRedirects(
                transport,
                url,
                {
                    method,
                    headers: {
                        ...options.headers,
                        ...((rawOptions.headers as Record<string, string> | undefined) ?? {})
                    },
                    ...(rawOptions.body !== undefined ? { body: rawOptions.body as BodyInit } : {}),
                    ...(signal ? { signal } : {}),
                    redirect: 'manual'
                },
                {
                    maxRedirects: options.followRedirects ?? 20,
                    validateUrl: (next, previous) => {
                        assertSafeHttpUrl(next.toString(), {
                            allowPrivateHosts: options.allowPrivateHosts
                        })
                        if (
                            previous.protocol === 'https:' &&
                            next.protocol === 'http:' &&
                            !options.allowPrivateHosts
                        ) {
                            throw new UrlGuardError(
                                `HTTPS downgrade redirect is not allowed: ${next.hostname}`
                            )
                        }
                    }
                }
            )
            const content = new Uint8Array(await response.arrayBuffer())
            const headers: Record<string, string> = {}
            response.headers.forEach((value, key) => {
                headers[key] = value
            })
            return toCurlResponse(response.status, response.url || url, content, headers)
        }
    }
}

/** Options for the Node `http2` fetch adapter. */
export interface Http2FetchOptions {
    /** Per-request timeout in milliseconds. Defaults to 15000. */
    readonly timeoutMs?: number
    /** Verify the server certificate. Defaults to true. */
    readonly rejectUnauthorized?: boolean
    /** Allow private/reserved destinations (local development). */
    readonly allowPrivateHosts?: boolean
    /** DNS resolver for destination validation, mainly for tests. */
    readonly resolver?: DnsResolver
    /**
     * Explicit `http://`/`https://` proxy, reached with CONNECT before
     * the TLS/HTTP2 session to the origin. Wins over the environment and
     * `NO_PROXY`; empty string disables proxying. When omitted,
     * `NODE_USE_ENV_PROXY=1` enables environment parity. A proxy resolves
     * the destination itself, outside the DNS-pinning guarantee.
     */
    readonly proxyUrl?: string
    /** Extra CA bundle for the origin (and an https proxy), mainly tests. */
    readonly ca?: string | Buffer | Array<string | Buffer>
}

/**
 * TLS floor for the HTTP/2 adapter: TLS 1.3 minimum with ALPN `h2`.
 * The adapter refuses to speak HTTP/1.1 over TLS — a server that does not
 * negotiate `h2` fails loudly instead of silently downgrading.
 */
export const http2TlsOptions = (
    options: Http2FetchOptions = {}
): {
    readonly minVersion: 'TLSv1.3'
    readonly ALPNProtocols: readonly ['h2']
    readonly rejectUnauthorized: boolean
    readonly ca?: string | Buffer | Array<string | Buffer>
} => ({
    minVersion: 'TLSv1.3',
    ALPNProtocols: ['h2'],
    rejectUnauthorized: options.rejectUnauthorized !== false,
    ...(options.ca !== undefined ? { ca: options.ca } : {})
})

/** Every live HTTP/2 session, so tests and shutdown can close them all. */
const http2Sessions = new Set<ClientHttp2Session>()

/**
 * Destroy a session and the socket under it. The socket matters when the
 * session runs over a proxy tunnel: destroying only the session can leave
 * the tunnel socket holding the event loop open.
 */
const destroyHttp2Session = (session: ClientHttp2Session): void => {
    try {
        session.destroy()
    } catch {
        // Already closed; nothing to do.
    }
    try {
        session.socket?.destroy()
    } catch {
        // Already closed; nothing to do.
    }
}

/** Close every cached HTTP/2 session (tests and graceful shutdown). */
export const closeHttp2Sessions = (): void => {
    for (const session of http2Sessions) destroyHttp2Session(session)
    http2Sessions.clear()
}

/** Connection-specific headers HTTP/2 forbids on the wire. */
const HTTP2_FORBIDDEN_HEADERS = new Set([
    'connection',
    'keep-alive',
    'proxy-connection',
    'transfer-encoding',
    'upgrade',
    'host',
    'te'
])

/** Read the negotiated ALPN protocol from a socket, when it is a TLS socket. */
const alpnProtocolOf = (socket: unknown): string | undefined => {
    if (typeof socket !== 'object' || socket === null || !('alpnProtocol' in socket)) {
        return undefined
    }
    const value = (socket as { alpnProtocol?: unknown }).alpnProtocol
    return typeof value === 'string' ? value : undefined
}

/**
 * Session cache is per adapter instance: a session is only reused under
 * the same validation policy (resolver, private-host opt-out) that
 * created it, and it stays connected to the address validated then.
 */
const http2SessionFor = async (
    cache: Map<string, ClientHttp2Session>,
    url: URL,
    options: Http2FetchOptions,
    signal?: AbortSignal
): Promise<ClientHttp2Session> => {
    const origin = url.origin
    const isHttps = url.protocol === 'https:'
    const proxyUrl = resolveProxyForUrl(url, options.proxyUrl)
    // The effective proxy is part of the session identity: a session
    // tunnelled through one proxy must never serve traffic configured
    // for another (or for a direct connection).
    const cacheKey = `${origin}|${proxyUrl ?? ''}`
    const cached = cache.get(cacheKey)
    if (cached && !cached.destroyed && !cached.closed) return cached

    let session: ClientHttp2Session
    if (proxyUrl) {
        const host = normalizeHost(url.hostname)
        if (
            !options.allowPrivateHosts &&
            (isPrivateHost(host) || (isIpLiteral(host) && isPrivateIpAddress(host)))
        ) {
            throw new UrlGuardError(`Private or reserved host is not allowed: ${url.hostname}`)
        }
        const tunnel = await openProxyTunnel(
            proxyUrl,
            { host, port: url.port ? Number(url.port) : isHttps ? 443 : 80 },
            {
                signal,
                rejectUnauthorized: options.rejectUnauthorized,
                ca: options.ca
            }
        )
        if (isHttps) {
            const tlsSocket = await new Promise<Socket>((resolve, reject) => {
                const socket = connectTls({
                    ...http2TlsOptions(options),
                    ALPNProtocols: ['h2'],
                    socket: tunnel,
                    servername: isIpLiteral(host) ? undefined : host
                })
                const onAbort = (): void => {
                    socket.destroy(
                        signal?.reason instanceof Error
                            ? signal.reason
                            : new Error('HTTP/2 connection aborted')
                    )
                }
                if (signal?.aborted) onAbort()
                else signal?.addEventListener('abort', onAbort, { once: true })
                socket.once('secureConnect', () => {
                    signal?.removeEventListener('abort', onAbort)
                    resolve(socket)
                })
                socket.once('error', (error) => {
                    signal?.removeEventListener('abort', onAbort)
                    reject(error)
                })
                socket.once('close', () => tunnel.destroy())
            })
            session = connectHttp2(origin, {
                createConnection: () => tlsSocket
            } as Parameters<typeof connectHttp2>[1])
        } else {
            session = connectHttp2(origin, {
                createConnection: () => tunnel
            } as Parameters<typeof connectHttp2>[1])
        }
    } else {
        const addresses = await resolveValidatedAddresses(url.hostname, {
            allowPrivateHosts: options.allowPrivateHosts,
            resolver: options.resolver,
            signal
        })
        session = connectHttp2(origin, {
            ...(isHttps ? http2TlsOptions(options) : {}),
            lookup: pinnedLookup(addresses),
            ...(isHttps && !isIpLiteral(url.hostname)
                ? { servername: normalizeHost(url.hostname) }
                : {})
        } as Parameters<typeof connectHttp2>[1])
    }
    try {
        await new Promise<void>((resolve, reject) => {
            const onAbort = (): void =>
                reject(signal?.reason ?? new Error('HTTP/2 connection aborted'))
            if (signal?.aborted) {
                onAbort()
                return
            }
            signal?.addEventListener('abort', onAbort, { once: true })
            session.once('connect', () => {
                signal?.removeEventListener('abort', onAbort)
                resolve()
            })
            session.once('error', (error) => {
                signal?.removeEventListener('abort', onAbort)
                reject(error)
            })
        })
    } catch (error) {
        destroyHttp2Session(session)
        throw error
    }
    if (isHttps && alpnProtocolOf(session.socket) !== 'h2') {
        const negotiated = alpnProtocolOf(session.socket) ?? 'no ALPN protocol'
        destroyHttp2Session(session)
        throw new UnsupportedError(
            `HTTP/2 (ALPN h2) is required by the native-http2 transport but ${origin} negotiated ${negotiated}`
        )
    }
    const forget = (): void => {
        if (cache.get(cacheKey) === session) cache.delete(cacheKey)
        http2Sessions.delete(session)
    }
    session.once('close', forget)
    session.once('error', forget)
    cache.set(cacheKey, session)
    http2Sessions.add(session)
    return session
}

/**
 * Flatten request headers, dropping the ones HTTP/2 forbids.
 *
 * A buffered body always carries its exact `content-length`: the header
 * is optional in HTTP/2, but form endpoints behind strict edges expect
 * the same framing the HTTP/1.1 transports (and the Android client these
 * headers imitate) send, and a caller-supplied length that disagrees
 * with the buffered body is never the truth. Without a body, a stale
 * caller-supplied length is dropped instead of describing bytes that
 * will not be sent.
 */
const http2RequestHeaders = (
    url: URL,
    method: string,
    headers: Readonly<Record<string, string>>,
    body: Buffer | undefined
): Record<string, string> => {
    const result: Record<string, string> = {
        ':method': method,
        ':path': `${url.pathname}${url.search}`,
        ':scheme': url.protocol.slice(0, -1),
        ':authority': url.host
    }
    for (const [key, value] of Object.entries(headers)) {
        const lower = key.toLowerCase()
        if (HTTP2_FORBIDDEN_HEADERS.has(lower) || lower === 'content-length') continue
        result[key] = value
    }
    if (body !== undefined) result['content-length'] = String(body.byteLength)
    return result
}

/** Bodies the HTTP/2 adapter can send directly; anything else is buffered elsewhere. */
const http2RequestBody = (body: BodyInit | null | undefined): Buffer | undefined => {
    if (body === undefined || body === null) return undefined
    if (typeof body === 'string') return Buffer.from(body)
    if (body instanceof Uint8Array) return Buffer.from(body)
    if (body instanceof ArrayBuffer) return Buffer.from(body)
    if (body instanceof URLSearchParams) return Buffer.from(body.toString())
    return undefined
}

/**
 * A `fetch`-compatible adapter backed by Node's built-in `http2` client.
 *
 * Opt-in through `IGClientOptions.httpTransport: 'native-http2'`: HTTPS
 * requests negotiate ALPN `h2` with TLS 1.3 minimum and reuse one session
 * per origin. Plain `http:` URLs use prior-knowledge HTTP/2 (h2c). DNS
 * answers are validated and the session connects only to a validated
 * address, keeping the hostname for SNI and certificate checks; redirects
 * are revalidated hop by hop. Bodies that cannot be buffered (streams,
 * `FormData`, `Blob`) fall back to the pinned HTTP/1.1 transport with
 * the same proxy configuration. A request with an undici `dispatcher`
 * falls back to the global `fetch` only when no explicit proxy is
 * configured; an explicit proxy is tunnelled here and wins. With a
 * proxy, CONNECT runs first and the origin resolver is never called.
 * No new runtime dependency: everything here is a Node builtin.
 *
 * @param options - Timeout, TLS verification and destination policy.
 * @returns A `typeof fetch` implementation for `RequestContext.fetchImpl`.
 */
export type Http2Fetch = typeof fetch & {
    /** Set the explicit proxy, invalidating every cached session. */
    setProxy(proxyUrl?: string): void
    readonly proxyUrl?: string
    /**
     * Destroy every cached HTTP/2 session (and its socket/tunnel) plus the
     * pinned fallback pools. Idempotent; later requests reconnect lazily.
     */
    close(): void
}

export const createHttp2FetchImpl = (options: Http2FetchOptions = {}): Http2Fetch => {
    const timeoutMs = options.timeoutMs ?? 15000
    const sessions = new Map<string, ClientHttp2Session>()
    // `undefined` lets environment parity apply; `''` disables proxying.
    let explicitProxy: string | undefined = options.proxyUrl
    const currentOptions = (): Http2FetchOptions => ({ ...options, proxyUrl: explicitProxy })
    const fallback: PinnedFetch = createPinnedFetch({
        allowPrivateHosts: options.allowPrivateHosts,
        resolver: options.resolver,
        proxyUrl: explicitProxy,
        rejectUnauthorized: options.rejectUnauthorized,
        ca: options.ca
    })

    const requestOnce = async (
        url: URL,
        method: string,
        headers: Record<string, string>,
        body: Buffer | undefined,
        signal: AbortSignal | undefined
    ): Promise<Response> => {
        const session = await http2SessionFor(sessions, url, currentOptions(), signal)
        return new Promise<Response>((resolve, reject) => {
            const stream = session.request(http2RequestHeaders(url, method, headers, body))
            const chunks: Buffer[] = []
            let status = 0
            let responseHeaders: IncomingHttpHeaders = {}
            let settled = false
            const fail = (error: unknown): void => {
                if (settled) return
                settled = true
                stream.close()
                reject(error)
            }
            stream.once('response', (responseHeaderBlock) => {
                status = Number(responseHeaderBlock[':status'] ?? 0)
                responseHeaders = responseHeaderBlock
            })
            stream.on('data', (chunk: Buffer | string) => {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
            })
            stream.once('end', () => {
                if (settled) return
                settled = true
                const responseHeaderRecord = new Headers()
                for (const [key, value] of Object.entries(responseHeaders)) {
                    if (key.startsWith(':') || value === undefined) continue
                    if (Array.isArray(value)) {
                        for (const item of value) responseHeaderRecord.append(key, item)
                    } else {
                        responseHeaderRecord.append(key, String(value))
                    }
                }
                const safeStatus = status >= 200 && status <= 599 ? status : 200
                const nullBody = [204, 205, 304].includes(safeStatus) || method === 'HEAD'
                let content: Buffer = Buffer.concat(chunks)
                const encoding = responseHeaderRecord.get('content-encoding')
                if (!nullBody && encoding && encoding.toLowerCase() !== 'identity') {
                    try {
                        content = decompressResponseBody(content, encoding)
                        responseHeaderRecord.delete('content-encoding')
                        responseHeaderRecord.delete('content-length')
                    } catch {
                        // Unsupported encoding: deliver the wire body as-is.
                    }
                }
                const response = new Response(nullBody ? null : Uint8Array.from(content), {
                    status: safeStatus,
                    headers: responseHeaderRecord
                })
                Object.defineProperty(response, 'url', {
                    value: url.toString(),
                    configurable: true
                })
                resolve(response)
            })
            stream.once('error', fail)
            if (signal) {
                if (signal.aborted) {
                    fail(signal.reason)
                    return
                }
                signal.addEventListener(
                    'abort',
                    () => fail(signal.reason ?? new Error('HTTP/2 request aborted')),
                    { once: true }
                )
            }
            if (body === undefined) stream.end()
            else stream.end(body)
        })
    }

    const http2Fetch = (async (input, init) => {
        if (
            explicitProxy === undefined &&
            (init as (RequestInit & { dispatcher?: unknown }) | undefined)?.dispatcher
        ) {
            return fetch(input, init)
        }
        if (typeof input !== 'string' && !(input instanceof URL)) {
            return fallback(input, init)
        }
        const url = new URL(input)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            throw new UnsupportedError(`Unsupported URL protocol: ${url.protocol}`)
        }
        assertSafeHttpUrl(url.toString(), { allowPrivateHosts: options.allowPrivateHosts })
        const body = http2RequestBody(init?.body ?? null)
        if (init?.body !== undefined && init.body !== null && body === undefined) {
            return fallback(input, init)
        }
        const signal = init?.signal ?? (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined)
        const redirectMode = init?.redirect ?? 'follow'
        let current = url
        let method = (init?.method ?? (body === undefined ? 'GET' : 'POST')).toUpperCase()
        let headers: Record<string, string> = {}
        if (init?.headers) {
            new Headers(init.headers).forEach((value, key) => {
                headers[key] = value
            })
        }
        headers['accept-encoding'] ??= 'gzip, deflate, br'
        let currentBody = body
        let redirects = 0
        for (;;) {
            const response = await requestOnce(current, method, headers, currentBody, signal)
            const location = response.headers.get('location')
            if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
                if (redirects > 0) {
                    Object.defineProperty(response, 'redirected', {
                        value: true,
                        configurable: true
                    })
                }
                return response
            }
            if (redirectMode === 'manual') return response
            if (redirectMode === 'error') {
                throw new UrlGuardError(`Redirect not allowed: ${current.toString()}`)
            }
            if (redirects >= 20) {
                throw new UrlGuardError('Maximum redirects (20) exceeded')
            }
            const next = new URL(location, current)
            assertSafeHttpUrl(next.toString(), {
                allowPrivateHosts: options.allowPrivateHosts
            })
            if (
                current.protocol === 'https:' &&
                next.protocol === 'http:' &&
                !options.allowPrivateHosts
            ) {
                throw new UrlGuardError(`HTTPS downgrade redirect is not allowed: ${next.hostname}`)
            }
            headers = stripCrossOriginCredentials(headers, current, next)
            if (
                response.status === 303 ||
                ((response.status === 301 || response.status === 302) && method === 'POST')
            ) {
                if (method !== 'HEAD') method = 'GET'
                currentBody = undefined
                delete headers['content-length']
                delete headers['content-type']
            }
            current = next
            redirects += 1
        }
    }) as Http2Fetch
    http2Fetch.setProxy = (proxyUrl?: string): void => {
        explicitProxy = proxyUrl ?? ''
        for (const session of sessions.values()) {
            http2Sessions.delete(session)
            destroyHttp2Session(session)
        }
        sessions.clear()
        fallback.setProxy(proxyUrl)
    }
    Object.defineProperty(http2Fetch, 'proxyUrl', {
        get: () => explicitProxy || undefined,
        configurable: true
    })
    http2Fetch.close = (): void => {
        for (const session of sessions.values()) {
            http2Sessions.delete(session)
            destroyHttp2Session(session)
        }
        sessions.clear()
        fallback.close()
    }
    return http2Fetch
}
