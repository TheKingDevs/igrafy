/** Hosts owned by the platform; credentials are only sent to these origins. */
export const INSTAGRAM_ALLOWED_HOSTS = Object.freeze([
    'instagram.com',
    'www.instagram.com',
    'i.instagram.com',
    'b.i.instagram.com',
    'api.instagram.com',
    'graph.instagram.com',
    'graph.facebook.com',
    'ig.me',
    'fb.me'
])

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

export interface UrlGuardOptions {
    readonly allowedHosts?: ReadonlyArray<string>
    readonly requireHttps?: boolean
    readonly allowPrivateHosts?: boolean
}

/** Normalize a hostname for comparisons, including bracketed IPv6 literals. */
export const normalizeHost = (host: string): string =>
    host.toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '')

/** Whether a hostname belongs to the platform or to an explicitly configured domain. */
export const isAllowedInstagramHost = (
    host: string,
    extraHosts: ReadonlyArray<string> = []
): boolean => {
    const value = normalizeHost(host)
    return [...INSTAGRAM_ALLOWED_HOSTS, ...extraHosts.map(normalizeHost)].some(
        (allowed) => value === allowed || value.endsWith(`.${allowed}`)
    )
}

/** Block loopback, link-local, private, metadata and reserved IP literals. */
export const isPrivateHost = (host: string): boolean => {
    const value = normalizeHost(host)
    if (value === 'localhost' || value.endsWith('.localhost')) return true
    if (value === '::1' || value === '0.0.0.0' || value.startsWith('::ffff:0:')) return true
    if (/\.(local|internal|invalid)$/.test(value)) return true
    const ipv4 = value.split('.').map((part) => Number(part))
    if (ipv4.length === 4 && ipv4.every((part) => Number.isInteger(part))) {
        const [a = 0, b = 0] = ipv4
        if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254)) return true
        if (a === 172 && b >= 16 && b <= 31) return true
        if (a === 192 && b === 168) return true
        if (a === 100 && b >= 64 && b <= 127) return true
        if (a === 192 && b === 0) return true
        if (a === 198 && (b === 18 || b === 19)) return true
        if (a >= 224) return true
    }
    if (value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80')) return true
    return false
}

/** Validate a caller-provided URL before any request or file access. */
export const assertSafeHttpUrl = (value: string, options: UrlGuardOptions = {}): URL => {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new TypeError(`Unsupported URL protocol: ${parsed.protocol}`)
    }
    if (options.requireHttps && parsed.protocol !== 'https:') {
        throw new TypeError(`HTTPS is required for ${parsed.hostname}`)
    }
    if (parsed.username || parsed.password) {
        throw new TypeError('Credentials in URLs are not allowed')
    }
    if (!options.allowPrivateHosts && isPrivateHost(parsed.hostname)) {
        throw new TypeError(`Private or reserved host is not allowed: ${parsed.hostname}`)
    }
    if (
        options.allowedHosts?.length &&
        !isAllowedInstagramHost(parsed.hostname, options.allowedHosts)
    ) {
        throw new TypeError(`Host is not allowed: ${parsed.hostname}`)
    }
    return parsed
}

/** URL safe for logs: no userinfo, no query string, no fragment. */
export const redactUrl = (value: string): string => {
    try {
        const parsed = new URL(value)
        return `${parsed.protocol}//${parsed.host}${parsed.pathname}`
    } catch {
        return '<invalid url>'
    }
}

/**
 * Merge plain objects without allowing prototype replacement. Keys such as
 * `__proto__`, `prototype` and `constructor` are always ignored.
 */
export const sanitizeRecord = (value: Readonly<Record<string, unknown>>): Record<string, unknown> =>
    safeMerge({}, value)

export const safeMerge = <T extends Record<string, unknown>>(
    target: T,
    ...sources: ReadonlyArray<Readonly<Record<string, unknown>>>
): T => {
    for (const source of sources) {
        if (!source || typeof source !== 'object') continue
        for (const [key, value] of Object.entries(source)) {
            if (
                DANGEROUS_KEYS.has(key) ||
                !Object.prototype.propertyIsEnumerable.call(source, key)
            ) {
                continue
            }
            ;(target as Record<string, unknown>)[key] = value
        }
    }
    return target
}
