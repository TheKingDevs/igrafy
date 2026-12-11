import { INSTAGRAM_ALLOWED_HOSTS } from './instagram-links.js'

/** Hosts owned by the platform; credentials are only sent to these origins. */
export { INSTAGRAM_ALLOWED_HOSTS }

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

const isPrivateIpv4 = (parts: readonly number[]): boolean => {
    if (
        parts.length !== 4 ||
        parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
    )
        return false
    const [a = 0, b = 0] = parts
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254)) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a === 192 && b === 0) return true
    if (a === 198 && (b === 18 || b === 19)) return true
    if (a >= 224) return true
    return false
}

const parseIpv4 = (value: string): readonly number[] | undefined => {
    const parts = value.split('.').map((part) => Number(part))
    if (
        parts.length === 4 &&
        parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    )
        return parts
    return undefined
}

const parseMappedIpv4 = (value: string): readonly number[] | undefined => {
    if (!value.startsWith('::ffff:')) return undefined
    const tail = value.slice('::ffff:'.length)
    const dotted = parseIpv4(tail)
    if (dotted) return dotted
    const hexParts = tail.split(':')
    if (hexParts.length === 2 && hexParts.every((part) => /^[0-9a-f]{1,4}$/i.test(part))) {
        const highPart = hexParts[0]
        const lowPart = hexParts[1]
        if (highPart === undefined || lowPart === undefined) return undefined
        const high = Number.parseInt(highPart, 16)
        const low = Number.parseInt(lowPart, 16)
        return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff]
    }
    if (hexParts.length === 1) {
        const singlePart = hexParts[0]
        if (singlePart === undefined || !/^[0-9a-f]{1,8}$/i.test(singlePart)) return undefined
        const bits = Number.parseInt(singlePart, 16)
        return [(bits >> 24) & 0xff, (bits >> 16) & 0xff, (bits >> 8) & 0xff, bits & 0xff]
    }
    return undefined
}

/** Block loopback, link-local, private, metadata and reserved IP literals. */
export const isPrivateHost = (host: string): boolean => {
    const value = normalizeHost(host)
    if (value === 'localhost' || value.endsWith('.localhost')) return true
    if (value === '::1' || value === '0.0.0.0') return true
    if (/\.(local|internal|invalid)$/.test(value)) return true
    const mappedIpv4 = parseMappedIpv4(value)
    if (mappedIpv4) return isPrivateIpv4(mappedIpv4)
    const ipv4 = parseIpv4(value)
    if (ipv4) return isPrivateIpv4(ipv4)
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
