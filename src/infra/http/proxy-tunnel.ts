import { connect as netConnect, isIP, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { AuthRequiredProxyError, ConnectProxyError, UnsupportedError } from '../../domain/errors'

/**
 * The single proxy tunnel used by every built-in transport.
 *
 * A proxy resolves the destination itself, so traffic through a proxy is
 * outside the DNS-pinning guarantee that direct connections get: the
 * library validates the URL, but the address actually reached is chosen
 * by the proxy. Only `http://` and `https://` proxies are supported;
 * anything else (for example `socks5://`) fails with `UnsupportedError`
 * instead of being silently ignored.
 */

export type ProxyTunnelTarget = {
    host: string
    port: number
}

export type ProxyTunnelOptions = {
    /** Overall budget for connecting to the proxy and the CONNECT reply. */
    timeoutMs?: number
    signal?: AbortSignal
    /** TLS options for an `https://` proxy (never for the origin). */
    rejectUnauthorized?: boolean
    ca?: string | Buffer | Array<string | Buffer>
}

export type ParsedProxyUrl = {
    url: URL
    protocol: 'http:' | 'https:'
    host: string
    port: number
    authorization?: string
}

const stripBrackets = (host: string): string =>
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host

const authority = (host: string, port: number): string => {
    const bare = stripBrackets(host)
    return isIP(bare) === 6 ? `[${bare}]:${port}` : `${bare}:${port}`
}

/** Parse and validate a proxy URL; throws `UnsupportedError` when unusable. */
export const parseProxyUrl = (proxyUrl: string): ParsedProxyUrl => {
    let url: URL
    try {
        url = new URL(proxyUrl)
    } catch {
        throw new UnsupportedError('Invalid proxy URL')
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new UnsupportedError(
            `Unsupported proxy protocol: ${url.protocol} (only http:// and https:// proxies are supported)`
        )
    }
    if (!url.hostname) throw new UnsupportedError('Invalid proxy URL: missing host')
    let authorization: string | undefined
    if (url.username || url.password) {
        try {
            const user = decodeURIComponent(url.username)
            const password = decodeURIComponent(url.password)
            authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`
        } catch {
            throw new UnsupportedError('Invalid proxy URL credentials')
        }
    }
    return {
        url,
        protocol: url.protocol,
        host: stripBrackets(url.hostname),
        port: url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
        authorization
    }
}

const matchesNoProxy = (url: URL, noProxy: string | undefined): boolean => {
    if (!noProxy) return false
    const host = stripBrackets(url.hostname).toLowerCase()
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
    for (const rawEntry of noProxy.split(/[,\s]+/)) {
        const entry = rawEntry.trim().toLowerCase()
        if (!entry) continue
        if (entry === '*') return true
        let entryHost = entry
        let entryPort: number | undefined
        if (entry.startsWith('[')) {
            const close = entry.indexOf(']')
            if (close > 0) {
                entryHost = entry.slice(1, close)
                const rest = entry.slice(close + 1)
                if (rest.startsWith(':')) entryPort = Number(rest.slice(1))
            }
        } else if ((entry.match(/:/g) ?? []).length === 1) {
            const [name, portPart] = entry.split(':') as [string, string]
            entryHost = name
            entryPort = Number(portPart)
        }
        if (entryPort !== undefined && entryPort !== port) continue
        const domain = entryHost.replace(/^\./, '')
        if (host === domain || host.endsWith(`.${domain}`)) return true
    }
    return false
}

/**
 * Decide which proxy (if any) applies to one URL.
 *
 * An explicit proxy always wins, including over `NO_PROXY`; passing an
 * empty string explicitly disables proxying. Without an explicit proxy,
 * the environment is honoured only when `NODE_USE_ENV_PROXY=1`, matching
 * Node's own opt-in: `HTTPS_PROXY`/`https_proxy` (falling back to
 * `HTTP_PROXY`/`http_proxy`) for HTTPS targets, `HTTP_PROXY`/`http_proxy`
 * for HTTP targets, and `NO_PROXY`/`no_proxy` bypasses.
 */
export const resolveProxyForUrl = (
    url: URL,
    explicitProxy?: string,
    env: NodeJS.ProcessEnv = process.env
): string | undefined => {
    if (explicitProxy !== undefined) return explicitProxy || undefined
    if (env.NODE_USE_ENV_PROXY !== '1') return undefined
    if (matchesNoProxy(url, env.NO_PROXY ?? env.no_proxy)) return undefined
    const proxy =
        url.protocol === 'https:'
            ? env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy
            : env.HTTP_PROXY || env.http_proxy
    return proxy || undefined
}

const MAX_CONNECT_RESPONSE_BYTES = 64 * 1024

/**
 * Open a CONNECT tunnel to `target` through `proxyUrl` and resolve with
 * the raw socket, positioned at the first byte after the CONNECT reply
 * (any bytes the proxy already sent are preserved). For an `https://`
 * proxy the CONNECT itself runs inside TLS to the proxy. A non-2xx reply
 * rejects with a status-bearing proxy error instead of hanging.
 */
export const openProxyTunnel = async (
    proxyUrl: string,
    target: ProxyTunnelTarget,
    options: ProxyTunnelOptions = {}
): Promise<Socket> => {
    const proxy = parseProxyUrl(proxyUrl)
    const timeoutMs = options.timeoutMs ?? 30_000
    return new Promise<Socket>((resolve, reject) => {
        if (options.signal?.aborted) {
            reject(options.signal.reason ?? new Error('Proxy connection aborted'))
            return
        }
        let settled = false
        let socket: Socket
        const timer =
            timeoutMs > 0
                ? setTimeout(() => {
                      fail(new ConnectProxyError(`Proxy CONNECT timed out after ${timeoutMs}ms`))
                  }, timeoutMs)
                : undefined
        timer?.unref?.()

        const cleanup = (): void => {
            if (timer) clearTimeout(timer)
            options.signal?.removeEventListener('abort', onAbort)
        }
        const fail = (error: Error): void => {
            if (settled) return
            settled = true
            cleanup()
            socket?.destroy()
            reject(error)
        }
        const onAbort = (): void => {
            fail(
                options.signal?.reason instanceof Error
                    ? options.signal.reason
                    : new Error('Proxy connection aborted')
            )
        }
        options.signal?.addEventListener('abort', onAbort, { once: true })

        const sendConnect = (): void => {
            const lines = [
                `CONNECT ${authority(target.host, target.port)} HTTP/1.1`,
                `Host: ${authority(target.host, target.port)}`,
                'Proxy-Connection: keep-alive'
            ]
            if (proxy.authorization) lines.push(`Proxy-Authorization: ${proxy.authorization}`)
            socket.write(`${lines.join('\r\n')}\r\n\r\n`)

            let buffer = Buffer.alloc(0)
            const onData = (chunk: Buffer): void => {
                buffer = Buffer.concat([buffer, chunk])
                const headerEnd = buffer.indexOf('\r\n\r\n')
                if (headerEnd === -1) {
                    if (buffer.length > MAX_CONNECT_RESPONSE_BYTES) {
                        fail(new ConnectProxyError('Proxy CONNECT response is too large'))
                    }
                    return
                }
                socket.off('data', onData)
                const head = buffer.subarray(0, headerEnd).toString('latin1')
                const rest = buffer.subarray(headerEnd + 4)
                const status = Number(/^HTTP\/\d+(?:\.\d+)?\s+(\d{3})/.exec(head)?.[1] ?? 0)
                if (status < 200 || status >= 300) {
                    const message = `Proxy CONNECT failed with status ${status || 'unknown'}`
                    fail(
                        status === 407
                            ? new AuthRequiredProxyError(message, { message }, status)
                            : new ConnectProxyError(message, { message }, status || undefined)
                    )
                    return
                }
                if (settled) return
                settled = true
                cleanup()
                socket.off('error', onError)
                // Hand the socket over paused so bytes already received
                // (and anything arriving next) cannot be emitted before
                // the consumer attaches its own handlers.
                socket.pause()
                if (rest.length > 0) socket.unshift(rest)
                // Resume after the awaiting consumer has had its
                // microtask turn to attach handlers or wrap the socket.
                setImmediate(() => socket.resume())
                resolve(socket)
            }
            socket.on('data', onData)
        }
        const onError = (error: Error): void => {
            fail(new ConnectProxyError(`Proxy connection failed: ${error.message}`))
        }

        if (proxy.protocol === 'https:') {
            socket = tlsConnect({
                host: proxy.host,
                port: proxy.port,
                servername: isIP(proxy.host) ? undefined : proxy.host,
                ALPNProtocols: ['http/1.1'],
                rejectUnauthorized: options.rejectUnauthorized ?? true,
                ca: options.ca
            })
            socket.once('secureConnect', sendConnect)
        } else {
            socket = netConnect({ host: proxy.host, port: proxy.port })
            socket.once('connect', sendConnect)
        }
        socket.once('error', onError)
        socket.once('close', () => {
            if (!settled) fail(new ConnectProxyError('Proxy connection closed unexpectedly'))
        })
    })
}
