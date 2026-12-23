import type { RequestContext } from './private-api.js'
import { errorFromResponse, InstagramError } from '@domain/errors.js'
import { throttleDelayMs } from '@core/retry.js'
import { sleep } from '@utils/time.js'
import {
    INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
    INSTAGRAM_PUBLIC_GRAPHQL_URL,
    INSTAGRAM_TOP_SEARCH_URL,
    INSTAGRAM_WWW_ORIGIN,
    INSTAGRAM_WWW_URL
} from '@shared/instagram-links.js'
import { asArray, asRecord, compactJson } from '@utils/json.js'
import { assertSafeHttpUrl, safeMerge, sanitizeRecord, UrlGuardError } from '@shared/url-guard.js'
import { fetchWithValidatedRedirects } from './pinned-fetch.js'
import { applySetCookies, scopedCookieHeader, type CookieScope } from './cookie-scope.js'

const GRAPHQL_QUERY_URL = INSTAGRAM_PUBLIC_GRAPHQL_URL
const DOC_ID_GRAPHQL_URL = INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL
const TOP_SEARCH_URL = INSTAGRAM_TOP_SEARCH_URL
const WEB_APP_ID = '936619743392459'
const WEB_ASBD_ID = '129477'
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504])

/** Browser user agent for web surfaces; never the Android app agent. */
export const DEFAULT_WEB_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** Web user agent for a context, ignoring any Android/private agent. */
export const webUserAgent = (context: RequestContext): string => {
    if (context.publicUserAgent) return context.publicUserAgent
    const candidate = context.userAgent ?? ''
    if (candidate && !/instagram|android/i.test(candidate)) return candidate
    return DEFAULT_WEB_USER_AGENT
}

/**
 * Whether replaying a request is safe: idempotent methods always are;
 * a POST only when it carries an idempotency key (`client_context` or
 * `idempotency_key`) the server can deduplicate on.
 */
export const isReplayableRequest = (init: RequestInit): boolean => {
    const method = (init.method ?? 'GET').toUpperCase()
    if (['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS'].includes(method)) return true
    const body = typeof init.body === 'string' ? init.body : ''
    return /(?:^|[&{",\s])(?:client_context|idempotency_key)(?:=|"|\s*:)/.test(body)
}

/** Query-string values accepted by the public request helpers. */
export type PublicQueryValue = string | number | boolean | null | undefined

/** Options for `PublicApi.request`. All fields are optional and readonly. */
export interface PublicRequestOptions {
    readonly method?: 'GET' | 'POST'
    readonly params?: Readonly<Record<string, PublicQueryValue>>
    /** Form fields sent as `application/x-www-form-urlencoded`. */
    readonly data?: Readonly<Record<string, unknown>>
    /** Alias for `data`, also accepting a ready-made `URLSearchParams`. */
    readonly form?: Readonly<Record<string, unknown>> | URLSearchParams
    /** JSON body sent as `application/json`. Takes precedence over `data`/`form`. */
    readonly json?: Readonly<Record<string, unknown>>
    readonly body?: BodyInit
    readonly headers?: Readonly<Record<string, string>>
    /** When false, return `{ text }` instead of the parsed JSON body. */
    readonly returnJson?: boolean
    readonly followRedirects?: boolean
    readonly signal?: AbortSignal
    /** Per-call retry budget override (0–10); defaults to the context budget. */
    readonly retriesCount?: number
    /** Extra headers merged over the defaults (alias of `headers`). */
    readonly updateHeaders?: Readonly<Record<string, string>>
}

/** Options for doc-id based public GraphQL calls. */
export interface DocIdGraphQlRequestOptions {
    readonly headers?: Readonly<Record<string, string>>
    readonly referer?: string
    readonly url?: string
    readonly signal?: AbortSignal
    /** Send `csrftoken` from the context cookies as `X-CSRFToken`. Defaults to true. */
    readonly withCsrfToken?: boolean
    /** Value for the `X-FB-Friendly-Name` header (required by many web queries). */
    readonly friendlyName?: string
    /** Bootstrap and send the `lsd` token embedded in the logged-in web page. */
    readonly includeLsd?: boolean
    /** Bootstrap and send the `fb_dtsg` token embedded in the logged-in web page. */
    readonly includeFbDtsg?: boolean
}

/** Tokens embedded in the logged-in web HTML and required by web GraphQL calls. */
export interface PublicWebTokens {
    readonly lsd: string
    readonly fbDtsg: string
}

/** Result retained after a fetch attempt, including the raw body text. */
export interface PublicFetchResult {
    readonly response: Response
    readonly text: string
    readonly json: Record<string, unknown>
}

/** Parse a response body without throwing on empty or non-JSON text. */
export const parseJsonRecord = (text: string): Record<string, unknown> => {
    if (!text) return {}
    try {
        return asRecord(JSON.parse(text) as unknown)
    } catch {
        return {}
    }
}

/** Append defined query values to an absolute URL, preserving an existing query string. */
export const appendQueryParams = (
    url: string,
    params?: Readonly<Record<string, PublicQueryValue>>
): string => {
    if (!params) return url
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) search.append(key, String(value))
    }
    const query = search.toString()
    if (!query) return url
    return `${url}${url.includes('?') ? '&' : '?'}${query}`
}

/** Build a `Cookie` header, honoring recorded cookie scopes when a URL is given. */
export const cookieHeader = (
    cookies: Readonly<Record<string, string>>,
    scopes?: Readonly<Record<string, CookieScope>>,
    url?: string | URL
): string | undefined => {
    if (url) return scopedCookieHeader(cookies, scopes, url)
    const value = Object.entries(cookies)
        .filter(([, cookie]) => Boolean(cookie))
        .map(([name, cookie]) => `${name}=${cookie}`)
        .join('; ')
    return value || undefined
}

/** Extract a readable message from a GraphQL `errors` array. */
export const graphQlErrorMessage = (json: Record<string, unknown>, fallback: string): string => {
    const first = asRecord(asArray(json.errors)[0])
    const summary = first.summary ?? first.message
    if (summary === undefined || summary === null) return fallback
    const description = first.description
    return description ? `${String(summary)}: ${String(description)}` : String(summary)
}

/** Convert form field values to strings, skipping undefined and null values. */
const normalizeForm = (fields: Readonly<Record<string, unknown>>): Record<string, string> => {
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(fields)) {
        if (value === undefined || value === null) continue
        result[key] = typeof value === 'string' ? value : compactJson(value)
    }
    return result
}

/**
 * Fetch with the context's retry budget. Network errors and retryable HTTP
 * statuses are retried; the last parsed body is always stored in the context.
 */
export interface FetchJsonRecordOptions {
    /** Follow redirects manually, revalidating each hop. Defaults to true. */
    readonly followRedirects?: boolean
    /** Retry budget override; defaults to the context budget. */
    readonly retries?: number
    /** Throw to reject a redirect destination (allowlist, HTTPS, private). */
    readonly validateRedirectUrl?: (url: URL, previous: URL) => void
    readonly maxRedirects?: number
    readonly preserveCredentialsOnRedirect?: boolean
}

export const fetchJsonRecord = async (
    context: RequestContext,
    url: string,
    init: RequestInit,
    options: FetchJsonRecordOptions = {}
): Promise<PublicFetchResult> => {
    if (init.body instanceof ReadableStream) {
        // Buffer once: retries and redirect hops resend the same payload,
        // and a stream can only be consumed a single time.
        const chunks: Buffer[] = []
        const reader = init.body.getReader()
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(Buffer.from(value))
        }
        init = { ...init, body: Buffer.concat(chunks) }
    }
    const attempts = Math.max(
        1,
        Math.floor(options.retries ?? context.publicRetries ?? context.retries ?? 0) + 1
    )
    const replayable = isReplayableRequest(init)
    const waitRetry = async (attempt: number, retryAfter?: string | null): Promise<void> => {
        const delayMs = throttleDelayMs(
            attempt + 1,
            { baseDelayMs: 500, maxDelayMs: 10_000 },
            retryAfter
        )
        await (context.loginPacing?.sleep ?? sleep)(delayMs)
    }
    let last: PublicFetchResult | undefined
    // Web responses mint the cookies the www surface expects (csrftoken,
    // mid, ig_did, ...). Capture them into the shared jar with their
    // scopes, exactly like the private transport does, so a session that
    // only holds mobile cookies gains a real web session instead of
    // presenting a bare sessionid the www routes reject as logged out.
    const captureCookies = (response: Response, responseUrl: string): void => {
        context.cookieScopes ??= {}
        const changed = applySetCookies(
            context.cookies,
            context.cookieScopes,
            response,
            responseUrl
        )
        // The www surface rotates its claim through response headers and
        // expects it back as `X-IG-WWW-Claim`; retain the latest value.
        const claim =
            response.headers.get('x-ig-set-www-claim') ?? response.headers.get('ig-set-www-claim')
        if (claim && claim !== context.igWwwClaim) {
            context.igWwwClaim = claim
            changed.push('www-claim')
        }
        if (!changed.length) return
        context.token = context.cookies.csrftoken ?? context.token
        context.onSessionChanged?.()
    }

    for (let attempt = 0; attempt < attempts; attempt += 1) {
        let response: Response
        try {
            response =
                options.followRedirects === false
                    ? await context.fetchImpl(url, { ...init, redirect: 'manual' })
                    : await fetchWithValidatedRedirects(context.fetchImpl, url, init, {
                          maxRedirects: options.maxRedirects ?? 20,
                          validateUrl: (next, previous) => {
                              if (options.validateRedirectUrl) {
                                  options.validateRedirectUrl(next, previous)
                              } else {
                                  assertSafeHttpUrl(next.toString(), { requireHttps: true })
                              }
                          },
                          onRedirectResponse: (intermediate, intermediateUrl) =>
                              captureCookies(intermediate, intermediateUrl.toString())
                      })
        } catch (error) {
            // A rejected redirect destination is a policy failure, not a
            // transient network error: never retry it.
            if (error instanceof UrlGuardError) throw error
            if (!replayable || attempt === attempts - 1) throw error
            await waitRetry(attempt)
            continue
        }

        captureCookies(response, response.url || url)
        const text = await response.text()
        const json = parseJsonRecord(text)
        context.lastResponse = response
        context.lastHeaders = response.headers
        context.lastJson = json
        last = { response, text, json }

        if (!RETRYABLE_STATUSES.has(response.status) || !replayable || attempt === attempts - 1) {
            return last
        }
        await waitRetry(attempt, response.headers.get('retry-after'))
    }

    return last as PublicFetchResult
}

/** Raise the shared Instagram errors for a `status: fail` or `error_title` body. */
export const throwOnStatusFail = (
    json: Record<string, unknown>,
    status: number,
    response?: Response
): void => {
    if (json.status === 'fail' || json.error_title) {
        throw errorFromResponse(status, json, response)
    }
}

/** Login-free HTTP helper for Instagram's public web endpoints. */
export class PublicApi {
    private webTokenCache?: { readonly tokens: PublicWebTokens; readonly expiresAt: number }
    private webSessionBootstrap?: Promise<boolean>

    /**
     * Establish the web half of the session when it is missing.
     *
     * A session restored from mobile material typically holds only
     * `sessionid`/`ds_user_id`/`rur`; the www routes also expect the
     * cookies the web surface itself mints (`csrftoken`, `mid`, `ig_did`)
     * and answer `not-logged-in` without them. One read-only GET of the
     * www home page lets the server set those cookies into the shared
     * jar (captured with scopes); nothing is invented locally. Returns
     * whether a `csrftoken` cookie is present afterwards. Concurrent
     * calls share a single bootstrap request.
     */
    public ensureWebSession(): Promise<boolean> {
        if (this.context.cookies.csrftoken) return Promise.resolve(true)
        this.webSessionBootstrap ??= this.request(INSTAGRAM_WWW_URL, {
            method: 'GET',
            returnJson: false
        })
            .then(() => Boolean(this.context.cookies.csrftoken))
            .catch(() => false)
            .finally(() => {
                this.webSessionBootstrap = undefined
            })
        return this.webSessionBootstrap
    }

    public constructor(private readonly context: RequestContext) {}

    /** Read the `lsd` token embedded in the logged-in web page HTML. */
    private static extractLsdToken(html: string): string {
        if (!html) return ''
        const match =
            /\["LSD",\[\],\{"token":"([^"]+)"\}/.exec(html) ??
            /"LSD",\[\],\{"token":"([^"]+)"/.exec(html)
        return match?.[1] ?? ''
    }

    /** Read the `fb_dtsg` token embedded in the logged-in web page HTML. */
    private static extractFbDtsgToken(html: string): string {
        if (!html) return ''
        const match = /\["DTSG(?:Init|Initial)Data",\[\],\{"token":"([^"]+)"/.exec(html)
        return match?.[1] ?? ''
    }

    /**
     * Fetch and cache the `lsd`/`fb_dtsg` tokens from `www.instagram.com`.
     * Some web GraphQL queries reject requests without them.
     */
    public async webTokens(force = false): Promise<PublicWebTokens> {
        if (this.webTokenCache && !force && this.webTokenCache.expiresAt > Date.now()) {
            return this.webTokenCache.tokens
        }
        const page = await this.request(INSTAGRAM_WWW_URL, { method: 'GET', returnJson: false })
        const html = typeof page.text === 'string' ? page.text : ''
        const tokens = {
            lsd: PublicApi.extractLsdToken(html),
            fbDtsg: PublicApi.extractFbDtsgToken(html)
        }
        // Only a complete token pair is cached, for a bounded window: an
        // empty extraction (login wall, markup change) must be retried on
        // the next call instead of being served forever.
        if (tokens.lsd && tokens.fbDtsg) {
            this.webTokenCache = { tokens, expiresAt: Date.now() + 10 * 60_000 }
        } else {
            this.webTokenCache = undefined
        }
        return tokens
    }

    private baseHeaders(url: string): Record<string, string> {
        const headers: Record<string, string> = {
            Accept: '*/*',
            'Accept-Language': 'en-US',
            'User-Agent': webUserAgent(this.context)
        }
        const cookie = cookieHeader(this.context.cookies, this.context.cookieScopes, url)
        if (cookie) headers.Cookie = cookie
        // Browser parity for authenticated www calls: the CSRF cookie is
        // echoed as a header and the rotated www claim travels back.
        if (this.context.cookies.csrftoken) {
            headers['X-CSRFToken'] = this.context.cookies.csrftoken
        }
        if (this.context.igWwwClaim) headers['X-IG-WWW-Claim'] = this.context.igWwwClaim
        return headers
    }

    /** Issue a HEAD request; manual redirects expose the `Location` header. */
    public async head(url: string, followRedirects = true): Promise<Record<string, unknown>> {
        assertSafeHttpUrl(url, { allowedHosts: [this.context.domain], requireHttps: true })
        const init: RequestInit = {
            method: 'HEAD',
            headers: this.baseHeaders(url),
            redirect: 'manual'
        }
        const { response, json } = await fetchJsonRecord(this.context, url, init, {
            followRedirects,
            preserveCredentialsOnRedirect: true,
            validateRedirectUrl: (next) => {
                assertSafeHttpUrl(next.toString(), {
                    allowedHosts: [this.context.domain],
                    requireHttps: true
                })
            }
        })
        const isRedirect = response.status >= 300 && response.status < 400
        if (!response.ok && !isRedirect) {
            throw errorFromResponse(response.status, json, response)
        }

        const headers: Record<string, string> = {}
        response.headers.forEach((value, key) => {
            headers[key] = value
        })
        return {
            ok: response.ok,
            status: response.status,
            url: response.url || url,
            headers,
            location: response.headers.get('location'),
            response
        }
    }

    /** GET/POST against an absolute URL with params, JSON or form bodies and retries. */
    public async request(
        url: string,
        options: PublicRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        assertSafeHttpUrl(url, { allowedHosts: [this.context.domain], requireHttps: true })
        const method =
            options.method ??
            (options.body || options.json || options.form || options.data ? 'POST' : 'GET')
        const headers: Record<string, string> = { ...this.baseHeaders(url) }
        if (method !== 'GET' && options.json !== undefined) {
            headers['Content-Type'] = 'application/json'
        } else if (method !== 'GET' && (options.form !== undefined || options.data !== undefined)) {
            headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
        }
        safeMerge(headers, sanitizeRecord(options.headers ?? {}))
        safeMerge(headers, sanitizeRecord(options.updateHeaders ?? {}))

        const params: Record<string, PublicQueryValue> = sanitizeRecord(
            options.params ?? {}
        ) as Record<string, PublicQueryValue>
        if (method === 'GET') {
            if (options.data)
                safeMerge(params, sanitizeRecord(options.data) as Record<string, PublicQueryValue>)
            if (options.form instanceof URLSearchParams) {
                safeMerge(params, Object.fromEntries(options.form.entries()))
            } else if (options.form) {
                safeMerge(params, sanitizeRecord(options.form) as Record<string, PublicQueryValue>)
            }
        }
        const requestUrl = appendQueryParams(url, params)

        let body = options.body
        if (body === undefined && method !== 'GET') {
            if (options.json !== undefined) {
                body = compactJson(options.json)
            } else if (options.form instanceof URLSearchParams) {
                body = options.form.toString()
            } else if (options.form ?? options.data) {
                body = new URLSearchParams(
                    normalizeForm(
                        (options.form ?? options.data) as Readonly<Record<string, unknown>>
                    )
                ).toString()
            }
        }

        const init: RequestInit = {
            method,
            headers,
            body,
            signal: options.signal,
            redirect: 'manual'
        }
        if (this.context.proxyAgent) {
            ;(init as RequestInit & { dispatcher?: unknown }).dispatcher = this.context.proxyAgent
        }

        if (
            options.retriesCount !== undefined &&
            (!Number.isInteger(options.retriesCount) ||
                options.retriesCount < 0 ||
                options.retriesCount > 10)
        ) {
            throw new InstagramError('retriesCount must be an integer between 0 and 10')
        }
        const { response, text, json } = await fetchJsonRecord(this.context, requestUrl, init, {
            followRedirects: options.followRedirects !== false,
            preserveCredentialsOnRedirect: true,
            ...(options.retriesCount !== undefined ? { retries: options.retriesCount } : {}),
            validateRedirectUrl: (next) => {
                assertSafeHttpUrl(next.toString(), {
                    allowedHosts: [this.context.domain],
                    requireHttps: true
                })
            }
        })
        if (!response.ok) throw errorFromResponse(response.status, json, response)
        throwOnStatusFail(json, response.status, response)
        return options.returnJson === false ? { text } : json
    }

    /** Legacy `query_hash`/`query_id` GraphQL query; returns the `data` object. */
    public async graphqlRequest(
        variables: Record<string, unknown>,
        queryHash?: string,
        queryId?: string,
        options: {
            readonly data?: Readonly<Record<string, unknown>>
            readonly params?: Readonly<Record<string, PublicQueryValue>>
            readonly headers?: Readonly<Record<string, string>>
        } = {}
    ): Promise<Record<string, unknown>> {
        if (!queryHash && !queryId) {
            throw new InstagramError('graphqlRequest requires a queryHash or queryId')
        }
        const params: Record<string, PublicQueryValue> = {
            ...(options.params ?? {}),
            variables: compactJson(variables)
        }
        if (queryHash) params.query_hash = queryHash
        if (queryId) params.query_id = queryId

        const body = await this.request(GRAPHQL_QUERY_URL, {
            params,
            ...(options.data ? { data: options.data } : {}),
            headers: {
                'X-IG-App-ID': WEB_APP_ID,
                'X-ASBD-ID': WEB_ASBD_ID,
                Referer: INSTAGRAM_WWW_URL,
                ...(this.context.publicGraphqlUserAgent
                    ? { 'User-Agent': this.context.publicGraphqlUserAgent }
                    : {}),
                ...(options.headers ?? {})
            }
        })
        if (body.status !== 'ok') {
            throw new InstagramError(
                `Unexpected GraphQL status '${String(body.status)}': ${String(body.message ?? '')}`,
                body
            )
        }
        if (body.data === undefined || body.data === null) {
            throw new InstagramError(
                graphQlErrorMessage(
                    body,
                    `Missing data in GraphQL response: ${String(params.query_hash ?? params.query_id)}`
                ),
                body
            )
        }
        return asRecord(body.data)
    }

    /** Modern doc-id GraphQL query against `www.instagram.com/api/graphql`. */
    public async docIdGraphqlRequest(
        docId: string,
        variables: Record<string, unknown>,
        options: DocIdGraphQlRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        if (!docId) throw new InstagramError('docIdGraphqlRequest requires a docId')

        const referer = options.referer ?? INSTAGRAM_WWW_URL
        const headers: Record<string, string> = {
            Accept: '*/*',
            Origin: INSTAGRAM_WWW_ORIGIN,
            Referer: referer,
            'X-IG-App-ID': WEB_APP_ID,
            'X-ASBD-ID': WEB_ASBD_ID
        }
        if (options.friendlyName) headers['X-FB-Friendly-Name'] = options.friendlyName
        safeMerge(headers, sanitizeRecord(options.headers ?? {}))
        const csrfToken = this.context.cookies.csrftoken
        if (options.withCsrfToken !== false && csrfToken) headers['X-CSRFToken'] = csrfToken

        const data: Record<string, unknown> = {
            doc_id: docId,
            variables: compactJson(variables),
            server_timestamps: 'true'
        }
        if (options.includeLsd || options.includeFbDtsg) {
            const tokens = await this.webTokens()
            if (tokens.lsd) {
                data.lsd = tokens.lsd
                headers['X-FB-LSD'] = tokens.lsd
            }
            if (options.includeFbDtsg && tokens.fbDtsg) data.fb_dtsg = tokens.fbDtsg
        }

        const body = await this.request(options.url ?? DOC_ID_GRAPHQL_URL, {
            method: 'POST',
            data,
            headers,
            signal: options.signal
        })
        if (body.data === undefined || body.data === null) {
            throw new InstagramError(
                graphQlErrorMessage(body, `Missing data in doc_id GraphQL response: ${docId}`),
                body
            )
        }
        return asRecord(body.data)
    }

    /**
     * Set the user agent for public web requests, and optionally a distinct
     * one for public GraphQL requests. Stored on the request context.
     */
    public setPublicUserAgent(userAgent: string, graphqlUserAgent?: string): boolean {
        this.context.publicUserAgent = userAgent
        this.context.publicGraphqlUserAgent = graphqlUserAgent
        return true
    }

    /** Dedicated HEAD helper; redirects are not followed unless requested. */
    public publicHead(url: string, followRedirects = false): Promise<Record<string, unknown>> {
        return this.head(url, followRedirects)
    }

    /**
     * Dedicated public request helper with a per-call retry budget
     * (`retriesCount`, 0–10) and header overrides (`updateHeaders`).
     */
    public publicRequest(
        url: string,
        options: PublicRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.request(url, options)
    }

    /** Dedicated legacy public GraphQL helper; returns the `data` object. */
    public publicGraphqlRequest(
        variables: Record<string, unknown>,
        queryHash?: string,
        queryId?: string,
        options: {
            readonly data?: Readonly<Record<string, unknown>>
            readonly params?: Readonly<Record<string, PublicQueryValue>>
            readonly headers?: Readonly<Record<string, string>>
        } = {}
    ): Promise<Record<string, unknown>> {
        return this.graphqlRequest(variables, queryHash, queryId, options)
    }

    /** Dedicated doc-id public GraphQL helper; returns the `data` object. */
    public publicDocIdGraphqlRequest(
        docId: string,
        variables: Record<string, unknown>,
        options: DocIdGraphQlRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.docIdGraphqlRequest(docId, variables, options)
    }

    /**
     * Public location feed through the legacy GraphQL query hash.
     * Returns the `location` object; `count` is capped at 50.
     */
    public async locationFeed(
        locationId: string | number,
        count = 16,
        endCursor?: string
    ): Promise<Record<string, unknown>> {
        if (!Number.isInteger(count) || count < 1 || count > 50) {
            throw new InstagramError('Count cannot be greater than 50')
        }
        const variables: Record<string, unknown> = { id: locationId, first: count }
        if (endCursor) variables.after = endCursor
        const data = await this.publicGraphqlRequest(variables, '1b84447a4d8b6d6d0426fefb34514485')
        return asRecord(data.location)
    }

    /** Anonymous web search; works with an empty cookie jar. */
    public async topSearch(query: string): Promise<Record<string, unknown>> {
        return this.request(TOP_SEARCH_URL, {
            params: {
                context: 'blended',
                query,
                rank_token: 0.7763938004511706,
                include_reel: 'true'
            },
            headers: { Referer: INSTAGRAM_WWW_URL, 'X-IG-App-ID': WEB_APP_ID }
        })
    }
}
