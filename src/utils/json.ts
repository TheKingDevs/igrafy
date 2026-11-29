/** Compact JSON, equivalent to the reference implementation's `dumps()`. */
export const compactJson = (value: unknown): string => JSON.stringify(value)

/** `signed_body=SIGNATURE.<url-encoded json>` for Instagram's private API. */
export const signedBody = (data: string | Record<string, unknown>): string => {
    const json = typeof data === 'string' ? data : compactJson(data)
    return `signed_body=SIGNATURE.${encodeURIComponent(json)}`
}

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

export const asRecord = (value: unknown): Record<string, unknown> =>
    isPlainObject(value) ? value : {}

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** `Bearer IGT:2:<base64(compact json)>` from reference implementation `authorization_data`. */
export const buildAuthorizationHeader = (data: Record<string, unknown>): string =>
    `Bearer IGT:2:${Buffer.from(compactJson(data)).toString('base64')}`

/** Decode an `ig-set-authorization` response header into its JSON payload. */
export const parseAuthorizationHeader = (
    header: string | null | undefined
): Record<string, unknown> | null => {
    if (!header) return null
    const encoded = header.slice(header.lastIndexOf(':') + 1).trim()
    if (!encoded) return null
    try {
        const parsed: unknown = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
        return isPlainObject(parsed) ? parsed : null
    } catch {
        return null
    }
}
