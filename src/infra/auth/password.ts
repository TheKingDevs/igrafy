import {
    constants,
    createCipheriv,
    createHash,
    createPublicKey,
    publicEncrypt,
    randomBytes,
    type KeyObject
} from 'node:crypto'
import type { PrivateRequestOptions } from '../../application/ports/private-api.js'
import { INSTAGRAM_WWW_ORIGIN, INSTAGRAM_WWW_URL } from '../../shared/instagram-links.js'

/** Minimal HTTP surface needed to fetch and use Instagram's password key. */
export interface PasswordApi {
    readonly context: {
        readonly uuids: { readonly uuid: string }
        readonly authorization?: string
        readonly lastHeaders?: Headers
    }
    request(endpoint: string, options?: PrivateRequestOptions): Promise<Record<string, unknown>>
}

export interface PasswordPublicKeys {
    readonly keyId: number
    readonly publicKey: string
}

/** Read the RSA key Instagram returns on `launcher/sync/`. */
export const passwordPublicKeys = async (api: PasswordApi): Promise<PasswordPublicKeys> => {
    try {
        await api.request('launcher/sync/', {
            data: { id: api.context.uuids.uuid, server_config_retrieval: '1' },
            login: true,
            headers: {
                Origin: INSTAGRAM_WWW_ORIGIN,
                Referer: INSTAGRAM_WWW_URL,
                'Sec-Fetch-Site': 'same-site',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Dest': 'empty',
                ...(api.context.authorization ? { Authorization: api.context.authorization } : {})
            }
        })
    } catch {
        // Instagram often answers with a non-200 body while still sending the
        // encryption headers. reference implementation inspects the raw response too.
    }

    const headers = api.context.lastHeaders
    const keyId = Number(headers?.get('ig-set-password-encryption-key-id'))
    const publicKey = headers?.get('ig-set-password-encryption-pub-key')
    if (!keyId || !publicKey) {
        throw new Error('Instagram did not return the password encryption key')
    }
    return { keyId, publicKey }
}

const importRsaKey = (encoded: string): KeyObject => {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8')
    if (decoded.includes('BEGIN PUBLIC KEY') || decoded.includes('BEGIN RSA PUBLIC KEY')) {
        return createPublicKey(decoded)
    }
    const der = Buffer.from(encoded, 'base64')
    try {
        return createPublicKey({ key: der, format: 'der', type: 'spki' })
    } catch {
        return createPublicKey({ key: der, format: 'der', type: 'pkcs1' })
    }
}

/**
 * Instagram password encryption v4:
 * `#PWD_INSTAGRAM:4:<timestamp>:<base64(blob)>`.
 */
export const encryptPassword = async (api: PasswordApi, password: string): Promise<string> => {
    const { keyId, publicKey } = await passwordPublicKeys(api)
    if (keyId > 255) throw new Error('Unsupported Instagram password key id')

    const sessionKey = randomBytes(32)
    const iv = randomBytes(12)
    const timestamp = String(Math.floor(Date.now() / 1000))
    const rsaEncrypted = publicEncrypt(
        { key: importRsaKey(publicKey), padding: constants.RSA_PKCS1_PADDING },
        sessionKey
    )

    const cipher = createCipheriv('aes-256-gcm', sessionKey, iv)
    cipher.setAAD(Buffer.from(timestamp))
    const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()

    const sizeBuffer = Buffer.alloc(2)
    sizeBuffer.writeUInt16LE(rsaEncrypted.length)
    const blob = Buffer.concat([
        Buffer.from([0x01, keyId & 0xff]),
        iv,
        sizeBuffer,
        rsaEncrypted,
        tag,
        ciphertext
    ])
    return `#PWD_INSTAGRAM:4:${timestamp}:${blob.toString('base64')}`
}

/** Deterministic fallback used only for diagnostics and tests. */
export const passwordFingerprint = (password: string): string =>
    createHash('sha256').update(password).digest('hex').slice(0, 12)
