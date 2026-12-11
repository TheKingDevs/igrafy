import { open } from 'node:fs/promises'
import {
    request as httpRequest,
    type ClientRequest,
    type ClientRequestArgs,
    type IncomingMessage
} from 'node:http'
import { request as httpsRequest } from 'node:https'
import {
    connect as connectHttp2,
    type ClientHttp2Session,
    type IncomingHttpHeaders
} from 'node:http2'
import type { Duplex } from 'node:stream'
import { connect as connectTls, type ConnectionOptions } from 'node:tls'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'
import { UnsupportedError } from '@domain/errors.js'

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
    readonly proxyUrl?: string
    readonly maxResponseBytes?: number
    readonly fetchImpl?: typeof fetch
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

const stripCrossOriginCredentials = (
    headers: Record<string, string>,
    from: URL,
    to: URL
): Record<string, string> => {
    if (from.host === to.host) return headers
    const next = { ...headers }
    for (const key of Object.keys(next)) {
        if (/^(authorization|cookie|proxy-authorization)$/i.test(key)) delete next[key]
    }
    return next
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
    let targetHost = url.hostname
    let targetPort = url.port ? Number(url.port) : isHttps ? 443 : 80
    let path = `${url.pathname}${url.search}`
    const requestHeaders = { ...headers }

    if (config.proxyUrl) {
        const proxy = new URL(config.proxyUrl)
        targetHost = proxy.hostname
        targetPort = proxy.port ? Number(proxy.port) : proxy.protocol === 'https:' ? 443 : 80
        requestHeaders.Host = url.host
        if (!isHttps) path = url.toString()
        else {
            const tunnel = await new Promise<unknown>((resolve, reject) => {
                const connect = httpRequest({
                    host: proxy.hostname,
                    port: proxy.port ? Number(proxy.port) : 80,
                    method: 'CONNECT',
                    path: `${url.hostname}:${url.port || 443}`,
                    headers: proxy.username
                        ? {
                              'Proxy-Authorization':
                                  'Basic ' +
                                  Buffer.from(
                                      `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`
                                  ).toString('base64')
                          }
                        : {}
                })
                connect.once('connect', (_response, socket) => resolve(socket))
                connect.once('error', reject)
                connect.end()
            })
            createConnection = (_options, oncreate) => {
                const socket = connectTls({
                    ...tls,
                    socket: tunnel as ConnectionOptions['socket'],
                    servername: url.hostname
                })
                socket.once('secureConnect', () => oncreate(null, socket))
                socket.once('error', (error) => oncreate(error, socket))
                return socket
            }
        }
    }

    return new Promise<NodeCurlResponse>((resolve, reject) => {
        const options = {
            host: targetHost,
            port: targetPort,
            method,
            path,
            headers: requestHeaders,
            timeout: timeoutMs,
            ...(createConnection ? { agent: false, createConnection } : {}),
            ...(isHttps ? tls : {})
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
                }
            })()
        })
        request.once('timeout', () => request.destroy(new Error(`HTTP request timed out: ${url}`)))
        request.once('error', reject)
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

    return {
        async request(method, url, rawOptions = {}) {
            const tls = await tlsPromise
            const requestHeaders: Record<string, string> = {
                ...options.headers,
                ...((rawOptions.headers as Record<string, string> | undefined) ?? {})
            }
            const rawBody = rawOptions.body
            const body =
                rawBody === undefined
                    ? undefined
                    : Buffer.isBuffer(rawBody)
                      ? rawBody
                      : Buffer.from(rawBody as Uint8Array | string)
            let current = new URL(url)
            let redirects = 0
            for (;;) {
                if (current.protocol !== 'http:' && current.protocol !== 'https:') {
                    throw new UnsupportedError(`Unsupported URL protocol: ${current.protocol}`)
                }
                const response = await performRequest({
                    url: current,
                    method,
                    headers: requestHeaders,
                    body,
                    timeoutMs: Number(rawOptions.timeoutMs ?? options.timeoutMs ?? 15000),
                    tls,
                    proxyUrl: (rawOptions.proxyUrl as string | undefined) ?? options.proxyUrl,
                    decompression,
                    maxResponseBytes
                })
                const location = response.headers.location
                if (
                    location &&
                    [301, 302, 303, 307, 308].includes(response.status) &&
                    redirects < followRedirects
                ) {
                    const next = new URL(location, current)
                    if (next.protocol !== 'http:' && next.protocol !== 'https:') return response
                    Object.assign(
                        requestHeaders,
                        stripCrossOriginCredentials(requestHeaders, current, next)
                    )
                    current = next
                    redirects += 1
                    if (response.status === 303) {
                        if (method !== 'HEAD') {
                            requestHeaders['Content-Length'] = '0'
                        }
                        continue
                    }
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
): NativeHttpTransport => ({
    async request(method, url, rawOptions = {}) {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new UnsupportedError(`Unsupported URL protocol: ${parsed.protocol}`)
        }
        const timeoutMs = Number(rawOptions.timeoutMs ?? options.timeoutMs ?? 15000)
        const signal =
            (rawOptions.signal as AbortSignal | undefined) ??
            (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined)
        const response = await (options.fetchImpl ?? fetch)(url, {
            method,
            headers: {
                ...options.headers,
                ...((rawOptions.headers as Record<string, string> | undefined) ?? {})
            },
            ...(rawOptions.body !== undefined ? { body: rawOptions.body as BodyInit } : {}),
            ...(signal ? { signal } : {}),
            redirect: 'follow'
        })
        const content = new Uint8Array(await response.arrayBuffer())
        const headers: Record<string, string> = {}
        response.headers.forEach((value, key) => {
            headers[key] = value
        })
        return toCurlResponse(response.status, response.url || url, content, headers)
    }
})

/** Options for the Node `http2` fetch adapter. */
export interface Http2FetchOptions {
    /** Per-request timeout in milliseconds. Defaults to 15000. */
    readonly timeoutMs?: number
    /** Verify the server certificate. Defaults to true. */
    readonly rejectUnauthorized?: boolean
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
} => ({
    minVersion: 'TLSv1.3',
    ALPNProtocols: ['h2'],
    rejectUnauthorized: options.rejectUnauthorized !== false
})

/** HTTP/2 sessions reused per origin by the fetch adapter. */
const http2Sessions = new Map<string, ClientHttp2Session>()

/** Close every cached HTTP/2 session (tests and graceful shutdown). */
export const closeHttp2Sessions = (): void => {
    for (const session of http2Sessions.values()) {
        try {
            session.destroy()
        } catch {
            // Already closed; nothing to do.
        }
    }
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

const http2SessionFor = async (
    url: URL,
    options: Http2FetchOptions
): Promise<ClientHttp2Session> => {
    const origin = url.origin
    const cached = http2Sessions.get(origin)
    if (cached && !cached.destroyed && !cached.closed) return cached
    const isHttps = url.protocol === 'https:'
    const session = connectHttp2(origin, isHttps ? http2TlsOptions(options) : {})
    try {
        await new Promise<void>((resolve, reject) => {
            session.once('connect', resolve)
            session.once('error', reject)
        })
    } catch (error) {
        session.destroy()
        throw error
    }
    if (isHttps && alpnProtocolOf(session.socket) !== 'h2') {
        session.destroy()
        throw new UnsupportedError(
            `HTTP/2 (ALPN h2) is required by the native-http2 transport but ${origin} negotiated ${alpnProtocolOf(session.socket) ?? 'no ALPN protocol'}`
        )
    }
    const forget = (): void => {
        if (http2Sessions.get(origin) === session) http2Sessions.delete(origin)
    }
    session.once('close', forget)
    session.once('error', forget)
    http2Sessions.set(origin, session)
    return session
}

/** Flatten request headers, dropping the ones HTTP/2 forbids. */
const http2RequestHeaders = (
    url: URL,
    method: string,
    init?: RequestInit
): Record<string, string> => {
    const headers: Record<string, string> = {
        ':method': method,
        ':path': `${url.pathname}${url.search}`,
        ':scheme': url.protocol.slice(0, -1),
        ':authority': url.host
    }
    if (init?.headers) {
        new Headers(init.headers).forEach((value, key) => {
            if (!HTTP2_FORBIDDEN_HEADERS.has(key.toLowerCase())) headers[key] = value
        })
    }
    return headers
}

/** Bodies the HTTP/2 adapter can send directly; anything else goes to `fetch`. */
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
 * per origin. Plain `http:` URLs use prior-knowledge HTTP/2 (h2c). Bodies
 * that cannot be buffered (streams, `FormData`, `Blob`) and requests with
 * an undici `dispatcher` (proxy) fall back to the global `fetch`, so the
 * adapter never silently drops a request it cannot represent. No new
 * runtime dependency: everything here is a Node builtin.
 *
 * @param options - Timeout and TLS verification for the adapter.
 * @returns A `typeof fetch` implementation for `RequestContext.fetchImpl`.
 */
export const createHttp2FetchImpl = (options: Http2FetchOptions = {}): typeof fetch => {
    const timeoutMs = options.timeoutMs ?? 15000
    return (async (input, init) => {
        if (typeof input !== 'string' && !(input instanceof URL)) {
            // A `Request` object carries a stream body; let `fetch` handle it.
            return fetch(input, init)
        }
        if ((init as (RequestInit & { dispatcher?: unknown }) | undefined)?.dispatcher) {
            return fetch(input, init)
        }
        const url = new URL(input)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            throw new UnsupportedError(`Unsupported URL protocol: ${url.protocol}`)
        }
        const body = http2RequestBody(init?.body ?? null)
        if (init?.body !== undefined && init.body !== null && body === undefined) {
            return fetch(input, init)
        }
        const session = await http2SessionFor(url, options)
        const method = init?.method ?? (body === undefined ? 'GET' : 'POST')
        const signal = init?.signal ?? (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined)

        return new Promise<Response>((resolve, reject) => {
            const stream = session.request(http2RequestHeaders(url, method, init))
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
            stream.once('response', (headers) => {
                status = Number(headers[':status'] ?? 0)
                responseHeaders = headers
            })
            stream.on('data', (chunk: Buffer | string) => {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
            })
            stream.once('end', () => {
                if (settled) return
                settled = true
                const headers = new Headers()
                for (const [key, value] of Object.entries(responseHeaders)) {
                    if (key.startsWith(':') || value === undefined) continue
                    if (Array.isArray(value)) {
                        for (const item of value) headers.append(key, item)
                    } else {
                        headers.append(key, String(value))
                    }
                }
                const safeStatus = status >= 200 && status <= 599 ? status : 200
                resolve(new Response(Buffer.concat(chunks), { status: safeStatus, headers }))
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
    }) as typeof fetch
}
