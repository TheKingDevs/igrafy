import type { CookieScope } from '@domain/types/session.js'

export type { CookieScope } from '@domain/types/session.js'

const normalizeDomain = (value: string): string =>
    value.trim().toLowerCase().replace(/^\.+/, '').replace(/\.$/, '')

const domainMatches = (host: string, domain: string): boolean =>
    host === domain || host.endsWith(`.${domain}`)

const defaultCookiePath = (pathname: string): string => {
    if (!pathname.startsWith('/')) return '/'
    const lastSlash = pathname.lastIndexOf('/')
    return lastSlash <= 0 ? '/' : pathname.slice(0, lastSlash)
}

const pathMatches = (pathname: string, scopePath: string): boolean => {
    if (pathname === scopePath) return true
    if (!pathname.startsWith(scopePath)) return false
    return scopePath.endsWith('/') || pathname.charAt(scopePath.length) === '/'
}

/** Whether a scoped cookie may be sent to `url` at `nowMs`. */
export const cookieScopeMatches = (
    scope: CookieScope | undefined,
    url: URL,
    nowMs = Date.now()
): boolean => {
    // Cookies restored from older session files have no scope metadata.
    // They were issued for the platform session, so keep sending them to
    // platform hosts instead of breaking a restored login.
    if (!scope) return true
    if (scope.expiresAt !== undefined && scope.expiresAt <= nowMs) return false
    if (scope.secure && url.protocol !== 'https:') return false
    if (scope.domain) {
        const host = normalizeDomain(url.hostname)
        const domain = normalizeDomain(scope.domain)
        if (scope.hostOnly ? host !== domain : !domainMatches(host, domain)) return false
    }
    if (scope.path && !pathMatches(url.pathname || '/', scope.path)) return false
    return true
}

/**
 * Build a `Cookie` header containing only cookies whose recorded scope
 * matches `url`. Expired scoped cookies are omitted; the caller that owns
 * the jar may delete them when it next parses a response.
 */
export const scopedCookieHeader = (
    cookies: Readonly<Record<string, string>>,
    scopes: Readonly<Record<string, CookieScope>> | undefined,
    url: string | URL,
    nowMs = Date.now()
): string | undefined => {
    const parsed = typeof url === 'string' ? new URL(url) : url
    const value = Object.entries(cookies)
        .filter(
            ([name, cookie]) => Boolean(cookie) && cookieScopeMatches(scopes?.[name], parsed, nowMs)
        )
        .map(([name, cookie]) => `${name}=${cookie}`)
        .join('; ')
    return value || undefined
}

export interface ParsedSetCookie {
    readonly name: string
    readonly value: string
    readonly scope: CookieScope
    readonly deleted: boolean
}

/**
 * Parse one `Set-Cookie` value with its scope attributes.
 *
 * A `Domain` attribute that does not domain-match the response host is
 * rejected, so a response cannot plant a cookie for a sibling surface it
 * does not belong to. Without `Domain`, the cookie is host-only; without
 * `Path`, the default path is the response URL's directory.
 */
export const parseSetCookie = (
    header: string,
    responseUrl: string | URL
): ParsedSetCookie | undefined => {
    const parts = header.split(';')
    const pair = parts[0] ?? ''
    const separator = pair.indexOf('=')
    if (separator < 1) return undefined
    const name = pair.slice(0, separator).trim()
    const value = pair.slice(separator + 1).trim()
    if (!name) return undefined

    const url = typeof responseUrl === 'string' ? new URL(responseUrl) : responseUrl
    const host = normalizeDomain(url.hostname)
    let domain = host
    let hostOnly = true
    let path = defaultCookiePath(url.pathname || '/')
    let secure = false
    let expiresAt: number | undefined
    let deleted = !value || value === 'deleted'

    for (const part of parts.slice(1)) {
        const attributeSeparator = part.indexOf('=')
        const attribute = (attributeSeparator < 0 ? part : part.slice(0, attributeSeparator))
            .trim()
            .toLowerCase()
        const attributeValue =
            attributeSeparator < 0 ? '' : part.slice(attributeSeparator + 1).trim()
        if (attribute === 'domain' && attributeValue) {
            const candidate = normalizeDomain(attributeValue)
            if (!candidate || !domainMatches(host, candidate)) return undefined
            domain = candidate
            hostOnly = false
        } else if (attribute === 'path' && attributeValue.startsWith('/')) {
            path = attributeValue
        } else if (attribute === 'secure') {
            secure = true
        } else if (attribute === 'max-age') {
            const seconds = Number(attributeValue)
            if (Number.isFinite(seconds)) {
                expiresAt = Date.now() + seconds * 1000
                if (seconds <= 0) deleted = true
            }
        } else if (attribute === 'expires') {
            const parsed = Date.parse(attributeValue)
            if (Number.isFinite(parsed)) {
                expiresAt = parsed
                if (parsed <= Date.now()) deleted = true
            }
        }
    }

    return {
        name,
        value,
        deleted,
        scope: {
            domain,
            path,
            ...(secure ? { secure: true } : {}),
            ...(expiresAt !== undefined ? { expiresAt } : {}),
            ...(hostOnly ? { hostOnly: true } : {})
        }
    }
}

/**
 * Apply every `Set-Cookie` from a response to a cookie jar, recording the
 * scope of each cookie so later requests only present it to matching
 * hosts. Returns the names that changed (set or deleted).
 */
export const applySetCookies = (
    cookies: Record<string, string>,
    scopes: Record<string, CookieScope>,
    response: Response,
    responseUrl: string | URL
): string[] => {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] }
    let values = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : []
    if (!values.length) {
        const fallback = response.headers.get('set-cookie')
        values = fallback ? [fallback] : []
    }
    const changed: string[] = []
    for (const value of values) {
        const parsed = parseSetCookie(value, responseUrl)
        if (!parsed) continue
        if (parsed.deleted) {
            delete cookies[parsed.name]
            delete scopes[parsed.name]
        } else {
            cookies[parsed.name] = parsed.value
            scopes[parsed.name] = parsed.scope
        }
        changed.push(parsed.name)
    }
    return changed
}
