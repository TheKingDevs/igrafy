import { ShareDecodeError } from '../domain/errors.js'

/** Port of reference implementation/mixins/share.py. */
export interface ShareInfo {
    readonly type: string
    readonly pk: string
}

/** Decode a base64 share code, ignoring Instagram's malformed example bytes. */
export const shareInfo = (code: string | Uint8Array): ShareInfo => {
    try {
        const bytes = typeof code === 'string' ? Buffer.from(code, 'base64') : Buffer.from(code)
        const decoded = bytes.toString('utf8').split('\u001d').join('').split(':')
        if (decoded.length < 2) throw new Error('Share code must contain type and pk')
        return { type: decoded[0] ?? '', pk: decoded.slice(1).join(':') }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new ShareDecodeError(`Failed to decode share code: ${message}`)
    }
}

/** Last non-empty path segment of a share URL. */
export const shareCodeFromUrl = (url: string): string => {
    const parts = new URL(url).pathname.split('/').filter(Boolean)
    const code = parts.pop()
    if (!code) throw new ShareDecodeError('Share URL does not contain a code')
    return code
}

export const shareInfoByUrl = (url: string): ShareInfo => shareInfo(shareCodeFromUrl(url))
