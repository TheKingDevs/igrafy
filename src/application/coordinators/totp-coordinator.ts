import { createHmac } from 'node:crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TOTP_INTERVAL_SECONDS = 30
const TOTP_DIGITS = 6

/**
 * Decodes a base32 secret locally, accepting padding, spacing and lowercase
 * input.
 *
 * @param secret - Base32 secret, with optional padding or spaces.
 * @returns The decoded bytes.
 * @throws Error When the secret contains an invalid base32 character.
 */
export const base32Decode = (secret: string): Buffer => {
    const normalized = secret.replace(/[\s=]/g, '').toUpperCase()
    if (!normalized) return Buffer.alloc(0)

    const bytes: number[] = []
    let bits = 0
    let value = 0
    for (const character of normalized) {
        const index = BASE32_ALPHABET.indexOf(character)
        if (index < 0) throw new Error(`Invalid base32 character: ${character}`)
        value = ((value << 5) | index) & 0xffffffff
        bits += 5
        if (bits >= 8) {
            bits -= 8
            bytes.push((value >>> bits) & 0xff)
            value &= (1 << bits) - 1
        }
    }
    return Buffer.from(bytes)
}

/**
 * Computes an RFC 6238 TOTP code (SHA-1, 30-second steps, six digits) with a
 * local base32 decoder.
 *
 * @param secret - Base32 shared secret.
 * @param timestampSeconds - Unix timestamp in seconds. Defaults to now.
 * @returns The six-digit TOTP code.
 * @throws Error When `timestampSeconds` is not a non-negative finite number.
 */
export const generateTotp = (
    secret: string,
    timestampSeconds: number = Math.floor(Date.now() / 1000)
): string => {
    if (!Number.isFinite(timestampSeconds) || timestampSeconds < 0) {
        throw new Error('timestampSeconds must be a non-negative finite number')
    }

    const counter = Math.floor(timestampSeconds / TOTP_INTERVAL_SECONDS)
    const challenge = Buffer.alloc(8)
    challenge.writeBigUInt64BE(BigInt(counter))
    const digest = createHmac('sha1', base32Decode(secret)).update(challenge).digest()
    // SHA-1 always yields 20 bytes, so `offset` (0-15) + 3 stays in bounds.
    const offset = (digest[digest.length - 1] ?? 0) & 0x0f
    const code =
        (((digest[offset] ?? 0) & 0x7f) << 24) |
        (((digest[offset + 1] ?? 0) & 0xff) << 16) |
        (((digest[offset + 2] ?? 0) & 0xff) << 8) |
        ((digest[offset + 3] ?? 0) & 0xff)
    return String((code >>> 0) % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0')
}

/**
 * Pure TOTP helper. Extracted from `AuthExtraCoordinator` (kept as a
 * deprecated facade); the computation is stateless, so this coordinator
 * takes no dependencies.
 */
export class TotpCoordinator {
    /** Pure TOTP helper exposed on the coordinator for convenience. */
    public generateTotp(secret: string, timestampSeconds?: number): string {
        return generateTotp(secret, timestampSeconds)
    }
}
