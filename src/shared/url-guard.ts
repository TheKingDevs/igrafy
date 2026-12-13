import { INSTAGRAM_ALLOWED_HOSTS } from './instagram-links.js'

/** Hosts owned by the platform; credentials are only sent to these origins. */
export { INSTAGRAM_ALLOWED_HOSTS }

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

/** A URL rejected by policy (protocol, credentials, private host, allowlist). */
export class UrlGuardError extends TypeError {
    public constructor(message: string) {
        super(message)
        this.name = 'UrlGuardError'
    }
}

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
    return [...INSTAGRAM_ALLOWED_HOSTS, ...extraHosts.map(normalizeHost)]
        .filter((allowed) => allowed.length > 0)
        .some((allowed) => value === allowed || value.endsWith(`.${allowed}`))
}

const isPrivateIpv4 = (parts: readonly number[]): boolean => {
    if (
        parts.length !== 4 ||
        parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
    )
        return true
    const [a = 0, b = 0, c = 0] = parts
    // IANA IPv4 special-purpose ranges that must never be reached through a
    // caller- or payload-provided URL: "this network", private, CGNAT,
    // loopback, link-local (includes the cloud metadata address
    // 169.254.169.254), protocol assignments, documentation, benchmarking,
    // multicast and reserved space.
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 0 && c === 0) return true
    if (a === 192 && b === 0 && c === 2) return true
    if (a === 192 && b === 88 && c === 99) return true
    if (a === 192 && b === 168) return true
    if (a === 198 && (b === 18 || b === 19)) return true
    if (a === 198 && b === 51 && c === 100) return true
    if (a === 203 && b === 0 && c === 113) return true
    if (a >= 224) return true
    return false
}

/**
 * Parse one `inet_aton`-style IPv4 component: decimal, `0x` hex or
 * leading-zero octal. URL parsing already normalizes these forms, but DNS
 * answers and direct `isPrivateHost()` calls must not bypass the guard by
 * spelling 127.0.0.1 as `0x7f.1` or `2130706433`.
 */
const parseIpv4Component = (value: string): number | undefined => {
    if (/^0x[0-9a-f]+$/i.test(value)) return Number.parseInt(value, 16)
    if (/^0[0-7]+$/.test(value)) return Number.parseInt(value, 8)
    if (/^(0|[1-9][0-9]*)$/.test(value)) return Number.parseInt(value, 10)
    return undefined
}

/** Parse dotted, short and single-number IPv4 spellings into four octets. */
const parseIpv4 = (value: string): readonly number[] | undefined => {
    const rawParts = value.split('.')
    if (rawParts.length > 4 || rawParts.some((part) => part === '')) return undefined
    const parts = rawParts.map(parseIpv4Component)
    if (parts.some((part) => part === undefined)) return undefined
    const numbers = parts as number[]
    // inet_aton semantics: leading parts are single octets and the final
    // part fills every remaining byte (127.1 === 127.0.0.1).
    const head = numbers.slice(0, -1)
    const tail = numbers[numbers.length - 1] ?? 0
    if (head.some((part) => part > 255)) return undefined
    const tailBytes = 4 - head.length
    if (tail >= 256 ** tailBytes) return undefined
    const octets = [...head]
    for (let shift = tailBytes - 1; shift >= 0; shift -= 1) {
        octets.push(Math.floor(tail / 256 ** shift) % 256)
    }
    return octets
}

/** Parse an IPv6 literal into sixteen bytes, or undefined when malformed. */
const parseIpv6 = (value: string): readonly number[] | undefined => {
    let input = value
    const zoneIndex = input.indexOf('%')
    if (zoneIndex >= 0) input = input.slice(0, zoneIndex)
    if (!input.includes(':')) return undefined

    // An embedded dotted IPv4 tail occupies the final 32 bits.
    let embedded: readonly number[] | undefined
    const lastColon = input.lastIndexOf(':')
    const tail = input.slice(lastColon + 1)
    if (tail.includes('.')) {
        embedded = parseIpv4(tail)
        if (!embedded) return undefined
        input = input.slice(0, lastColon + 1)
        // `::ffff:127.0.0.1` leaves `::ffff:`; drop the separator colon so
        // the group split below sees only real groups and the `::` marker.
        if (input.endsWith(':') && !input.endsWith('::')) input = input.slice(0, -1)
        else if (input === ':') input = '::'
    }

    const halves = input.split('::')
    if (halves.length > 2) return undefined
    const parseGroups = (text: string): number[] | undefined => {
        if (text === '') return []
        const groups: number[] = []
        for (const group of text.split(':')) {
            if (!/^[0-9a-f]{1,4}$/i.test(group)) return undefined
            groups.push(Number.parseInt(group, 16))
        }
        return groups
    }
    const left = parseGroups(halves[0] ?? '')
    const right = halves.length === 2 ? parseGroups(halves[1] ?? '') : []
    if (left === undefined || right === undefined) return undefined
    const embeddedGroups = embedded
        ? [
              ((embedded[0] ?? 0) << 8) | (embedded[1] ?? 0),
              ((embedded[2] ?? 0) << 8) | (embedded[3] ?? 0)
          ]
        : []
    const present = left.length + right.length + embeddedGroups.length
    let groups: number[]
    if (halves.length === 2) {
        if (present > 7) return undefined
        groups = [
            ...left,
            ...Array.from({ length: 8 - present }, () => 0),
            ...right,
            ...embeddedGroups
        ]
    } else {
        if (present !== 8) return undefined
        groups = [...left, ...embeddedGroups]
    }
    const bytes: number[] = []
    for (const group of groups) bytes.push((group >> 8) & 0xff, group & 0xff)
    return bytes
}

const isPrivateIpv6 = (bytes: readonly number[]): boolean => {
    if (bytes.length !== 16) return true
    const byte = (index: number): number => bytes[index] ?? 0
    const embeddedIpv4 = (): readonly number[] => bytes.slice(12)
    // IPv4-mapped ::ffff:a.b.c.d and NAT64 64:ff9b::a.b.c.d reach the
    // embedded IPv4 address, so classify that address. The local-use NAT64
    // prefix 64:ff9b:1::/48 is never a public destination.
    if (
        bytes.slice(0, 10).every((value) => value === 0) &&
        byte(10) === 0xff &&
        byte(11) === 0xff
    ) {
        return isPrivateIpv4(embeddedIpv4())
    }
    if (byte(0) === 0x00 && byte(1) === 0x64 && byte(2) === 0xff && byte(3) === 0x9b) {
        if (byte(4) === 0 && byte(5) === 1) return true
        if (bytes.slice(4, 12).every((value) => value === 0)) {
            return isPrivateIpv4(embeddedIpv4())
        }
        return true
    }
    // 6to4 2002::/16 embeds the IPv4 relay endpoint in bits 16-48.
    if (byte(0) === 0x20 && byte(1) === 0x02) {
        return isPrivateIpv4(bytes.slice(2, 6))
    }
    // Global unicast is 2000::/3. Everything outside it that reaches this
    // point is unspecified, loopback, unique-local, link-local, multicast
    // or otherwise reserved.
    if ((byte(0) & 0xe0) !== 0x20) return true
    // Special-purpose ranges inside global unicast: IETF protocol
    // assignments 2001::/23 (Teredo, benchmarking, ORCHID and friends),
    // documentation 2001:db8::/32 and 3fff::/20.
    if (byte(0) === 0x20 && byte(1) === 0x01 && byte(2) < 0x02) return true
    if (byte(0) === 0x20 && byte(1) === 0x01 && byte(2) === 0x0d && byte(3) === 0xb8) return true
    if (byte(0) === 0x3f && byte(1) === 0xff && byte(2) < 0x10) return true
    // ISATAP interface identifiers embed an IPv4 address in the last 32 bits.
    if (byte(8) === 0 && byte(9) === 0 && byte(10) === 0x5e && byte(11) === 0xfe) {
        return isPrivateIpv4(embeddedIpv4())
    }
    return false
}

/**
 * Whether an IP address literal (a DNS answer or a URL host) is private,
 * reserved or otherwise not a public unicast destination. Malformed IP
 * spellings fail closed.
 */
export const isPrivateIpAddress = (address: string): boolean => {
    const value = normalizeHost(address)
    if (value.includes(':')) {
        const bytes = parseIpv6(value)
        return bytes === undefined ? true : isPrivateIpv6(bytes)
    }
    const ipv4 = parseIpv4(value)
    return ipv4 === undefined ? true : isPrivateIpv4(ipv4)
}

/** Whether a string is an IP literal in any spelling the guard recognizes. */
export const isIpLiteral = (host: string): boolean => {
    const value = normalizeHost(host)
    return value.includes(':') ? parseIpv6(value) !== undefined : parseIpv4(value) !== undefined
}

/** Block loopback, link-local, private, metadata and reserved IP literals. */
export const isPrivateHost = (host: string): boolean => {
    const value = normalizeHost(host)
    if (value === 'localhost' || value.endsWith('.localhost')) return true
    if (/\.(local|internal|invalid)$/.test(value)) return true
    // Anything spelled like an IP literal fails closed, even when the
    // spelling is malformed and no parser recognizes it.
    if (value.includes(':') || isIpLiteral(value)) return isPrivateIpAddress(value)
    return false
}

/** Validate a caller-provided URL before any request or file access. */
export const assertSafeHttpUrl = (value: string, options: UrlGuardOptions = {}): URL => {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new UrlGuardError(`Unsupported URL protocol: ${parsed.protocol}`)
    }
    if (options.requireHttps && parsed.protocol !== 'https:') {
        throw new UrlGuardError(`HTTPS is required for ${parsed.hostname}`)
    }
    if (parsed.username || parsed.password) {
        throw new UrlGuardError('Credentials in URLs are not allowed')
    }
    if (!options.allowPrivateHosts && isPrivateHost(parsed.hostname)) {
        throw new UrlGuardError(`Private or reserved host is not allowed: ${parsed.hostname}`)
    }
    if (
        options.allowedHosts?.length &&
        !isAllowedInstagramHost(parsed.hostname, options.allowedHosts)
    ) {
        throw new UrlGuardError(`Host is not allowed: ${parsed.hostname}`)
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
