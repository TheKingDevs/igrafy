import { open } from 'node:fs/promises'
import {
    request as httpRequest,
    type ClientRequest,
    type ClientRequestArgs,
    type IncomingMessage
} from 'node:http'
import { request as httpsRequest } from 'node:https'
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
            // codeql[js/disabling-certificate-validation] Explicit opt-in kept for
            // compatibility with callers that must reach endpoints using private CAs.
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
