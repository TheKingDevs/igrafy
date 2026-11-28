import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'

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

/** DM mutation token: a 19-digit decimal string within Instagram's accepted range. */
export const mutationToken = (): string => {
    const digits = (length: number): string =>
        randomInt(0, 10 ** length)
            .toString()
            .padStart(length, '0')
    return `6800${digits(6)}${digits(6)}${digits(3)}`
}
