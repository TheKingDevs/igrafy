import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { IGClient } from '../client/IGClient.js'
import { InstagramError, UnsupportedError } from '../domain/errors.js'
import { decodeShortcode, encodeShortcode, idList } from '../utils/id.js'
import {
    asArray,
    asRecord,
    buildAuthorizationHeader,
    compactJson,
    parseAuthorizationHeader,
    signedBody
} from '../utils/json.js'
import { IG_API_CONSTANTS } from '../infrastructure/config/constants.js'
import { getSettings, setRetryConfig } from './settings.js'

/** Thin adapters for reference Client helpers that operate on an IGClient instance. */
export type ReferenceJsonRecord = Record<string, unknown>

const settingsOf = (client: IGClient): ReferenceJsonRecord => getSettings(client)
const sessionOf = (client: IGClient): ReferenceJsonRecord => asRecord(client.exportSettings())

export const authorization = (client: IGClient): string => {
    const data = asRecord(sessionOf(client).authorizationData)
    return Object.keys(data).length > 0 ? buildAuthorizationHeader(data) : ''
}

export const parseAuthorization = (value: string | null | undefined): ReferenceJsonRecord =>
    parseAuthorizationHeader(value) ?? {}

export const cookieDict = (client: IGClient): Record<string, string> => {
    const cookies = asRecord(sessionOf(client).cookies)
    return Object.fromEntries(
        Object.entries(cookies).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
    )
}

export const sessionid = (client: IGClient): string | null => {
    const cookies = cookieDict(client)
    const data = asRecord(sessionOf(client).authorizationData)
    const value = cookies.sessionid ?? data.sessionid
    return typeof value === 'string' && value ? value : null
}

export const rankToken = (client: IGClient): string => client.uuid

export const deviceInfo = (client: IGClient): ReferenceJsonRecord => {
    const device = asRecord(sessionOf(client).deviceSettings)
    return Object.fromEntries(
        ['manufacturer', 'model', 'androidVersion', 'androidRelease']
            .filter((key) => device[key] !== undefined)
            .map((key) => [key, device[key]])
    )
}

export const clientAppVersion = (client: IGClient): string => client.appVersion

/** Reference-style base headers, derived from the current session and app profile. */
export const baseHeaders = (client: IGClient): Record<string, string> => {
    const session = sessionOf(client)
    const device = asRecord(session.deviceSettings)
    const uuids = asRecord(session.uuids)
    return {
        'X-IG-App-Locale': client.locale,
        'X-IG-Device-Locale': client.locale,
        'X-IG-Mapped-Locale': client.locale,
        'X-IG-App-Startup-Country': String(settingsOf(client).country ?? 'US').toUpperCase(),
        'X-Bloks-Version-Id': String(device.bloksVersioningId ?? ''),
        'X-IG-Device-ID': String(uuids.uuid ?? client.uuid),
        'X-IG-Family-Device-ID': String(uuids.phoneId ?? client.phoneId),
        'X-IG-Android-ID': String(uuids.androidDeviceId ?? client.androidDeviceId),
        'X-IG-Timezone-Offset': String(settingsOf(client).timezoneOffset ?? 0),
        'X-IG-Connection-Type': 'WIFI',
        'X-IG-Capabilities': IG_API_CONSTANTS.capabilities,
        'X-IG-App-ID': IG_API_CONSTANTS.appId,
        'X-MID': String(session.mid ?? ''),
        'User-Agent': client.userAgent,
        'IG-Intended-User-Id': client.userId || '0'
    }
}

export const privateHeaders = (
    client: IGClient,
    url = 'https://i.instagram.com'
): Record<string, string> => {
    const headers: Record<string, string> = {
        ...baseHeaders(client),
        Host: new URL(url).host
    }
    const cookies = cookieDict(client)
    const cookie = Object.entries(cookies)
        .filter(([, value]) => Boolean(value))
        .map(([name, value]) => `${name}=${value}`)
        .join('; ')
    if (cookie) headers.Cookie = cookie
    const token = authorization(client)
    if (token) headers.Authorization = token
    return headers
}

/** Log a response summary without ever emitting cookies, tokens or raw bodies. */
export const requestLog = (
    client: IGClient,
    response: { status?: number; url?: string; method?: string },
    extra: ReferenceJsonRecord = {}
): void => {
    client.logger.debug('private request', {
        status: response.status,
        method: response.method,
        host: response.url ? new URL(response.url).host : undefined,
        ...extra
    })
}

export const withExtraData = (
    client: IGClient,
    data: ReferenceJsonRecord,
    extra: ReferenceJsonRecord = {}
): ReferenceJsonRecord => ({
    _uuid: client.uuid,
    _uid: client.userId || undefined,
    _csrftoken: client.csrfToken,
    ...data,
    ...extra
})

export const genUserBreadcrumb = (size: number): string => {
    const elapsed = randomInt(500, 1501) + size * randomInt(500, 1501)
    const count = Math.max(1, size / randomInt(3, 6))
    const timestamp = Date.now()
    return `${size} ${elapsed} ${count} ${timestamp}\n${randomBytes(16).toString('hex')}\n`
}

export const generateMutationToken = (): string => {
    const offset = BigInt(`0x${randomBytes(8).toString('hex')}`) % 90_000_000_000_000_000n
    return String(6_800_011_111_111_111_111n + offset)
}

export const referenceGenerateAndroidDeviceId = (): string =>
    `android-${createHash('sha256').update(String(Date.now())).digest('hex').slice(0, 16)}`

/** Return a URL-safe representation of the session cookie for public requests. */
export const injectSessionidToPublic = (client: IGClient, url: string): string => {
    const value = sessionid(client)
    if (!value) return url
    const parsed = new URL(url)
    parsed.searchParams.set('sessionid', value)
    return parsed.toString()
}

const firstJsonValue = (input: unknown, key: string): unknown => {
    let found: unknown
    const visit = (value: unknown): void => {
        if (found !== undefined || value === null || value === undefined) return
        if (typeof value === 'string') {
            if (value.includes(key)) {
                try {
                    const parsed: unknown = JSON.parse(value)
                    if (asRecord(parsed)[key] !== undefined) found = asRecord(parsed)[key]
                } catch {
                    /* not a JSON payload */
                }
            }
            return
        }
        if (Array.isArray(value)) {
            for (const item of value) visit(item)
            return
        }
        if (typeof value === 'object') {
            const record = asRecord(value)
            if (record[key] !== undefined) found = record[key]
            else for (const item of Object.values(record)) visit(item)
        }
    }
    visit(input)
    return found
}

export const extractContextData = (input: unknown): ReferenceJsonRecord =>
    asRecord(firstJsonValue(input, 'context_data'))

export const extractLoginResponse = (input: unknown): ReferenceJsonRecord =>
    asRecord(firstJsonValue(input, 'login_response'))

export const extractTwoStepVerificationContext = (input: unknown): string => {
    const value = firstJsonValue(input, 'two_step_verification_context')
    return typeof value === 'string' ? value : ''
}

export const extractAac = (input: unknown): string => {
    const value = firstJsonValue(input, 'aac')
    return typeof value === 'string' ? value : ''
}

export const extractMessages = (input: unknown): string[] => {
    const messages: string[] = []
    const visit = (value: unknown): void => {
        if (typeof value === 'string') {
            if (value.trim()) messages.push(value.trim())
            return
        }
        if (Array.isArray(value)) value.forEach(visit)
        else if (value && typeof value === 'object') Object.values(asRecord(value)).forEach(visit)
    }
    visit(input)
    return [...new Set(messages)]
}

export const mediaPk = (media: ReferenceJsonRecord): string =>
    String(media.pk ?? media.id ?? media.media_id ?? '')

export const mediaCodeFromPk = (pk: string | number | bigint): string => encodeShortcode(pk)

export const mediaPkFromCode = (code: string): string => String(decodeShortcode(code))

export const storyPkFromUrl = (url: string): string => {
    const match = new URL(url).pathname.match(/\/stories\/[^/]+\/(\d+)/)
    if (!match) throw new InstagramError('Story pk was not found in URL')
    return match[1]
}

export const highlightPkFromUrl = (url: string): string => {
    const match = new URL(url).pathname.match(/\/highlights\/([^/]+)/)
    if (!match) throw new InstagramError('Highlight pk was not found in URL')
    return match[1].replace(/^highlight:/, '')
}

/**
 * Adapt an eager coordinator collection to the reference implementation's lazy iterator.
 * The page fetcher is replaced by one bounded fetch because the typed
 * coordinators already perform internal pagination.
 */
export const iterateCollection = async function* <T>(
    fetchAll: (amount: number) => Promise<readonly T[]>,
    amount = 0,
    pageSize = 0,
    cursor: string | null = null,
    key?: (item: T) => unknown
): AsyncGenerator<T> {
    if (cursor) return
    const items = await fetchAll(pageSize && amount ? Math.min(pageSize, amount) : amount)
    let yielded = 0
    const seen = new Set<unknown>()
    for (const item of items) {
        if (amount && yielded >= amount) return
        const identity = key?.(item)
        if (identity !== undefined && seen.has(identity)) continue
        if (identity !== undefined) seen.add(identity)
        yield item
        yielded += 1
    }
}

export const iterUserMedias = (
    client: IGClient,
    userId: string | number,
    amount = 0,
    pageSize = 0
): AsyncGenerator<ReferenceJsonRecord> =>
    iterateCollection((count) => client.posts.userMedias(userId, count), amount, pageSize)

export const iterUserFollowersV1 = (
    client: IGClient,
    userId: string | number,
    amount = 0,
    pageSize = 0
): AsyncGenerator<ReferenceJsonRecord> =>
    iterateCollection((count) => client.users.followers(userId, count), amount, pageSize)

export const iterUserFollowingV1 = (
    client: IGClient,
    userId: string | number,
    amount = 0,
    pageSize = 0
): AsyncGenerator<ReferenceJsonRecord> =>
    iterateCollection((count) => client.users.following(userId, count), amount, pageSize)

export const getComments = (
    client: IGClient,
    mediaId: string | number,
    amount = 0
): Promise<ReferenceJsonRecord[]> => client.comments.list(mediaId, amount)

export const getNoteByUser = async (
    client: IGClient,
    userId: string | number
): Promise<ReferenceJsonRecord | null> => {
    const notes = await client.notes.list()
    return (
        notes.find((note) => String(note.user_id ?? asRecord(note.user).pk) === String(userId)) ??
        null
    )
}

export const getNoteTextByUser = async (
    client: IGClient,
    userId: string | number
): Promise<string | null> => {
    const note = await getNoteByUser(client, userId)
    return note ? String(note.text ?? '') : null
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export const byteSecret = (secret: string): Uint8Array => {
    const clean = secret.trim().toUpperCase().replace(/=+$/, '')
    let bits = 0
    let value = 0
    const bytes: number[] = []
    for (const char of clean) {
        const index = BASE32_ALPHABET.indexOf(char)
        if (index < 0) throw new InstagramError('Invalid base32 secret')
        value = (value << 5) | index
        bits += 5
        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 0xff)
            bits -= 8
        }
    }
    return Uint8Array.from(bytes)
}

export const intToBytestring = (value: number): Uint8Array => {
    const bytes = new Uint8Array(8)
    let remaining = BigInt(value)
    for (let index = 7; index >= 0; index -= 1) {
        bytes[index] = Number(remaining & 0xffn)
        remaining >>= 8n
    }
    return bytes
}

export const generateOtp = (secret: string, timestampSeconds = Date.now() / 1000): string =>
    clientTotp(secret, timestampSeconds)

/** Standalone TOTP implementation used when no client instance is available. */
export const clientTotp = (secret: string, timestampSeconds = Date.now() / 1000): string => {
    const counter = Math.floor(timestampSeconds / 30)
    const buffer = intToBytestring(counter)
    const digest = createHash('sha1')
        .update(Buffer.from(byteSecret(secret)))
        .update(Buffer.from(buffer))
        .digest()
    const offset = digest[digest.length - 1] & 0x0f
    const code =
        ((digest[offset] & 0x7f) << 24) |
        (digest[offset + 1] << 16) |
        (digest[offset + 2] << 8) |
        digest[offset + 3]
    return String(code % 1_000_000).padStart(6, '0')
}

export const totpGenerateCode = (
    client: IGClient,
    secret: string,
    timestampSeconds?: number
): string => {
    try {
        return client.authExtra.generateTotp(secret, timestampSeconds)
    } catch {
        return clientTotp(secret, timestampSeconds)
    }
}

export const usdidGenerate = async (client: IGClient): Promise<boolean> =>
    client.authFlow.usdidRegister()

export const usdidHeader = (client: IGClient): string => {
    const data = asRecord(sessionOf(client))
    return typeof data.usdidHeader === 'string' ? data.usdidHeader : ''
}

export const setUsdidSettings = (client: IGClient, settings: ReferenceJsonRecord): void => {
    void client.importSettings(settings)
}

export const getUsdidSettings = (client: IGClient): ReferenceJsonRecord => {
    const session = sessionOf(client)
    return Object.fromEntries(
        ['usdid', 'usdidKid', 'usdidPrivateKey', 'usdidRegistered', 'usdidHeader']
            .filter((key) => session[key] !== undefined)
            .map((key) => [key, session[key]])
    )
}

export const usdidPublicKeyDer = async (client: IGClient): Promise<string> => {
    const settings = getUsdidSettings(client)
    const privateKey = settings.usdidPrivateKey
    if (typeof privateKey !== 'string' || !privateKey) {
        throw new UnsupportedError('USDID private key is not available in the current session')
    }
    const { createPrivateKey } = await import('node:crypto')
    return createPrivateKey(privateKey).export({ type: 'spki', format: 'der' }).toString('base64')
}

export const usdidRegistrationToken = async (client: IGClient): Promise<string> => {
    const settings = getUsdidSettings(client)
    const privateKey = settings.usdidPrivateKey
    const usdid = settings.usdid
    const kid = settings.usdidKid
    if (typeof privateKey !== 'string' || typeof usdid !== 'string' || typeof kid !== 'string') {
        throw new UnsupportedError('USDID registration requires a generated device identity')
    }
    const { createPrivateKey, createSign } = await import('node:crypto')
    const payload = compactJson({ usdid, kid, iat: Math.floor(Date.now() / 1000) })
    const signer = createSign('SHA256')
    signer.update(payload)
    const signature = signer.sign(createPrivateKey(privateKey), 'base64url')
    return `${Buffer.from(payload).toString('base64url')}.${signature}`
}

export const attestationParams = (client: IGClient): ReferenceJsonRecord => {
    const session = sessionOf(client)
    return {
        bloks_versioning_id: asRecord(session.deviceSettings).bloksVersioningId ?? '',
        attestation_challenge_nonce: session.attestationChallengeNonce ?? '',
        attestation_key_nonce: session.attestationKeyNonce ?? ''
    }
}

export const requestAttestation = (
    client: IGClient,
    deviceToken: string
): Promise<ReferenceJsonRecord> => client.authExtra.attestation(deviceToken)

export const challengeResolve = (
    client: IGClient,
    challengeUrl: string,
    fields: ReferenceJsonRecord = {}
): Promise<ReferenceJsonRecord> => client.authExtra.challengeResolve(challengeUrl, fields)

export const challengeResolveNewPasswordForm = (
    client: IGClient,
    token: string,
    newPassword: string
): Promise<boolean> => client.authFlow.resetPassword(token, newPassword)

export const handleChallengeResult = (
    client: IGClient,
    challengeUrl: string,
    fields: ReferenceJsonRecord = {}
): Promise<ReferenceJsonRecord> => challengeResolve(client, challengeUrl, fields)

export const realtimeClient = (client: IGClient) => client.realtime.client()
export const fbnsClient = (client: IGClient) => client.realtime.push()
export const realtimeOn = (
    client: IGClient,
    event: string | symbol,
    listener: (...args: unknown[]) => void
): IGClient => client.realtime.on(event, listener) as unknown as IGClient
export const fbnsOn = realtimeOn

/** Redacted credential summary; this helper never emits secrets or tokens. */
export const dumpInstaman = (client: IGClient): string => {
    const session = sessionOf(client)
    const uuids = asRecord(session.uuids)
    const header = [uuids.androidDeviceId, uuids.uuid, uuids.phoneId, uuids.clientSessionId]
        .filter(Boolean)
        .join(';')
    return `${header}|${client.userAgent}|user=<redacted>|sessionid=<redacted>|authorization=<redacted>`
}

export const locationStoryStickerId = async (
    client: IGClient,
    locationPk: string | number
): Promise<ReferenceJsonRecord> =>
    asRecord(await client.lowlevel.request(`locations/${locationPk}/story_sticker_ids/`))

export const manualInputCode = async (prompt: () => string | Promise<string>): Promise<string> => {
    const value = await prompt()
    if (!value.trim()) throw new InstagramError('Verification code is required')
    return value.trim()
}

export const manualChangePassword = async (
    prompt: () => string | Promise<string>
): Promise<string> => {
    const value = await prompt()
    if (!value) throw new InstagramError('Password is required')
    return value
}

export const signedRequest = (data: ReferenceJsonRecord): string => signedBody(data)

export const coerceIdList = (value: string | number | bigint | Array<string | number | bigint>) =>
    idList(value)

export const nestedValue = (
    data: unknown,
    path: ReadonlyArray<string | number>,
    fallback: unknown = null
): unknown => {
    let current: unknown = data
    for (const key of path) {
        if (Array.isArray(current)) current = typeof key === 'number' ? current[key] : undefined
        else if (current && typeof current === 'object') current = asRecord(current)[String(key)]
        else return fallback
    }
    return current ?? fallback
}

export const collectionValues = (value: unknown): unknown[] => asArray(value)

/** Reference method aliases retained under their Bloks-prefixed names. */
export const bloksExtractContextData = extractContextData
export const bloksExtractLoginResponse = extractLoginResponse
export const bloksExtractTwoStepVerificationContext = extractTwoStepVerificationContext
export const bloksExtractAac = extractAac
export const bloksApplyLoginResponse = (
    client: IGClient,
    payload: ReferenceJsonRecord
): ReferenceJsonRecord => {
    void client
    return asRecord(payload.login_response ?? asRecord(payload.response).login_response)
}
export const bloksCaaLoginNeedsTwoStep = (payload: ReferenceJsonRecord): boolean =>
    extractTwoStepVerificationContext(payload).length > 0 ||
    JSON.stringify(payload).includes('two_step_verification_context')

export const cookiesDict = cookieDict
export const setCookies = async (
    client: IGClient,
    cookies: Record<string, string>
): Promise<boolean> => {
    await client.importSettings({ ...getSettings(client), cookies })
    return true
}

export const setCountryCode = (client: IGClient, countryCode: number): void =>
    client.setCountry(String(settingsOf(client).country ?? 'US'), countryCode)

export const setPublicUserAgent = (client: IGClient, userAgent: string): void => {
    void client.importSettings({ ...getSettings(client), publicUserAgent: userAgent })
}

export const setPublicTransport = (
    client: IGClient,
    transport: string,
    impersonate?: string
): void => {
    setRetryConfig(client, {
        publicTransport: transport,
        ...(impersonate ? { publicTransportImpersonate: impersonate } : {})
    })
}

export const closeAll = async (client: IGClient): Promise<void> => {
    await client.realtime.disconnect()
}

export const publicLookup = (client: IGClient, username: string): Promise<ReferenceJsonRecord> =>
    client.users.infoByUsername(username)

export const privateLookup = (
    client: IGClient,
    userId: string | number
): Promise<ReferenceJsonRecord> => client.users.info(userId)

export const resolve = publicLookup
export const gen = (value: string | number | bigint): string => encodeShortcode(value)
export const isSeen = (thread: ReferenceJsonRecord): boolean => thread.is_seen === true

export const iterHashtagMedias = (
    client: IGClient,
    name: string,
    amount = 0,
    pageSize = 0
): AsyncGenerator<ReferenceJsonRecord> =>
    iterateCollection((count) => client.discovery.hashtagMedias(name, count), amount, pageSize)

export const clipMusicExtraData = (
    trackId: string | number,
    extra: ReferenceJsonRecord = {}
): ReferenceJsonRecord => ({
    music_info: { pk: String(trackId) },
    ...extra
})

export const storyMusicExtraData = (
    trackId: string | number,
    extra: ReferenceJsonRecord = {}
): ReferenceJsonRecord => ({ music_info: { pk: String(trackId) }, ...extra })

export const validateExternalUrl = (value: unknown): string => {
    if (value === undefined || value === null || value === '') return ''
    const url = new URL(String(value))
    if (!/^https?:$/.test(url.protocol)) throw new InstagramError('Invalid external URL')
    return url.toString()
}

export const validateUrlFields = (data: ReferenceJsonRecord): ReferenceJsonRecord => {
    const result = { ...data }
    for (const key of ['target_url', 'preview_url']) {
        if (typeof result[key] === 'string' && result[key]) {
            result[key] = validateExternalUrl(result[key])
        }
    }
    return result
}

/** Continuation/registration helpers exposed by reference implementation/secondary.py. */
export const continuation = async (
    client: IGClient,
    endpoint: string,
    payload: ReferenceJsonRecord = {}
): Promise<ReferenceJsonRecord> =>
    asRecord(await client.lowlevel.request(endpoint, { method: 'POST', data: payload }))

export const registration = async (
    client: IGClient,
    endpoint: string,
    payload: ReferenceJsonRecord = {}
): Promise<ReferenceJsonRecord> => continuation(client, endpoint, payload)

export const newClientContext = (client: IGClient): ReferenceJsonRecord => ({
    ...baseHeaders(client),
    cookies: cookieDict(client)
})

export const fromClient = (client: IGClient): ReferenceJsonRecord => getSettings(client)

export const setCountry = (client: IGClient, country: string, countryCode?: number): void =>
    client.setCountry(country, countryCode)

export const setDevice = (client: IGClient, device: ReferenceJsonRecord): void =>
    client.setDevice(device as Parameters<IGClient['setDevice']>[0])

export const setLocale = (client: IGClient, locale: string): void => client.setLocale(locale)
