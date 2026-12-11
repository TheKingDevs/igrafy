import { randomBytes, randomInt, randomUUID } from 'node:crypto'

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

/**
 * Unpredictable Android device id: 8 random bytes as 16 hex digits.
 *
 * A timestamp hash is predictable (same millisecond yields the same id and
 * the value can be brute-forced), which makes every fresh client look like
 * a new device minted at a known time. `randomBytes` keeps the id
 * unguessable while preserving the `android-<16 hex>` shape.
 */
export const generateAndroidDeviceId = (): string => `android-${randomBytes(8).toString('hex')}`

/** DM mutation token: a 19-digit decimal string within Instagram's accepted range. */
export const mutationToken = (): string => {
    const digits = (length: number): string =>
        randomInt(0, 10 ** length)
            .toString()
            .padStart(length, '0')
    return `6800${digits(6)}${digits(6)}${digits(3)}`
}
