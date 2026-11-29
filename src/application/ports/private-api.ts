import type { ThrottleRetryOptions } from '../../core/retry.js'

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

/** Support both `request(endpoint, options)` and the reference implementation's `request(endpoint, data, options)`. */
export const normalizeRequestOptions = (
    optionsOrData: PrivateRequestOptions | Record<string, unknown> = {},
    extra: PrivateRequestOptions = {}
): PrivateRequestOptions => {
    const isOptions =
        'data' in optionsOrData ||
        Object.keys(optionsOrData).some((key) => REQUEST_OPTION_KEYS.has(key))
    if (isOptions) return { ...(optionsOrData as PrivateRequestOptions), ...extra }
    return { ...extra, data: optionsOrData as Record<string, unknown> }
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
