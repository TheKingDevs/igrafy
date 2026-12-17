import type { ThrottleRetryOptions } from '@core/retry.js'

export interface PrivateRequestOptions {
    readonly data?: Record<string, unknown>
    readonly params?: Record<string, string | number | boolean | undefined | null>
    readonly method?: 'GET' | 'POST'
    /** Instagram body signing. Defaults to true for POST. */
    readonly signed?: boolean
    readonly login?: boolean
    /** Opt-in bounded retry when a login request returns HTTP 429. */
    readonly throttleRetry?: ThrottleRetryOptions | false
    readonly headers?: Record<string, string>
    readonly extraSig?: readonly string[]
    readonly domain?: string
    readonly url?: string
    readonly body?: BodyInit
    readonly signal?: AbortSignal
}

export interface PrivateApiPort {
    /** Full private headers, used by direct uploads that bypass the signed-body pipeline. */
    headers(url: string): Record<string, string>
    request(endpoint: string, options?: PrivateRequestOptions): Promise<Record<string, unknown>>
    request(
        endpoint: string,
        data: Record<string, unknown>,
        options?: Omit<PrivateRequestOptions, 'data'>
    ): Promise<Record<string, unknown>>
}

const REQUEST_OPTION_KEYS: ReadonlySet<string> = new Set([
    'data',
    'params',
    'method',
    'signed',
    'login',
    'throttleRetry',
    'headers',
    'extraSig',
    'domain',
    'url',
    'body',
    'signal'
])

/**
 * Support both `request(endpoint, options)` and
 * `request(endpoint, data, options)` without confusing a payload for
 * options: when a third argument is present the second is always data,
 * and a lone second argument is options only when every key is a known
 * option key with a plausible option value. A payload such as
 * `{ url, caption }` or `{ method: 'share' }` therefore stays data.
 */
export const normalizeRequestOptions = (
    optionsOrData: PrivateRequestOptions | Record<string, unknown> = {},
    extra: PrivateRequestOptions = {}
): PrivateRequestOptions => {
    if (Object.keys(extra).length > 0) {
        return { ...extra, data: optionsOrData as Record<string, unknown> }
    }
    const keys = Object.keys(optionsOrData)
    if (keys.length === 0) return {}
    const record = optionsOrData as Record<string, unknown>
    const plausible = (key: string): boolean => {
        const value = record[key]
        if (value === undefined) return true
        switch (key) {
            case 'method':
                return value === 'GET' || value === 'POST'
            case 'signed':
            case 'login':
                return typeof value === 'boolean'
            case 'data':
            case 'params':
            case 'headers':
                return typeof value === 'object' && value !== null && !Array.isArray(value)
            case 'extraSig':
                return Array.isArray(value)
            case 'signal':
                return typeof AbortSignal !== 'undefined' && value instanceof AbortSignal
            case 'throttleRetry':
                return value === false || (typeof value === 'object' && value !== null)
            case 'domain':
            case 'url':
                // Ambiguous alone (common payload fields): only options
                // when combined with another option key.
                return keys.length > 1
            default:
                return true
        }
    }
    const isOptions = keys.every((key) => REQUEST_OPTION_KEYS.has(key) && plausible(key))
    if (isOptions) return optionsOrData as PrivateRequestOptions
    return { data: optionsOrData as Record<string, unknown> }
}

/** Helpers shared by the HTTP adapter and the coordinators. */
export const withDefaultData = (
    data: Record<string, unknown>,
    uuid: string,
    androidDeviceId: string
): Record<string, unknown> => ({ _uuid: uuid, device_id: androidDeviceId, ...data })

export const withActionData = (
    data: Record<string, unknown>,
    uuid: string,
    androidDeviceId: string
): Record<string, unknown> =>
    withDefaultData({ radio_type: 'wifi-none', ...data }, uuid, androidDeviceId)

export const withQueryParams = (
    data: Record<string, unknown>,
    params: Record<string, unknown>
): Record<string, unknown> => ({ ...data, query_params: JSON.stringify(params) })
