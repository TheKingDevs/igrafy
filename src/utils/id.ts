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

/** Normalize a single id or a list of ids into strings. */
export const idList = (
    value: string | number | bigint | Array<string | number | bigint>
): string[] => (Array.isArray(value) ? value : [value]).map((item) => String(item))

/** Instagram payloads prefer numbers for ids that fit into a JS number. */
export const numericId = (value: string | number | bigint): string | number => {
    const id = String(value)
    return /^\d+$/.test(id) ? Number(id) : id
}

export const numericIds = (ids: ReadonlyArray<string | number | bigint>): Array<string | number> =>
    ids.map((id) => numericId(id))

/** JSON-encoded id arrays used by Direct recipient fields. */
export const jsonIds = (ids: ReadonlyArray<string | number | bigint>): string =>
    JSON.stringify(numericIds(ids))
