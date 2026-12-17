import type { SessionContext } from '@domain/types/session-context.js'
import type { HttpClientPort } from '@application/ports/http-client.js'
import type { Logger } from '@application/ports/logger.js'
import {
    normalizeRequestOptions,
    type PrivateRequestOptions
} from '@application/ports/private-api.js'
import { isRecord } from '@utils/record.js'
import { ClientJSONDecodeError, errorFromResponse, InstagramError } from '@domain/errors.js'
import { idList, parseAuthorizationHeader, signedBody, sleep } from '@shared/utils.js'
import type { IGLoginPacingOptions } from '@domain/types/client.js'
import {
    IG_ANDROID_REGION_HINT,
    IG_ANDROID_SHBID,
    IG_ANDROID_SHBTS,
    IG_API_CONSTANTS
} from '@infra/config/constants.js'
import { redactThrottleContext, throttleDelayMs, type ThrottleRetryOptions } from '@core/retry.js'
import {
    assertSafeHttpUrl,
    isAllowedInstagramHost,
    redactUrl,
    sanitizeRecord,
    UrlGuardError
} from '@shared/url-guard.js'
import { instagramOrigin } from '@shared/instagram-links.js'
import { fetchWithValidatedRedirects } from './pinned-fetch.js'
import { parseSetCookie, scopedCookieHeader } from './cookie-scope.js'

export type { SessionContext } from '@domain/types/session-context.js'

/**
 * Default post-response threshold for login (`login: true`) pacing.
 *
 * When the previous response finished less than this long ago, the next
 * login request waits a random delay from `delayRange` (default
 * 750-3750ms) instead of firing immediately after the response.
 * Configurable through `IGClientOptions.loginRequestIntervalMs`;
 * `0` disables login pacing.
 */
export const DEFAULT_LOGIN_REQUEST_INTERVAL_MS = 1000

/** Default random login/post-login pacing range, in seconds. */
export const DEFAULT_LOGIN_PACING_DELAY_RANGE: readonly [number, number] = [0.75, 3.75]

/** Default random post-login warm-up pacing range, in seconds. */
export const DEFAULT_POST_LOGIN_DELAY_RANGE: readonly [number, number] =
    DEFAULT_LOGIN_PACING_DELAY_RANGE

/** Random pacing delay in milliseconds for a range expressed in seconds. */
export const randomPacingDelayMs = (
    range: readonly [number, number],
    random: () => number = Math.random
): number => {
    const min = Math.min(range[0], range[1])
    const max = Math.max(range[0], range[1])
    const unit = Math.min(1, Math.max(0, random()))
    return Math.max(0, Math.round((min + unit * (max - min)) * 1000))
}

/** Wait one random pacing delay using the context's injectable sleep/random. */
export const waitPacingDelay = async (
    context: Pick<RequestContext, 'loginPacing'>,
    range: readonly [number, number] | undefined
): Promise<number> => {
    if (!range) return 0
    const delayMs = randomPacingDelayMs(range, context.loginPacing?.random)
    if (delayMs > 0) await (context.loginPacing?.sleep ?? sleep)(delayMs)
    return delayMs
}

/**
 * Request context for the private HTTP adapter.
 *
 * The session data half lives in the domain as {@link SessionContext}; this
 * interface only adds the transport concerns (fetch implementation, logger,
 * timeouts, last-response bookkeeping). Kept in `infra/http` for
 * compatibility: existing imports of `RequestContext` from here keep working.
 */
export interface RequestContext extends SessionContext {
    logger: Logger
    fetchImpl: HttpClientPort
    /** Optional low-level event sink; payloads are sanitized by the emitter. */
    emit?: (event: string, payload: unknown) => void
    proxyAgent?: unknown
    /** Explicit proxy URL resolved for the built-in transports, when set. */
    proxyUrl?: string
    delayRange?: readonly [number, number]
    /** Random delay range in seconds before the post-login warm-up. */
    postLoginDelayRange?: readonly [number, number]
    /** Injectable pacing clock/random/sleep. */
    loginPacing?: IGLoginPacingOptions
    requestTimeout: number
    /** Private idempotent retry budget. */
    retries: number
    /** Public web retry budget; falls back to `retries` when unset. */
    publicRetries?: number
    /** Session-level retry policy honored by the private transport. */
    sessionRetry?: {
        readonly total?: number
        readonly backoffFactor?: number
        readonly statuses?: readonly number[]
    }
    /**
     * Post-response threshold for login pacing; defaults to 1000ms
     * (see {@link DEFAULT_LOGIN_REQUEST_INTERVAL_MS}). `0` disables it.
     */
    loginRequestIntervalMs?: number
    /** IANA timezone name sent as `device_timezone_name` where the API asks for it. */
    timezoneName?: string
    /** Whether push notifications are reported as disabled to the API. */
    pushDisabled?: boolean
    /** User agent for public web requests; falls back to `userAgent`. */
    publicUserAgent?: string
    /** User agent for public GraphQL requests; falls back to `publicUserAgent`. */
    publicGraphqlUserAgent?: string
    /** Opt-in throttle retry policy for credential-sending login requests. */
    loginThrottleRetry?: ThrottleRetryOptions
    /** When true, raw_request/raw_response include bodies. */
    captureHttpBodies?: boolean
    /** When true, bodies are captured without redaction. Exposes sensitive data. */
    rawHttpCapture?: boolean
    navChain?: string
    lastJson: Record<string, unknown>
    lastResponse?: Response
    lastHeaders?: Headers
    onSessionChanged?: () => void
}

/** Adapter for Instagram's signed private REST API. */
export class PrivateApi {
    private lastResponseFinishedAt = 0

    public constructor(public readonly context: RequestContext) {}

    /**
     * Drop the retained last response body/headers. The transport keeps the
     * most recent JSON in `context.lastJson` for flows that read it (for
     * example challenge/TOTP payloads); call `clearLastResponse()` after
     * consuming such a payload so secrets do not linger in memory.
     */
    public clearLastResponse(): void {
        this.context.lastJson = {}
        this.context.lastResponse = undefined
        this.context.lastHeaders = undefined
    }

    private baseHeaders(): Record<string, string> {
        const ctx = this.context
        const locale = ctx.locale.replace('-', '_')
        const acceptLanguage = ['en-US']
        const lang = locale.replace('_', '-')
        if (lang && !acceptLanguage.includes(lang)) acceptLanguage.unshift(lang)

        const headers: Record<string, string> = {
            'X-IG-App-Locale': locale,
            'X-IG-Device-Locale': locale,
            'X-IG-Mapped-Locale': locale,
            'X-Pigeon-Session-Id': ctx.uuids.traySessionId,
            'X-Pigeon-Rawclienttime': String(Date.now()),
            'X-IG-Bandwidth-Speed-KBPS': '-1.000',
            'X-IG-Bandwidth-TotalBytes-B': '0',
            'X-IG-Bandwidth-TotalTime-MS': '0',
            'X-IG-App-Startup-Country': ctx.country.toUpperCase(),
            'X-Bloks-Version-Id': ctx.device.bloksVersioningId,
            'X-IG-WWW-Claim': '0',
            'X-Bloks-Is-Layout-RTL': 'false',
            'X-Bloks-Is-Panorama-Enabled': 'true',
            'X-IG-Device-ID': ctx.uuids.uuid,
            'X-IG-Family-Device-ID': ctx.uuids.phoneId,
            'X-IG-Android-ID': ctx.uuids.androidDeviceId,
            'X-IG-Timezone-Offset': String(ctx.timezoneOffset),
            'x-fb-connection-type': 'WIFI',
            'X-IG-Connection-Type': 'WIFI',
            'X-IG-Capabilities': IG_API_CONSTANTS.capabilities,
            'X-IG-App-ID': IG_API_CONSTANTS.appId,
            Priority: 'u=3',
            'User-Agent': ctx.userAgent,
            'Accept-Language': acceptLanguage.join(', '),
            'X-MID': ctx.mid ?? '',
            'X-FB-HTTP-Engine': 'Tigon/MNS/TCP',
            'X-Tigon-Is-Retry': 'False',
            'X-Zero-Balance': 'INIT',
            'X-Zero-Eh': '',
            'X-Zero-State': 'unknown',
            'Zero-HTTP-Network-Interface': 'wifi',
            Connection: 'keep-alive',
            'X-FB-Client-IP': 'True',
            'X-FB-Server-Cluster': 'True',
            'IG-INTENDED-USER-ID': ctx.userId ?? '0',
            'X-IG-Nav-Chain': ctx.navChain ?? IG_API_CONSTANTS.defaultNavChain,
            'Accept-Encoding': 'gzip, deflate'
        }

        if (ctx.usdidHeader && !isExpiredUsdidHeader(ctx.usdidHeader, ctx.usdidHeaderExpiresAt)) {
            headers['X-Meta-Usdid'] = ctx.usdidHeader
        }

        if (ctx.userId) {
            // Region/claim hints belong to an authenticated identity: never
            // echo values retained from an earlier identity before login.
            if (ctx.igURur) headers['IG-U-RUR'] = unquoteHeaderValue(ctx.igURur)
            if (ctx.igWwwClaim) headers['X-IG-WWW-Claim'] = ctx.igWwwClaim
            const nextYear = Math.floor(Date.now() / 1000) + 31_536_000
            headers['IG-U-DS-USER-ID'] = ctx.userId
            headers['IG-U-IG-DIRECT-REGION-HINT'] =
                `LLA,${ctx.userId},${nextYear}:${IG_ANDROID_REGION_HINT}`
            headers['IG-U-SHBID'] = `12695,${ctx.userId},${nextYear}:${IG_ANDROID_SHBID}`
            headers['IG-U-SHBTS'] =
                `${Math.floor(Date.now() / 1000)},${ctx.userId},${nextYear}:${IG_ANDROID_SHBTS}`
        }
        return headers
    }

    /** Full private headers; credentials are only attached to platform origins. */
    public headers(url: string): Record<string, string> {
        const ctx = this.context
        const parsed = new URL(url)
        const headers: Record<string, string> = {
            ...this.baseHeaders(),
            Host: parsed.host
        }
        delete headers.Cookie
        if (!isAllowedInstagramHost(parsed.hostname, [ctx.domain])) {
            ctx.logger?.warn('Dropped credentials for non-platform URL', { url: redactUrl(url) })
            return headers
        }
        const cookieHeader = scopedCookieHeader(ctx.cookies, ctx.cookieScopes, parsed)
        if (cookieHeader) headers.Cookie = cookieHeader
        if (ctx.authorization && !headers.Authorization && !headers.authorization) {
            headers.Authorization = ctx.authorization
        }
        return headers
    }

    private parseCookies(response: Response, responseUrl?: string): void {
        const headers = response.headers as Headers & { getSetCookie?: () => string[] }
        let values = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : []
        if (!values.length) {
            const fallback = response.headers.get('set-cookie')
            values = fallback ? [fallback] : []
        }
        const url = responseUrl || response.url || `${instagramOrigin(this.context.domain)}/`
        this.context.cookieScopes ??= {}
        for (const value of values) {
            const parsed = parseSetCookie(value, url)
            if (!parsed) continue
            if (parsed.deleted) {
                delete this.context.cookies[parsed.name]
                delete this.context.cookieScopes[parsed.name]
            } else {
                this.context.cookies[parsed.name] = parsed.value
                this.context.cookieScopes[parsed.name] = parsed.scope
            }
        }
        this.context.token = this.context.cookies.csrftoken ?? this.context.token
    }

    private static endpointPath(endpoint: string): string {
        let path = endpoint
        if (!path.startsWith('/')) path = `/v1/${path}`
        if (path === '/challenge/') path = '/v1/challenge/'
        return path
    }

    private static withParams(url: string, params?: Record<string, string>): string {
        if (!params || !Object.keys(params).length) return url
        const query = new URLSearchParams(params).toString()
        return `${url}${url.includes('?') ? '&' : '?'}${query}`
    }

    /** Execute a signed/unsigned request against Instagram's private API. */
    public request(
        endpoint: string,
        options?: PrivateRequestOptions
    ): Promise<Record<string, unknown>>
    public request(
        endpoint: string,
        data: Record<string, unknown>,
        options?: Omit<PrivateRequestOptions, 'data'>
    ): Promise<Record<string, unknown>>
    public async request(
        endpoint: string,
        optionsOrData: PrivateRequestOptions | Record<string, unknown> = {},
        extra: PrivateRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const options = normalizeRequestOptions(optionsOrData, extra)
        const ctx = this.context
        // A cookie-only (or authorization-only) session is authenticated
        // even before a user id is known; only a session with no credential
        // at all is rejected here.
        if (!options.login && !ctx.userId && !ctx.cookies.sessionid && !ctx.authorization) {
            throw new InstagramError(
                'Authentication required: call `await client.login(...)` first'
            )
        }

        const domain = options.domain ?? ctx.domain ?? IG_API_CONSTANTS.apiDomain
        if (!isAllowedInstagramHost(domain, [ctx.domain])) {
            throw new TypeError(`Domain is not allowed: ${domain}`)
        }
        const url =
            options.url ?? `${instagramOrigin(domain)}/api${PrivateApi.endpointPath(endpoint)}`
        assertSafeHttpUrl(url, { allowedHosts: [ctx.domain, domain], requireHttps: true })

        const params = options.params
            ? Object.fromEntries(
                  Object.entries(options.params)
                      .filter(([, value]) => value !== undefined && value !== null)
                      .map(([key, value]) => [key, String(value)])
              )
            : undefined
        const requestUrl = PrivateApi.withParams(url, params)

        let body: BodyInit | undefined = options.body
        // An empty data object carries no payload: it must not force POST,
        // otherwise bare reads such as `request('direct_v2/inbox/')` become
        // POSTs and lose the idempotent retry budget.
        const hasData = options.data !== undefined && Object.keys(options.data).length > 0
        const method = options.method ?? (body || hasData ? 'POST' : 'GET')
        if (method === 'POST' && options.data && body === undefined) {
            const raw = JSON.stringify(options.data)
            body = options.signed === false ? formBody(options.data) : signedBody(raw)
            if (options.signed !== false && options.extraSig?.length) {
                body += `&${options.extraSig.join('&')}`
            }
        }

        const bodyBytes =
            typeof body === 'string'
                ? body.length
                : body instanceof Uint8Array
                  ? body.byteLength
                  : 0

        // Login endpoints have side effects and must not be replayed by the
        // transport retry budget; callers own retry decisions for those flows.
        const retries = options.login ? 0 : ctx.retries
        const credentialSend =
            endpoint.includes('send_login_request') || endpoint === 'accounts/login/'
        const throttle: ThrottleRetryOptions | undefined =
            options.login && credentialSend && options.throttleRetry !== false
                ? (options.throttleRetry ?? ctx.loginThrottleRetry)
                : undefined
        const maxThrottleAttempts = Math.max(1, throttle?.maxAttempts ?? 1)
        let throttleAttempts = 0
        let attempt = 0
        const now = (): number => ctx.loginPacing?.now?.() ?? Date.now()
        for (;;) {
            if (options.login) {
                const interval = ctx.loginRequestIntervalMs ?? DEFAULT_LOGIN_REQUEST_INTERVAL_MS
                const elapsed = now() - this.lastResponseFinishedAt
                if (interval > 0 && this.lastResponseFinishedAt && elapsed < interval) {
                    await waitPacingDelay(ctx, ctx.delayRange ?? DEFAULT_LOGIN_PACING_DELAY_RANGE)
                }
            } else if (ctx.delayRange && attempt > 0) {
                // `delayRange` is not retry-only: it also paces login and
                // post-login requests. Login retries use the post-response
                // rule above, so they are not delayed twice here.
                await waitPacingDelay(ctx, ctx.delayRange)
            }

            // Headers are rebuilt per attempt so cookies, raw client time
            // and device-identity expiry reflect the moment of sending,
            // after any pacing/retry delay.
            const headers: Record<string, string> = {
                ...this.headers(url),
                ...(sanitizeRecord(options.headers ?? {}) as Record<string, string>)
            }
            if (method === 'POST' && options.data && options.body === undefined) {
                headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
            }
            // `requestTimeout` is a per-attempt abort deadline, created
            // after pacing so a delay or an earlier attempt cannot consume
            // this attempt's budget. It is combined with the caller's
            // signal so either one can cancel the fetch.
            const timeoutSignal =
                ctx.requestTimeout > 0 ? AbortSignal.timeout(ctx.requestTimeout) : undefined
            const init: RequestInit = {
                method,
                headers,
                body,
                redirect: 'manual',
                signal: combineAbortSignals(options.signal, timeoutSignal)
            }
            if (ctx.proxyAgent)
                (init as RequestInit & { dispatcher?: unknown }).dispatcher = ctx.proxyAgent

            let response: Response
            const currentAttempt = attempt
            const startedAt = now()
            ctx.emit?.('raw_request', {
                method,
                url: redactUrl(requestUrl),
                endpoint,
                attempt: currentAttempt,
                hasBody: body !== undefined,
                bodyBytes,
                ...(ctx.captureHttpBodies
                    ? { body: captureRequestBody(body, ctx.rawHttpCapture === true) }
                    : {})
            })
            try {
                // Redirects are followed manually so every hop is checked
                // against the platform allowlist before credentials or a
                // signed body can be resent to it.
                response = await fetchWithValidatedRedirects(ctx.fetchImpl, requestUrl, init, {
                    maxRedirects: 5,
                    preserveCredentialsOnRedirect: true,
                    validateUrl: (next) => {
                        assertSafeHttpUrl(next.toString(), {
                            allowedHosts: [ctx.domain, domain],
                            requireHttps: true
                        })
                    },
                    onRedirectResponse: (intermediate, intermediateUrl) =>
                        this.parseCookies(intermediate, intermediateUrl.toString())
                })
            } catch (error) {
                this.lastResponseFinishedAt = now()
                // Policy rejections (allowlist, private DNS) are not
                // transient; only idempotent requests may be replayed
                // after a network failure.
                if (error instanceof UrlGuardError) throw error
                if (isIdempotentMethod(method) && attempt++ < retries) continue
                throw error
            }
            ctx.lastResponse = response
            ctx.lastHeaders = response.headers
            this.parseCookies(response, response.url || requestUrl)
            let text: string
            try {
                text = await response.text()
            } catch (error) {
                this.lastResponseFinishedAt = now()
                throw error
            }
            let json: Record<string, unknown> = {}
            if (text) {
                try {
                    const parsed: unknown = JSON.parse(text)
                    if (!isRecord(parsed)) throw new Error('response is not a JSON object')
                    json = parsed
                } catch {
                    if (!response.ok) {
                        json = { message: text.slice(0, 512) }
                    } else {
                        // A 200 with a non-JSON body (HTML interstitial,
                        // truncated payload) is a decode failure, never an
                        // empty success object callers would trust.
                        this.lastResponseFinishedAt = now()
                        throw new ClientJSONDecodeError(
                            'Private API returned a non-JSON success response',
                            { message: text.slice(0, 512) },
                            response.status,
                            response
                        )
                    }
                }
            }
            ctx.lastJson = json
            ctx.emit?.('raw_response', {
                method,
                url: redactUrl(requestUrl),
                endpoint,
                status: response.status,
                ok: response.ok,
                durationMs: now() - startedAt,
                attempt: currentAttempt,
                ...(ctx.captureHttpBodies
                    ? {
                          response: ctx.rawHttpCapture === true ? json : redactCapturedValue(json)
                      }
                    : {})
            })
            ctx.logger.debug('private api request', {
                method,
                url: redactUrl(requestUrl),
                status: response.status
            })

            const igMid = response.headers.get('ig-set-x-mid')
            if (igMid) ctx.mid = igMid
            const igURur = response.headers.get('ig-set-ig-u-rur')
            if (igURur) ctx.igURur = unquoteHeaderValue(igURur)
            const igWwwClaim =
                response.headers.get('ig-set-www-claim') ??
                response.headers.get('x-ig-set-www-claim')
            if (igWwwClaim) ctx.igWwwClaim = igWwwClaim
            const authorizationHeader = response.headers.get('ig-set-authorization')
            if (authorizationHeader) {
                const parsed = parseAuthorizationHeader(authorizationHeader)
                if (parsed) ctx.authorizationData = { ...ctx.authorizationData, ...parsed }
                ctx.authorization = authorizationHeader
            }
            ctx.onSessionChanged?.()
            this.lastResponseFinishedAt = now()

            if (!response.ok) {
                if (
                    response.status === 429 &&
                    throttle &&
                    throttleAttempts + 1 < maxThrottleAttempts
                ) {
                    const retryAfter = response.headers.get('retry-after')
                    const delayMs = throttleDelayMs(throttleAttempts + 1, throttle, retryAfter)
                    throttleAttempts += 1
                    ctx.logger.warn(
                        'Login throttled; retrying with bounded backoff',
                        redactThrottleContext({
                            status: response.status,
                            endpoint,
                            attempt: throttleAttempts,
                            delayMs,
                            retryAfter
                        })
                    )
                    await (throttle.delay ?? sleep)(delayMs)
                    continue
                }
                // Idempotent requests may be retried on 429/5xx with bounded
                // backoff honoring `Retry-After`. POSTs with side effects are
                // never replayed here (login keeps its own throttle rule
                // above); 401/403 are never retried.
                const retryStatuses = ctx.sessionRetry?.statuses ?? [429, 500, 502, 503, 504]
                const retryBudget = Math.min(retries, ctx.sessionRetry?.total ?? retries)
                if (
                    isIdempotentMethod(method) &&
                    retryStatuses.includes(response.status) &&
                    attempt < retryBudget
                ) {
                    attempt += 1
                    const delayMs = throttleDelayMs(
                        attempt,
                        {
                            baseDelayMs: 500 * (ctx.sessionRetry?.backoffFactor ?? 1),
                            maxDelayMs: 10_000
                        },
                        response.headers.get('retry-after')
                    )
                    ctx.logger.debug('private api retrying idempotent request', {
                        method,
                        url: redactUrl(requestUrl),
                        status: response.status,
                        attempt,
                        delayMs
                    })
                    await sleep(delayMs)
                    continue
                }
                throw errorFromResponse(response.status, json, response)
            }

            if (json.status === 'fail' || json.error_title) {
                throw errorFromResponse(response.status, json, response)
            }
            return json
        }
    }

    /** Normalize ids into the JSON-encoded arrays Instagram expects. */
    public static jsonIds(ids: string | number | bigint | Array<string | number | bigint>): string {
        return JSON.stringify(idList(ids))
    }
}

/** Form-encode unsigned private API data, matching Instagram's mobile clients. */
const formBody = (data: Record<string, unknown>): string => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(data)) {
        if (value === undefined || value === null) continue
        params.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    }
    return params.toString()
}

/** Exact keys whose captured values are always redacted. */
const SENSITIVE_CAPTURE_KEYS = new Set([
    'password',
    'enc_password',
    'sessionid',
    'session_id',
    'csrftoken',
    'csrf_token',
    'authorization',
    'access_token',
    'refresh_token',
    'token',
    'cookie',
    'cookies',
    'headers',
    'verification_code',
    'code',
    'two_factor_identifier',
    'backup_codes',
    'totp_seed',
    'device_secret',
    'attestation',
    'login_nonce',
    'challenge',
    'usdid',
    'usdid_private_key',
    'caa_aac'
])

/** Key prefixes that always denote sensitive material (lowercase). */
const SENSITIVE_CAPTURE_PREFIXES = ['fbns', 'usdid', 'caa']

/** Key suffixes that always denote sensitive material (lowercase). */
const SENSITIVE_CAPTURE_SUFFIXES = ['_secret', '_code', '_token', '_password', '_session']

/**
 * Whether a captured key holds sensitive material: an exact match, a
 * sensitive prefix (`fbns*`, `usdid*`, `caa*`), or a sensitive suffix
 * (`*secret`, `*code`, `*token`, `*password`, `*session`). Matching is
 * deliberately conservative — a redacted non-secret is harmless, a leaked
 * secret is not.
 */
const isSensitiveCaptureKey = (key: string): boolean => {
    const normalized = key.toLowerCase()
    if (SENSITIVE_CAPTURE_KEYS.has(normalized)) return true
    if (SENSITIVE_CAPTURE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true
    return SENSITIVE_CAPTURE_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
}

const redactCapturedValue = (value: unknown, depth = 0): unknown => {
    if (depth > 6) return '[truncated]'
    if (Array.isArray(value)) {
        return value.slice(0, 20).map((item) => redactCapturedValue(item, depth + 1))
    }
    if (isRecord(value)) {
        const out: Record<string, unknown> = {}
        for (const [key, item] of Object.entries(value).slice(0, 60)) {
            if (isSensitiveCaptureKey(key)) {
                out[key] = '[redacted]'
            } else {
                out[key] = redactCapturedValue(item, depth + 1)
            }
        }
        return out
    }
    if (typeof value === 'string' && value.length > 2000) {
        return `${value.slice(0, 2000)}...[truncated]`
    }
    return value
}

const parseCapturedValue = (value: string): unknown => {
    try {
        return JSON.parse(value) as unknown
    } catch {
        return value
    }
}

const captureRequestBody = (body: BodyInit | undefined, raw = false): unknown => {
    if (body === undefined) return undefined
    if (typeof body === 'string') {
        if (body.startsWith('signed_body=')) {
            const encoded = body.slice('signed_body=SIGNATURE.'.length)
            try {
                const parsed = JSON.parse(decodeURIComponent(encoded)) as unknown
                return raw ? parsed : redactCapturedValue(parsed)
            } catch {
                return raw ? body : '[unreadable signed_body]'
            }
        }
        const params = new URLSearchParams(body)
        const out: Record<string, unknown> = {}
        for (const [key, value] of params.entries()) {
            if (!raw && isSensitiveCaptureKey(key)) {
                out[key] = '[redacted]'
                continue
            }
            out[key] = raw ? value : redactCapturedValue(parseCapturedValue(value))
        }
        return out
    }
    if (body instanceof Uint8Array) return `[binary ${body.byteLength} bytes]`
    if (body instanceof URLSearchParams) {
        return captureRequestBody(body.toString(), raw)
    }
    return '[unsupported body]'
}

/** Strip one pair of surrounding quotes from a retained header value. */
const unquoteHeaderValue = (value: string): string => {
    const trimmed = value.trim()
    return trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1)
        : trimmed
}

/**
 * Whether a signed device-identity header is expired. The expiry is read
 * from the retained metadata when present and from the header's own
 * `<id>.<expires>.<signature>` shape otherwise, so a restored expired
 * header is never sent even without metadata.
 */
const isExpiredUsdidHeader = (header: string, expiresAt?: number): boolean => {
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (expiresAt !== undefined && Number.isFinite(expiresAt)) return expiresAt <= nowSeconds
    const embedded = Number(header.split('.')[1])
    return Number.isFinite(embedded) && embedded > 0 && embedded <= nowSeconds
}

/** Combine abort signals so any of them can cancel the request. */
const combineAbortSignals = (
    ...signals: ReadonlyArray<AbortSignal | undefined>
): AbortSignal | undefined => {
    const active = signals.filter((signal): signal is AbortSignal => signal !== undefined)
    if (active.length === 0) return undefined
    if (active.length === 1) return active[0]
    const controller = new AbortController()
    for (const signal of active) {
        if (signal.aborted) {
            controller.abort(signal.reason)
            break
        }
        signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
    }
    return controller.signal
}

/** Only GET/HEAD requests are safe to replay after a failure. */
const isIdempotentMethod = (method: string): boolean => method === 'GET' || method === 'HEAD'
