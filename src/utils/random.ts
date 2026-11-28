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

/** DM mutation token: a random decimal string, matching aiograpi. */
export const mutationToken = (): string =>
    String(randomInt(6800011111111111111, 6800100000000000000))
