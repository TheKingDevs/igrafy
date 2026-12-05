import type { DeviceSettings } from '../../domain/types/device.js'
import type { SessionUuids } from '../../domain/types/session.js'
import type { Logger } from '../../application/ports/logger.js'
import {
    normalizeRequestOptions,
    type PrivateRequestOptions
} from '../../application/ports/private-api.js'
import { errorFromResponse, InstagramError } from '../../domain/errors.js'
import {
    idList,
    parseAuthorizationHeader,
    randomDelay,
    signedBody,
    sleep
} from '../../shared/utils.js'
import {
    IG_ANDROID_REGION_HINT,
    IG_ANDROID_SHBID,
    IG_ANDROID_SHBTS,
    IG_API_CONSTANTS
} from '../config/constants.js'
import {
    redactThrottleContext,
    throttleDelayMs,
    type ThrottleRetryOptions
} from '../../core/retry.js'
import {
    assertSafeHttpUrl,
    isAllowedInstagramHost,
    redactUrl,
    sanitizeRecord
} from '../../shared/url-guard.js'
import { instagramOrigin } from '../../shared/instagram-links.js'

export interface RequestContext {
    domain: string
    locale: string
    country: string
    countryCode: number
    timezoneOffset: number
    userAgent: string
    device: DeviceSettings
    uuids: SessionUuids
    cookies: Record<string, string>
    token: string
    userId?: string
    authorization?: string
    authorizationData?: Record<string, unknown>
    mid?: string
    /** Signed device identity sent as `X-Meta-Usdid` once USDID is registered. */
    usdidHeader?: string
    igURur?: string
    igWwwClaim?: string
    logger: Logger
    fetchImpl: typeof fetch
    /** Optional low-level event sink; payloads are sanitized by the emitter. */
    emit?: (event: string, payload: unknown) => void
    proxyAgent?: unknown
    delayRange?: readonly [number, number]
    requestTimeout: number
    retries: number
    /** Minimum spacing between login requests; mirrors the client's small delay. */
    loginRequestIntervalMs?: number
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
    private lastRequestAt = 0

    public constructor(public readonly context: RequestContext) {}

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
            'X-Pigeon-Rawclienttime': String(Math.round(Date.now() / 1000)),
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
            'Sec-Fetch-Site': 'same-origin',
            'Sec-Fetch-Mode': 'cors',
            'Sec-Fetch-Dest': 'empty'
        }

        if (ctx.usdidHeader) headers['X-Meta-Usdid'] = ctx.usdidHeader
        if (ctx.igURur) headers['IG-U-RUR'] = `"${ctx.igURur}"`
        if (ctx.igWwwClaim) headers['X-IG-WWW-Claim'] = ctx.igWwwClaim

        if (ctx.userId) {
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
        const cookieHeader = Object.entries(ctx.cookies)
            .filter(([, value]) => Boolean(value))
            .map(([name, value]) => `${name}=${value}`)
            .join('; ')
        if (cookieHeader) headers.Cookie = cookieHeader
        if (ctx.authorization && !headers.Authorization && !headers.authorization) {
            headers.Authorization = ctx.authorization
        }
        return headers
    }

    private parseCookies(response: Response): void {
        const headers = response.headers as Headers & { getSetCookie?: () => string[] }
        let values = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : []
        if (!values.length) {
            const fallback = response.headers.get('set-cookie')
            values = fallback ? [fallback] : []
        }
        for (const value of values) {
            const pair = value.split(';', 1)[0]
            const separator = pair.indexOf('=')
            if (separator < 1) continue
            const name = pair.slice(0, separator).trim()
            const cookie = pair.slice(separator + 1).trim()
            if (!cookie || cookie === 'deleted' || /expires=Thu, 01 Jan 1970/i.test(value)) {
                delete this.context.cookies[name]
            } else {
                this.context.cookies[name] = cookie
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
        if (!options.login && !ctx.userId) {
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
        const headers: Record<string, string> = {
            ...this.headers(url),
            ...(sanitizeRecord(options.headers ?? {}) as Record<string, string>)
        }

        const params = options.params
            ? Object.fromEntries(
                  Object.entries(options.params)
                      .filter(([, value]) => value !== undefined && value !== null)
                      .map(([key, value]) => [key, String(value)])
              )
            : undefined
        const requestUrl = PrivateApi.withParams(url, params)

        let body: BodyInit | undefined = options.body
        const method = options.method ?? (body || options.data ? 'POST' : 'GET')
        if (method === 'POST' && options.data && body === undefined) {
            headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
            const raw = JSON.stringify(options.data)
            body = options.signed === false ? formBody(options.data) : signedBody(raw)
            if (options.signed !== false && options.extraSig?.length) {
                body += `&${options.extraSig.join('&')}`
            }
        }

        const init: RequestInit = { method, headers, body, signal: options.signal }
        if (ctx.proxyAgent)
            (init as RequestInit & { dispatcher?: unknown }).dispatcher = ctx.proxyAgent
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
        for (;;) {
            if (options.login) {
                const interval = ctx.loginRequestIntervalMs ?? 200
                const elapsed = Date.now() - this.lastRequestAt
                if (this.lastRequestAt && elapsed < interval) await sleep(interval - elapsed)
            }
            if (ctx.delayRange && attempt > 0) await randomDelay(ctx.delayRange)
            if (ctx.requestTimeout > 0) await sleep(ctx.requestTimeout)

            let response: Response
            const currentAttempt = attempt
            const startedAt = Date.now()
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
                this.lastRequestAt = Date.now()
                response = await ctx.fetchImpl(requestUrl, init)
            } catch (error) {
                if (attempt++ < retries) continue
                throw error
            }
            ctx.lastResponse = response
            ctx.lastHeaders = response.headers
            this.parseCookies(response)
            const text = await response.text()
            let json: Record<string, unknown> = {}
            if (text) {
                try {
                    json = JSON.parse(text) as Record<string, unknown>
                } catch {
                    if (!response.ok) json = { message: text.slice(0, 512) }
                }
            }
            ctx.lastJson = json
            ctx.emit?.('raw_response', {
                method,
                url: redactUrl(requestUrl),
                endpoint,
                status: response.status,
                ok: response.ok,
                durationMs: Date.now() - startedAt,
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
            if (igURur) ctx.igURur = igURur
            const igWwwClaim = response.headers.get('ig-set-www-claim')
            if (igWwwClaim) ctx.igWwwClaim = igWwwClaim
            const authorizationHeader = response.headers.get('ig-set-authorization')
            if (authorizationHeader) {
                const parsed = parseAuthorizationHeader(authorizationHeader)
                if (parsed) ctx.authorizationData = { ...ctx.authorizationData, ...parsed }
                ctx.authorization = authorizationHeader
            }
            ctx.onSessionChanged?.()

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
                if ([429, 500, 502, 503, 504].includes(response.status) && attempt++ < retries)
                    continue
                throw errorFromResponse(response.status, json, response)
            }

            if (json.status === 'fail') {
                throw new InstagramError(
                    String(json.message ?? 'Request failed'),
                    json,
                    response.status,
                    response
                )
            }
            if (json.error_title) {
                throw new InstagramError(String(json.error_title), json, response.status, response)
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
    'headers'
])

const redactCapturedValue = (value: unknown, depth = 0): unknown => {
    if (depth > 6) return '[truncated]'
    if (Array.isArray(value)) {
        return value.slice(0, 20).map((item) => redactCapturedValue(item, depth + 1))
    }
    if (isRecord(value)) {
        const out: Record<string, unknown> = {}
        for (const [key, item] of Object.entries(value).slice(0, 60)) {
            if (SENSITIVE_CAPTURE_KEYS.has(key.toLowerCase())) {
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
            if (!raw && SENSITIVE_CAPTURE_KEYS.has(key.toLowerCase())) {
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
