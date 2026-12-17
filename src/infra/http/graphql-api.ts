import type { PrivateApiPort, PrivateRequestOptions } from '@application/ports/private-api.js'
import type { RequestContext } from './private-api.js'
import { PrivateApi } from './private-api.js'
import { ClientGraphqlError, errorFromResponse, InstagramError } from '@domain/errors.js'
import { asArray, asRecord, compactJson } from '@utils/json.js'
import { assertSafeHttpUrl, safeMerge, sanitizeRecord } from '@shared/url-guard.js'
import {
    INSTAGRAM_WWW_HOST,
    instagramApiGraphqlUrl,
    instagramOrigin,
    instagramWebGraphqlUrl
} from '@shared/instagram-links.js'
import {
    cookieHeader,
    fetchJsonRecord,
    graphQlErrorMessage,
    throwOnStatusFail,
    webUserAgent,
    type PublicQueryValue
} from './public-api.js'

const WWW_DOMAIN = INSTAGRAM_WWW_HOST
const WEB_APP_ID = '936619743392459'
const WEB_ASBD_ID = '129477'

/** Shared options for the GraphQL adapters. Every field is readonly. */
export interface GraphQlRequestOptions {
    /** Host override for the selected endpoint (without protocol). */
    readonly domain?: string
    /** Full URL override, taking precedence over `domain`. */
    readonly url?: string
    readonly headers?: Readonly<Record<string, string>>
    readonly extraHeaders?: Readonly<Record<string, string>>
    /** Value of the `purpose` form field. Pass null to omit it. */
    readonly purpose?: string | null
    readonly params?: Readonly<Record<string, PublicQueryValue>>
    readonly signal?: AbortSignal
    readonly login?: boolean
    /** The private API signs mobile bodies by default; GraphQL payloads are sent raw. */
    readonly signed?: boolean
    readonly priority?: string
    readonly followRedirects?: boolean
}

/** Encode GraphQL form fields without dropping defined values. */
const formBody = (fields: Record<string, unknown>): string => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(fields)) {
        if (value === undefined || value === null) continue
        params.append(key, typeof value === 'string' ? value : compactJson(value))
    }
    return params.toString()
}

/** Build the canonical field set used by Instagram's GraphQL web endpoints. */
const buildGraphQlData = (
    friendlyName: string,
    variables: Record<string, unknown> | undefined,
    purpose: string | null | undefined
): Record<string, unknown> => {
    const data: Record<string, unknown> = {
        method: 'post',
        pretty: 'false',
        format: 'json',
        server_timestamps: 'true',
        locale: 'user',
        fb_api_req_friendly_name: friendlyName,
        enable_canonical_naming: 'true',
        enable_canonical_variable_overrides: 'true',
        enable_canonical_naming_ambiguous_type_prefixing: 'true',
        variables: compactJson(variables ?? {})
    }
    if (purpose !== null) data.purpose = purpose ?? 'fetch'
    return data
}

/** Read a token from a flat object or a nested `{ token }` structure. */
const readToken = (
    source: Readonly<Record<string, unknown>>,
    names: readonly string[]
): string | undefined => {
    for (const name of names) {
        const value = source[name]
        if (typeof value === 'string' && value) return value
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            const token = (value as Record<string, unknown>).token
            if (typeof token === 'string' && token) return token
        }
    }
    return undefined
}

/** Reuse tokens left by earlier responses instead of scraping HTML. */
const findTokens = (context: RequestContext): { lsd?: string; fbDtsg?: string } => {
    const json = asRecord(context.lastJson)
    const nested = asRecord(json.data)
    const dtsgNames = ['fb_dtsg', 'fbDtsg', 'DTSGInitialData', 'DTSGInitData']
    return {
        lsd:
            readToken(json, ['lsd', 'LSD']) ??
            readToken(nested, ['lsd', 'LSD']) ??
            context.cookies.lsd ??
            context.cookies.LSD,
        fbDtsg:
            readToken(json, dtsgNames) ??
            readToken(nested, dtsgNames) ??
            context.cookies.fb_dtsg ??
            context.cookies.fbDtsg
    }
}

/** Apply the shared status/errors checks to a parsed GraphQL response. */
const assertGraphQlResult = (
    json: Record<string, unknown>,
    status: number,
    response?: Response
): Record<string, unknown> => {
    throwOnStatusFail(json, status, response)
    if (asArray(json.errors).length) {
        throw new ClientGraphqlError(
            graphQlErrorMessage(json, 'GraphQL request failed'),
            json,
            status,
            response
        )
    }
    return json
}

/** Headers that belong to the private Android surface, never to www. */
const PRIVATE_ONLY_HEADER =
    /^(?:authorization|x-ig-android-id|x-ig-device-id|x-ig-family-device-id|x-bloks-.*|ig-u-.*|ig-intended-user-id|x-pigeon-.*|x-ig-capabilities|x-ig-app-locale|x-ig-device-locale|x-ig-mapped-locale|x-ig-bandwidth-.*|x-ig-connection-type|x-ig-timezone-offset|x-ig-www-claim|x-mid|x-fb-http-engine|x-tigon-.*|x-zero-.*|zero-.*)$/i

/** Drop private-surface headers from caller overrides for www requests. */
export const stripPrivateHeaders = (
    headers: Readonly<Record<string, unknown>>
): Record<string, string> =>
    Object.fromEntries(
        Object.entries(headers).filter(
            (entry): entry is [string, string] =>
                typeof entry[1] === 'string' && !PRIVATE_ONLY_HEADER.test(entry[0])
        )
    )

/** GraphQL adapters for Instagram's signed private and anonymous www surfaces. */
export class GraphQlApi {
    public constructor(
        private readonly context: RequestContext,
        private readonly api: PrivateApiPort = new PrivateApi(context)
    ) {}

    /**
     * POST a raw payload through `PrivateApi` so signed headers and cookies are
     * preserved. The default endpoint is `https://i.instagram.com/api/graphql`.
     */
    public async privateRequest(
        data: Readonly<Record<string, unknown>>,
        options: GraphQlRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const payload: Record<string, unknown> = { ...data }
        if (options.purpose !== undefined && options.purpose !== null) {
            payload.purpose = options.purpose
        }
        const friendlyName = payload.fb_api_req_friendly_name
        const headers: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            ...(typeof friendlyName === 'string' ? { 'X-FB-Friendly-Name': friendlyName } : {})
        }
        safeMerge(headers, sanitizeRecord(options.headers ?? {}))
        safeMerge(headers, sanitizeRecord(options.extraHeaders ?? {}))
        const domain = options.domain ?? this.context.domain
        const result = await this.api.request('/graphql', {
            data: payload,
            url: options.url ?? instagramApiGraphqlUrl(domain),
            method: 'POST',
            signed: options.signed ?? false,
            login: options.login,
            headers,
            params: options.params as PrivateRequestOptions['params'],
            signal: options.signal
        })
        return assertGraphQlResult(result, 200)
    }

    /**
     * Dedicated private GraphQL helper: POST a raw form payload to the
     * private GraphQL endpoint (`https://{domain}/api/graphql`) with the
     * signed-session headers. `fb_api_req_friendly_name` in `data` is
     * mirrored to `X-FB-Friendly-Name`; GraphQL `errors`/`status: fail`
     * responses throw the mapped Instagram error.
     */
    public privateGraphqlRequest(
        data: Readonly<Record<string, unknown>>,
        headers?: Readonly<Record<string, string>>,
        domain?: string
    ): Promise<Record<string, unknown>> {
        return this.privateRequest(data, {
            ...(headers ? { headers } : {}),
            ...(domain ? { domain } : {})
        })
    }

    /**
     * POST to `https://www.instagram.com/graphql_www` with `fb_dtsg`/`lsd`
     * tokens taken from the context when available. No login is required.
     */
    public async wwwRequest(
        friendlyName: string,
        variables: Record<string, unknown> = {},
        docId?: string,
        options: GraphQlRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const domain = options.domain ?? WWW_DOMAIN
        const url = options.url ?? instagramWebGraphqlUrl(domain)
        assertSafeHttpUrl(url, {
            allowedHosts: [domain, this.context.domain],
            requireHttps: true
        })
        const data = buildGraphQlData(friendlyName, variables, options.purpose)
        if (docId) data.client_doc_id = String(docId)

        const { lsd, fbDtsg } = findTokens(this.context)
        if (lsd) data.lsd = lsd
        if (fbDtsg) data.fb_dtsg = fbDtsg

        const headers: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-FB-Friendly-Name': friendlyName,
            'X-IG-App-ID': WEB_APP_ID,
            'X-ASBD-ID': WEB_ASBD_ID,
            Origin: instagramOrigin(domain),
            Referer: `${instagramOrigin(domain)}/`,
            ...(docId ? { 'X-Client-Doc-Id': String(docId) } : {}),
            ...(lsd ? { 'X-FB-LSD': lsd } : {}),
            'User-Agent': webUserAgent(this.context)
        }
        // The www surface is a browser surface: private-session
        // Authorization and Android identity headers never ride along,
        // even when a caller passes them as overrides.
        safeMerge(headers, stripPrivateHeaders(sanitizeRecord(options.headers ?? {})))
        safeMerge(headers, stripPrivateHeaders(sanitizeRecord(options.extraHeaders ?? {})))
        headers['User-Agent'] = webUserAgent(this.context)
        const cookie = cookieHeader(this.context.cookies, this.context.cookieScopes, url)
        if (cookie) headers.Cookie = cookie
        const csrfToken = this.context.cookies.csrftoken
        if (csrfToken) headers['X-CSRFToken'] = csrfToken

        const init: RequestInit = {
            method: 'POST',
            headers,
            body: formBody(data),
            signal: options.signal,
            redirect: 'manual'
        }
        const { response, json } = await fetchJsonRecord(this.context, url, init, {
            followRedirects: options.followRedirects !== false,
            preserveCredentialsOnRedirect: true,
            validateRedirectUrl: (next) => {
                assertSafeHttpUrl(next.toString(), {
                    allowedHosts: [domain, this.context.domain],
                    requireHttps: true
                })
            }
        })
        if (!response.ok) throw errorFromResponse(response.status, json, response)
        return assertGraphQlResult(json, response.status, response)
    }

    /** Doc-id query sent through the private endpoint with a root field header. */
    public async queryRequest(
        friendlyName: string,
        rootFieldName: string,
        variables: Record<string, unknown> = {},
        docId?: string,
        options: GraphQlRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const data = buildGraphQlData(friendlyName, variables, options.purpose)
        if (docId) data.client_doc_id = String(docId)

        const headers: Record<string, string> = {
            'X-Root-Field-Name': rootFieldName,
            ...(docId ? { 'X-Client-Doc-Id': String(docId) } : {}),
            ...(options.priority ? { Priority: options.priority } : {}),
            ...options.headers,
            ...options.extraHeaders
        }
        return this.privateRequest(data, { ...options, headers })
    }
}
