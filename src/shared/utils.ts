import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'

const ENCODING_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Convert a numeric media id into an Instagram shortcode. */
export const encodeShortcode = (value: string | bigint | number): string => {
    let num = BigInt(value)
    if (num === 0n) return ENCODING_CHARS[0]
    const base = BigInt(ENCODING_CHARS.length)
    const chars: string[] = []
    while (num > 0n) {
        chars.push(ENCODING_CHARS[Number(num % base)])
        num /= base
    }
    return chars.reverse().join('')
}

/** Convert an Instagram shortcode into its numeric media id. */
export const decodeShortcode = (shortcode: string): bigint => {
    const base = BigInt(ENCODING_CHARS.length)
    let num = 0n
    for (const char of shortcode) {
        const index = ENCODING_CHARS.indexOf(char)
        if (index < 0) throw new Error(`Invalid shortcode character: ${char}`)
        num = num * base + BigInt(index)
    }
    return num
}

/** Compact JSON, equivalent to aiograpi's `dumps()`. */
export const compactJson = (value: unknown): string => JSON.stringify(value)

/** `signed_body=SIGNATURE.<url-encoded json>` for Instagram's private API. */
export const signedBody = (data: string | Record<string, unknown>): string => {
    const json = typeof data === 'string' ? data : compactJson(data)
    return `signed_body=SIGNATURE.${encodeURIComponent(json)}`
}

export const generateToken = (size = 10): string => {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    return Array.from(randomBytes(size), (byte) => chars[byte % chars.length]).join('')
}

export const generateJazoest = (symbols: string): string => {
    let amount = 0
    for (const char of symbols) amount += char.charCodeAt(0)
    return `2${amount}`
}

export const generateUuid = (): string => randomUUID()

export const generateAndroidDeviceId = (): string =>
    `android-${createHash('sha256').update(String(Date.now())).digest('hex').slice(0, 16)}`

/** DM mutation token: a random decimal string, matching aiograpi. */
export const mutationToken = (): string =>
    String(randomInt(6800011111111111111, 6800100000000000000))

export const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms))

export const randomDelay = async (
    range: readonly [number, number] = [0.75, 3.75]
): Promise<void> => {
    const [min, max] = range
    await sleep(Math.round((min + Math.random() * (max - min)) * 1000))
}

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** Normalize a single id or a list of ids into strings. */
export const idList = (
    value: string | number | bigint | Array<string | number | bigint>
): string[] => (Array.isArray(value) ? value : [value]).map((item) => String(item))

/** Instagram timestamps arrive as microseconds since the Unix epoch. */
export const fromMicroseconds = (value: unknown): Date | null => {
    if (value === undefined || value === null || value === '') return null
    return new Date(Math.floor(Number(value) / 1000))
}

export const asRecord = (value: unknown): Record<string, unknown> =>
    isPlainObject(value) ? value : {}

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** `Bearer IGT:2:<base64(compact json)>` from aiograpi `authorization_data`. */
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

/** Delay bounds expressed in seconds, matching aiograpi `delay_range`. */
export const normalizeDelayRange = (
    range: readonly [number, number] | undefined
): readonly [number, number] | undefined => {
    if (!range) return undefined
    const [min, max] = range
    return [Math.min(min, max), Math.max(min, max)]
}

/** Validate send retry settings using the same invariants as zapo-js. */
export const validateSendOptions = (options: {
    readonly ackTimeoutMs?: number
    readonly maxAttempts?: number
    readonly retryDelayMs?: number
}): void => {
    if (options.ackTimeoutMs !== undefined && options.ackTimeoutMs <= 0) {
        throw new TypeError('ackTimeoutMs must be greater than zero')
    }
    if (options.maxAttempts !== undefined && options.maxAttempts < 1) {
        throw new TypeError('maxAttempts must be at least one')
    }
    if (options.retryDelayMs !== undefined && options.retryDelayMs < 0) {
        throw new TypeError('retryDelayMs cannot be negative')
    }
}

export const isRetryableSendError = (error: unknown): boolean =>
    /timeout|socket|connection|closed|fetch failed|econnreset/i.test(
        error instanceof Error ? error.message : String(error)
    )

export const toStreamBuffer = async (value: unknown): Promise<Buffer> => {
    if (value instanceof Uint8Array) return Buffer.from(value)
    if (value instanceof ArrayBuffer) return Buffer.from(value)
    if (value && typeof value === 'object' && 'pipe' in value) {
        const chunks: Buffer[] = []
        for await (const chunk of value as unknown as AsyncIterable<Uint8Array>)
            chunks.push(Buffer.from(chunk))
        return Buffer.concat(chunks)
    }
    throw new TypeError('Unsupported media input')
}
