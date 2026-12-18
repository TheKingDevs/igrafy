import { lookup as dnsLookup } from 'node:dns'
import {
    Agent as HttpAgent,
    request as httpRequest,
    type IncomingMessage,
    type RequestOptions
} from 'node:http'
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https'
import type { LookupAddress, LookupOptions } from 'node:dns'
import type { Socket } from 'node:net'
import { Readable } from 'node:stream'
import { connect as tlsConnect } from 'node:tls'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import type { DnsResolver, ResolvedAddress } from '@shared/dns.js'
import {
    isIpLiteral,
    isPrivateHost,
    isPrivateIpAddress,
    normalizeHost,
    UrlGuardError
} from '@shared/url-guard.js'
import { openProxyTunnel, resolveProxyForUrl } from './proxy-tunnel.js'

export type { DnsResolver, ResolvedAddress } from '@shared/dns.js'

const defaultResolver: DnsResolver = (hostname) =>
    new Promise((resolve, reject) => {
        dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
            if (error) reject(error)
            else resolve(addresses)
        })
    })

export interface PinnedFetchOptions {
    /**
     * Explicit opt-out for local development: private/reserved destinations
     * (and https→http downgrades) are allowed. Defaults to false.
     */
    readonly allowPrivateHosts?: boolean
    /** Custom resolver, mainly for tests. Answers are still validated. */
    readonly resolver?: DnsResolver
    /** Redirect hops followed in `follow` mode. Defaults to 20. */
    readonly maxRedirects?: number
    /** Allow an https request to redirect to http. Defaults to false. */
    readonly allowHttpDowngrade?: boolean
    /** Reuse connections per origin. Defaults to true. */
    readonly keepAlive?: boolean
    /** Cancellation for the DNS phase of a single resolution. */
    readonly signal?: AbortSignal
    /**
     * Explicit `http://`/`https://` proxy. It wins over the environment
     * and `NO_PROXY`; an empty string disables proxying. When omitted,
     * `NODE_USE_ENV_PROXY=1` enables `HTTPS_PROXY`/`HTTP_PROXY` parity.
     * A proxy resolves the destination itself, so proxied traffic is
     * outside the DNS-pinning guarantee.
     */
    readonly proxyUrl?: string
    /** TLS verification override, mainly for local test origins/proxies. */
    readonly rejectUnauthorized?: boolean
    readonly ca?: string | Buffer | Array<string | Buffer>
}

/** Reject promptly when the caller aborts, even if DNS is still pending. */
const raceWithAbort = async <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (!signal) return promise
    if (signal.aborted) throw signal.reason ?? new Error('The operation was aborted')
    return new Promise<T>((resolve, reject) => {
        const onAbort = (): void => reject(signal.reason ?? new Error('The operation was aborted'))
        signal.addEventListener('abort', onAbort, { once: true })
        promise.then(
            (value) => {
                signal.removeEventListener('abort', onAbort)
                resolve(value)
            },
            (error: unknown) => {
                signal.removeEventListener('abort', onAbort)
                reject(error instanceof Error ? error : new Error(String(error)))
            }
        )
    })
}

/**
 * Resolve a hostname and validate every answer before any connection.
 *
 * A single private/reserved answer rejects the whole name: a resolver that
 * mixes public and private answers is exactly how rebinding reaches an
 * internal service while looking public. IP literals skip DNS and are
 * classified directly.
 */
export const resolveValidatedAddresses = async (
    hostname: string,
    options: PinnedFetchOptions = {}
): Promise<ReadonlyArray<ResolvedAddress>> => {
    const host = normalizeHost(hostname)
    if (isIpLiteral(host)) {
        if (!options.allowPrivateHosts && isPrivateIpAddress(host)) {
            throw new UrlGuardError(`Private or reserved host is not allowed: ${hostname}`)
        }
        return [{ address: host, family: host.includes(':') ? 6 : 4 }]
    }
    if (!options.allowPrivateHosts && isPrivateHost(host)) {
        throw new UrlGuardError(`Private or reserved host is not allowed: ${hostname}`)
    }
    const resolver = options.resolver ?? defaultResolver
    const answers = await raceWithAbort(resolver(host), options.signal)
    if (!answers.length) {
        throw new TypeError(`DNS resolution returned no addresses for ${hostname}`)
    }
    const validated = answers.map((answer) => ({
        address: normalizeHost(answer.address),
        family: answer.family === 6 ? 6 : 4
    }))
    if (!options.allowPrivateHosts) {
        for (const answer of validated) {
            if (isPrivateIpAddress(answer.address)) {
                throw new UrlGuardError(
                    `Private or reserved host is not allowed: ${hostname} resolves to ${answer.address}`
                )
            }
        }
    }
    return validated
}

type LookupCallback = (
    error: NodeJS.ErrnoException | null,
    address?: string | LookupAddress[],
    family?: number
) => void

/**
 * A `lookup` implementation that can only return the pre-validated
 * addresses. The socket connects to one of those IPs while the request
 * keeps the original hostname for the `Host` header, TLS SNI and
 * certificate verification, so a second DNS answer can never swap the
 * destination between validation and connection (rebinding/TOCTOU).
 */
export const pinnedLookup =
    (addresses: ReadonlyArray<ResolvedAddress>) =>
    (hostname: string, options: LookupOptions, callback: LookupCallback): void => {
        void hostname
        const wanted = options.family === 4 || options.family === 6 ? options.family : undefined
        const matching = wanted
            ? addresses.filter((answer) => answer.family === wanted)
            : [...addresses]
        const usable = matching.length ? matching : [...addresses]
        if (options.all) {
            callback(
                null,
                usable.map((answer) => ({ address: answer.address, family: answer.family }))
            )
            return
        }
        const first = usable[0]
        if (!first) {
            const error = new Error('No validated address available') as NodeJS.ErrnoException
            error.code = 'ENOTFOUND'
            callback(error)
            return
        }
        callback(null, first.address, first.family)
    }

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308])
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304])

const headersToRecord = (headers: HeadersInit | undefined): Record<string, string> => {
    const record: Record<string, string> = {}
    if (!headers) return record
    new Headers(headers).forEach((value, key) => {
        record[key] = value
    })
    return record
}

const SENSITIVE_HEADER =
    /^(authorization|cookie|proxy-authorization)$|api[-_]?key|csrf|token|secret|password|session|^x-(fb|ig)-|^ig-u-/i

/** Remove credential-bearing headers when a redirect changes host. */
export const stripCrossOriginCredentials = (
    headers: Record<string, string>,
    from: URL,
    to: URL
): Record<string, string> => {
    if (from.host === to.host) return headers
    const next = { ...headers }
    for (const key of Object.keys(next)) {
        if (SENSITIVE_HEADER.test(key)) delete next[key]
    }
    return next
}

interface PreparedRequest {
    readonly url: URL
    readonly method: string
    readonly headers: Record<string, string>
    readonly body?: Buffer
    readonly redirect: RequestRedirect
    readonly signal?: AbortSignal
}

/** Buffer any fetch body shape so redirects and retries can resend it. */
const prepareRequest = async (
    input: string | URL | Request,
    init?: RequestInit
): Promise<PreparedRequest> => {
    let url: URL
    let method = 'GET'
    let headers: Record<string, string> = {}
    let body: Buffer | undefined
    let redirect: RequestRedirect = 'follow'
    let signal: AbortSignal | undefined

    if (input instanceof Request) {
        url = new URL(input.url)
        method = input.method
        headers = headersToRecord(input.headers)
        redirect = input.redirect
        signal = input.signal
        if (init?.body === undefined && input.body) {
            body = Buffer.from(await input.clone().arrayBuffer())
        }
    } else {
        url = new URL(String(input))
    }
    if (init?.method) method = init.method
    if (init?.headers) headers = { ...headers, ...headersToRecord(init.headers) }
    if (init?.redirect) redirect = init.redirect
    if (init?.signal) signal = init.signal

    if (init?.integrity) {
        throw new TypeError('Subresource integrity is not supported by the pinned transport')
    }
    if (method.toUpperCase() === 'CONNECT' || method.toUpperCase() === 'TRACE') {
        throw new TypeError(`Method ${method.toUpperCase()} is not allowed`)
    }
    const rawBody = init?.body
    if (rawBody !== undefined && rawBody !== null) {
        if (typeof rawBody === 'string') {
            body = Buffer.from(rawBody)
        } else if (rawBody instanceof URLSearchParams) {
            body = Buffer.from(rawBody.toString())
            headers['content-type'] ??= 'application/x-www-form-urlencoded;charset=UTF-8'
        } else if (rawBody instanceof ArrayBuffer) {
            body = Buffer.from(rawBody)
        } else if (ArrayBuffer.isView(rawBody)) {
            body = Buffer.from(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength)
        } else if (rawBody instanceof Blob) {
            body = Buffer.from(await rawBody.arrayBuffer())
            if (rawBody.type) headers['content-type'] ??= rawBody.type
        } else if (rawBody instanceof FormData) {
            const encoded = new Request(url, { method: 'POST', body: rawBody })
            body = Buffer.from(await encoded.arrayBuffer())
            const contentType = encoded.headers.get('content-type')
            if (contentType) headers['content-type'] ??= contentType
        } else if (rawBody instanceof ReadableStream) {
            const chunks: Buffer[] = []
            const reader = rawBody.getReader()
            const onAbort = (): void => {
                void reader.cancel(signal?.reason).catch(() => undefined)
            }
            signal?.addEventListener('abort', onAbort, { once: true })
            try {
                for (;;) {
                    const { done, value } = await reader.read()
                    if (signal?.aborted) {
                        throw signal.reason ?? new Error('The operation was aborted')
                    }
                    if (done) break
                    chunks.push(Buffer.from(value))
                }
            } finally {
                signal?.removeEventListener('abort', onAbort)
                reader.releaseLock()
            }
            body = Buffer.concat(chunks)
        } else {
            throw new TypeError('Unsupported request body for the pinned transport')
        }
    }
    const normalizedMethod = method.toUpperCase()
    if ((normalizedMethod === 'GET' || normalizedMethod === 'HEAD') && body?.length) {
        throw new TypeError(`Request with ${normalizedMethod} method cannot have a body`)
    }
    return { url, method: normalizedMethod, headers, body, redirect, signal }
}

const responseFromIncoming = (
    incoming: IncomingMessage,
    url: URL,
    redirected: boolean,
    method = 'GET'
): Response => {
    const status = incoming.statusCode ?? 0
    const headers = new Headers()
    for (const [key, value] of Object.entries(incoming.headers)) {
        if (value === undefined) continue
        if (Array.isArray(value)) {
            for (const item of value) headers.append(key, item)
        } else {
            headers.set(key, value)
        }
    }

    const nullBody = NULL_BODY_STATUSES.has(status) || status < 200 || method === 'HEAD'
    let stream: Readable = incoming
    const encoding = headers.get('content-encoding')?.toLowerCase()
    if (!nullBody && encoding && encoding !== 'identity') {
        // Match global fetch: callers receive the decoded body and the
        // transport headers describing the wire encoding are removed.
        const decoders = encoding
            .split(',')
            .map((part) => part.trim())
            .reverse()
        let supported = true
        for (const part of decoders) {
            if (part === 'gzip' || part === 'x-gzip') stream = stream.pipe(createGunzip())
            else if (part === 'deflate') stream = stream.pipe(createInflate())
            else if (part === 'br') stream = stream.pipe(createBrotliDecompress())
            else if (part !== 'identity') supported = false
        }
        if (supported) {
            headers.delete('content-encoding')
            headers.delete('content-length')
            // Cancelling the decoded body must tear down the socket
            // instead of leaving it paused outside the agent pool.
            stream.once('close', () => {
                if (!incoming.complete) incoming.destroy()
            })
        } else {
            stream = incoming
        }
    }

    if (nullBody) incoming.resume()
    const body = nullBody ? null : (Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>)
    const response = new Response(body, {
        status: status >= 200 && status <= 599 ? status : 200,
        statusText: incoming.statusMessage ?? '',
        headers
    })
    Object.defineProperty(response, 'url', { value: url.toString(), configurable: true })
    Object.defineProperty(response, 'redirected', { value: redirected, configurable: true })
    return response
}

interface HopResult {
    readonly response: Response
    readonly status: number
    readonly location?: string
}

/**
 * Create a `fetch` implementation that resolves and validates DNS itself,
 * then connects only to the validated addresses (pinning) with the
 * original hostname kept for `Host`, SNI and certificate checks.
 *
 * Redirects in `follow` mode are revalidated hop by hop: credentials in
 * the URL, private/reserved destinations and https→http downgrades are
 * rejected, and credential headers are stripped when the host changes.
 * An undici `dispatcher` in the request init is handed to the global
 * fetch only when no explicit proxy is configured; an explicit proxy
 * (including an explicit disable) is handled here and wins. Either way a
 * proxy resolves DNS itself and is outside this transport's pinning
 * guarantee, like any injected custom fetch.
 */
/**
 * One-shot agent that hands the request its proxy tunnel socket.
 *
 * `agent: false` plus a request-level `createConnection` does not do
 * this: Node only honours `createConnection` when no agent is given, so
 * the request silently connects directly to the origin and the tunnel
 * socket sits idle holding the event loop open. Overriding the agent's
 * own `createConnection` is the wiring Node actually uses, and a
 * dedicated non-pooling agent keeps the tunnel out of every pool.
 */
const tunnelAgent = (isHttps: boolean, socket: Socket): HttpAgent | HttpsAgent => {
    const agent = isHttps
        ? new HttpsAgent({ keepAlive: false })
        : new HttpAgent({ keepAlive: false })
    agent.createConnection = (() => socket) as typeof agent.createConnection
    return agent
}

export const createPinnedFetch = (options: PinnedFetchOptions = {}): PinnedFetch => {
    const maxRedirects = options.maxRedirects ?? 20
    const keepAlive = options.keepAlive ?? true
    const httpAgent = keepAlive ? new HttpAgent({ keepAlive: true, maxSockets: 32 }) : false
    const httpsAgent = keepAlive ? new HttpsAgent({ keepAlive: true, maxSockets: 32 }) : false
    // `undefined` means "environment parity may apply"; an empty string is
    // an explicit disable set through `setProxy()`.
    let explicitProxy: string | undefined = options.proxyUrl
    // Proxy tunnels bypass the agent pools (`agent: false`), so destroying
    // the agents alone would leave their sockets holding the event loop
    // open after the response. Track every tunnel socket (raw and the TLS
    // socket layered over it) so `close()` can tear them down too.
    const tunnelSockets = new Set<Socket>()
    const trackTunnelSocket = (socket: Socket): Socket => {
        tunnelSockets.add(socket)
        socket.once('close', () => tunnelSockets.delete(socket))
        return socket
    }

    const performHop = async (
        prepared: PreparedRequest,
        url: URL,
        method: string,
        headers: Record<string, string>,
        body: Buffer | undefined
    ): Promise<HopResult> => {
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            throw new UrlGuardError(`Unsupported URL protocol: ${url.protocol}`)
        }
        if (url.username || url.password) {
            throw new UrlGuardError('Credentials in URLs are not allowed')
        }
        const isHttps = url.protocol === 'https:'
        const proxyUrl = resolveProxyForUrl(url, explicitProxy)
        let tunnelSocket: Socket | undefined
        let addresses: ReadonlyArray<ResolvedAddress> | undefined
        if (proxyUrl) {
            // The proxy resolves the destination: the origin resolver is
            // never called, but an obviously private literal/name is
            // still refused unless explicitly allowed.
            const host = normalizeHost(url.hostname)
            if (
                !options.allowPrivateHosts &&
                (isPrivateHost(host) || (isIpLiteral(host) && isPrivateIpAddress(host)))
            ) {
                throw new UrlGuardError(`Private or reserved host is not allowed: ${url.hostname}`)
            }
            tunnelSocket = trackTunnelSocket(
                await openProxyTunnel(
                    proxyUrl,
                    { host, port: url.port ? Number(url.port) : isHttps ? 443 : 80 },
                    {
                        signal: prepared.signal,
                        rejectUnauthorized: options.rejectUnauthorized,
                        ca: options.ca
                    }
                )
            )
            if (isHttps) {
                const rawSocket = tunnelSocket
                tunnelSocket = await new Promise<Socket>((resolve, reject) => {
                    const tlsSocket = trackTunnelSocket(
                        tlsConnect({
                            socket: rawSocket,
                            servername: isIpLiteral(host) ? undefined : host,
                            ALPNProtocols: ['http/1.1'],
                            rejectUnauthorized: options.rejectUnauthorized ?? true,
                            ca: options.ca
                        })
                    )
                    const onAbort = (): void => {
                        tlsSocket.destroy(
                            prepared.signal?.reason instanceof Error
                                ? prepared.signal.reason
                                : new Error('The operation was aborted')
                        )
                    }
                    if (prepared.signal?.aborted) onAbort()
                    else prepared.signal?.addEventListener('abort', onAbort, { once: true })
                    tlsSocket.once('secureConnect', () => {
                        prepared.signal?.removeEventListener('abort', onAbort)
                        resolve(tlsSocket)
                    })
                    tlsSocket.once('error', (error) => {
                        prepared.signal?.removeEventListener('abort', onAbort)
                        reject(error)
                    })
                    tlsSocket.once('close', () => rawSocket.destroy())
                })
            }
        } else {
            addresses = await resolveValidatedAddresses(url.hostname, {
                ...options,
                signal: prepared.signal
            })
        }
        const requestHeaders = { ...headers }
        if (!Object.keys(requestHeaders).some((key) => key.toLowerCase() === 'accept-encoding')) {
            requestHeaders['accept-encoding'] = 'gzip, deflate, br'
        }
        if (body !== undefined && requestHeaders['content-length'] === undefined) {
            requestHeaders['content-length'] = String(body.length)
        }
        const requestOptions: RequestOptions = {
            protocol: url.protocol,
            hostname: normalizeHost(url.hostname),
            port: url.port ? Number(url.port) : isHttps ? 443 : 80,
            path: `${url.pathname}${url.search}`,
            method,
            headers: requestHeaders,
            agent: tunnelSocket
                ? tunnelAgent(isHttps, tunnelSocket)
                : isHttps
                  ? httpsAgent
                  : httpAgent,
            ...(tunnelSocket
                ? {}
                : { lookup: pinnedLookup(addresses ?? []) as RequestOptions['lookup'] }),
            ...(isHttps && !isIpLiteral(url.hostname)
                ? { servername: normalizeHost(url.hostname) }
                : {}),
            ...(options.rejectUnauthorized !== undefined
                ? { rejectUnauthorized: options.rejectUnauthorized }
                : {}),
            ...(options.ca !== undefined ? { ca: options.ca } : {})
        }
        const doRequest = isHttps ? httpsRequest : httpRequest
        return new Promise<HopResult>((resolve, reject) => {
            const request = doRequest(requestOptions, (incoming) => {
                const status = incoming.statusCode ?? 0
                if (tunnelSocket) {
                    // Tunnels are never pooled, so nothing may keep the
                    // socket once the body is consumed or abandoned:
                    // a keep-alive origin would otherwise hold the
                    // process open long after the response finished.
                    const tunnel = tunnelSocket
                    incoming.once('end', () => tunnel.destroy())
                    incoming.once('close', () => tunnel.destroy())
                }
                resolve({
                    response: responseFromIncoming(incoming, url, false, method),
                    status,
                    location: incoming.headers.location
                })
            })
            const onAbort = (): void => {
                request.destroy(
                    prepared.signal?.reason instanceof Error
                        ? prepared.signal.reason
                        : new Error('The operation was aborted')
                )
            }
            // The error handler must exist before any destroy() call, or
            // an already-aborted signal crashes the process with an
            // unhandled 'error' event instead of rejecting.
            request.once('error', (error) => {
                tunnelSocket?.destroy()
                reject(error)
            })
            if (prepared.signal) {
                if (prepared.signal.aborted) {
                    onAbort()
                    return
                }
                prepared.signal.addEventListener('abort', onAbort, { once: true })
                request.once('close', () => prepared.signal?.removeEventListener('abort', onAbort))
            }
            if (body !== undefined && method !== 'GET' && method !== 'HEAD') request.write(body)
            else if (body !== undefined && body.length > 0) request.write(body)
            request.end()
        })
    }

    const pinnedFetch = async (
        input: string | URL | Request,
        init?: RequestInit
    ): Promise<Response> => {
        if (
            explicitProxy === undefined &&
            (init as (RequestInit & { dispatcher?: unknown }) | undefined)?.dispatcher
        ) {
            return fetch(input, init)
        }
        const prepared = await prepareRequest(input, init)
        let url = prepared.url
        let method = prepared.method
        let headers = { ...prepared.headers }
        let body = prepared.body
        let redirects = 0
        for (;;) {
            const hop = await performHop(prepared, url, method, headers, body)
            const isRedirect = REDIRECT_STATUSES.has(hop.status) && Boolean(hop.location)
            if (!isRedirect) {
                if (redirects > 0) {
                    Object.defineProperty(hop.response, 'redirected', {
                        value: true,
                        configurable: true
                    })
                }
                return hop.response
            }
            if (prepared.redirect === 'manual') return hop.response
            if (prepared.redirect === 'error') {
                await hop.response.body?.cancel().catch(() => undefined)
                throw new UrlGuardError(`Redirect not allowed: ${url.toString()}`)
            }
            if (redirects >= maxRedirects) {
                await hop.response.body?.cancel().catch(() => undefined)
                throw new UrlGuardError(`Maximum redirects (${maxRedirects}) exceeded`)
            }
            let next: URL
            try {
                next = new URL(hop.location ?? '', url)
            } catch (error) {
                await hop.response.body?.cancel().catch(() => undefined)
                throw error
            }
            if (
                url.protocol === 'https:' &&
                next.protocol === 'http:' &&
                !options.allowHttpDowngrade &&
                !options.allowPrivateHosts
            ) {
                await hop.response.body?.cancel().catch(() => undefined)
                throw new UrlGuardError(`HTTPS downgrade redirect is not allowed: ${next.hostname}`)
            }
            await hop.response.body?.cancel().catch(() => undefined)
            headers = stripCrossOriginCredentials(headers, url, next)
            for (const key of Object.keys(headers)) {
                if (key.toLowerCase() === 'host' && next.host !== url.host) headers[key] = next.host
            }
            if (
                hop.status === 303 ||
                ((hop.status === 301 || hop.status === 302) && method === 'POST')
            ) {
                if (method !== 'HEAD') method = 'GET'
                body = undefined
                delete headers['content-length']
                delete headers['content-type']
            }
            url = next
            redirects += 1
        }
    }
    const marked = pinnedFetch as PinnedFetch & Record<symbol, unknown>
    marked[PINNED_FETCH] = true
    marked[PINNED_OPTIONS] = options
    marked.close = (): void => {
        if (httpAgent) httpAgent.destroy()
        if (httpsAgent) httpsAgent.destroy()
        for (const socket of tunnelSockets) socket.destroy()
        tunnelSockets.clear()
    }
    marked.setProxy = (proxyUrl?: string): void => {
        explicitProxy = proxyUrl ?? ''
        marked[PINNED_OPTIONS] = { ...options, proxyUrl: explicitProxy }
    }
    Object.defineProperty(marked, 'proxyUrl', {
        get: () => explicitProxy || undefined,
        configurable: true
    })
    return marked
}

/** A pinned fetch with pool cleanup and a mutable explicit proxy. */
export type PinnedFetch = typeof fetch & {
    /**
     * Destroy pooled agent sockets and any live proxy tunnel sockets.
     * Idempotent; later requests reconnect lazily.
     */
    close(): void
    /** Set the explicit proxy; `undefined` disables proxying entirely. */
    setProxy(proxyUrl?: string): void
    readonly proxyUrl?: string
}

const PINNED_OPTIONS = Symbol.for('igrafy.pinnedFetchOptions')

/** Options a pinned fetch was created with, when it is one. */
export const pinnedFetchOptions = (fetchImpl: typeof fetch): PinnedFetchOptions | undefined =>
    (fetchImpl as typeof fetch & { [PINNED_OPTIONS]?: PinnedFetchOptions })[PINNED_OPTIONS]

/** Brand carried by fetches created with {@link createPinnedFetch}. */
const PINNED_FETCH = Symbol.for('igrafy.pinnedFetch')

/** Whether a fetch implementation is the built-in pinned transport. */
export const isPinnedFetch = (fetchImpl: typeof fetch): boolean =>
    (fetchImpl as typeof fetch & { [PINNED_FETCH]?: true })[PINNED_FETCH] === true

/**
 * Follow redirects manually through an arbitrary fetch implementation,
 * validating every hop before it is requested. The validator throws to
 * reject a destination (allowlist, HTTPS, private hosts); DNS validation
 * and pinning happen inside the pinned transport when that is the fetch
 * in use. A custom fetch that ignores `redirect: 'manual'` remains the
 * caller's responsibility.
 */
export interface ValidatedRedirectOptions {
    readonly maxRedirects?: number
    readonly validateUrl: (url: URL, previous: URL) => void
    /** Called with each intermediate response, e.g. to collect cookies. */
    readonly onRedirectResponse?: (response: Response, url: URL) => void
    /**
     * Keep credential headers across host changes. Only for callers whose
     * validator enforces an allowlist (the platform APIs), where the
     * destination is already trusted to receive them.
     */
    readonly preserveCredentialsOnRedirect?: boolean
}

export const fetchWithValidatedRedirects = async (
    fetchImpl: typeof fetch,
    url: string,
    init: RequestInit,
    options: ValidatedRedirectOptions
): Promise<Response> => {
    const maxRedirects = options.maxRedirects ?? 20
    let current = new URL(url)
    let method = (init.method ?? 'GET').toUpperCase()
    let headers =
        init.headers && !Array.isArray(init.headers) && !(init.headers instanceof Headers)
            ? { ...(init.headers as Record<string, string>) }
            : headersToRecord(init.headers)
    let body = init.body
    if (body instanceof ReadableStream) {
        // A stream can only be sent once; buffer it so a redirect (or a
        // caller retry) can resend the same payload.
        const chunks: Buffer[] = []
        const reader = body.getReader()
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(Buffer.from(value))
        }
        body = Buffer.concat(chunks)
    }
    let redirects = 0
    for (;;) {
        const response = await fetchImpl(current.toString(), {
            ...init,
            method,
            headers,
            body,
            redirect: 'manual'
        })
        const location = response.headers.get('location')
        if (!REDIRECT_STATUSES.has(response.status) || !location) {
            if (redirects > 0) {
                Object.defineProperty(response, 'redirected', {
                    value: true,
                    configurable: true
                })
            }
            return response
        }
        if (redirects >= maxRedirects) {
            await response.body?.cancel().catch(() => undefined)
            throw new UrlGuardError(`Maximum redirects (${maxRedirects}) exceeded`)
        }
        let next: URL
        try {
            next = new URL(location, current)
            options.validateUrl(next, current)
        } catch (error) {
            await response.body?.cancel().catch(() => undefined)
            throw error
        }
        options.onRedirectResponse?.(response, current)
        await response.body?.cancel().catch(() => undefined)
        headers = options.preserveCredentialsOnRedirect
            ? headers
            : stripCrossOriginCredentials(headers, current, next)
        for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === 'host' && next.host !== current.host) headers[key] = next.host
        }
        if (
            response.status === 303 ||
            ((response.status === 301 || response.status === 302) && method === 'POST')
        ) {
            if (method !== 'HEAD') method = 'GET'
            body = undefined
            for (const key of Object.keys(headers)) {
                if (/^content-(length|type)$/i.test(key)) delete headers[key]
            }
        }
        current = next
        redirects += 1
    }
}
