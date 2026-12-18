import type { DeviceSettings } from './device.js'
import type { CookieScope, SessionUuids } from './session.js'

/**
 * Pure session/request data shared by the HTTP layer and the coordinators.
 *
 * This is the data half of the former `RequestContext`: identity, device,
 * locale and cookies. Transport concerns (`fetchImpl`, `logger`,
 * `requestTimeout`, `lastJson`, ...) stay on `RequestContext` in
 * `infra/http`, which extends this interface, so coordinators that only
 * need session data can depend on the domain type instead of the adapter.
 */
export interface SessionContext {
    domain: string
    locale: string
    country: string
    countryCode: number
    timezoneOffset: number
    userAgent: string
    device: DeviceSettings
    uuids: SessionUuids
    cookies: Record<string, string>
    cookieScopes?: Record<string, CookieScope>
    token: string
    userId?: string
    authorization?: string
    authorizationData?: Record<string, unknown>
    mid?: string
    /** Signed device identity sent as `X-Meta-Usdid` once USDID is registered. */
    usdidHeader?: string
    /** Unix seconds when `usdidHeader` expires; expired values are never sent. */
    usdidHeaderExpiresAt?: number
    igURur?: string
    igWwwClaim?: string
}
