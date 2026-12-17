import type { JsonRecord } from '@utils/record.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort, PrivateRequestOptions } from '@application/ports/private-api.js'
import { withActionData, withDefaultData } from '@application/ports/private-api.js'
import type { DeviceSettings } from '@domain/types/device.js'
import { asArray, asRecord, decodeShortcode, encodeShortcode, generateUuid } from '@shared/utils.js'

export interface ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export type { JsonRecord } from '@utils/record.js'

export const ok = (value: unknown): boolean => asRecord(value).status === 'ok'

export const asJsonRecord = (value: unknown): JsonRecord => asRecord(value)

export const asJsonRecords = (value: unknown): JsonRecord[] =>
    asArray(value).map((item) => asRecord(item))

export const getSessionIds = (
    session: SessionData
): { uuid: string; androidDeviceId: string; phoneId: string; userId: string } => ({
    uuid: session.uuids.uuid,
    androidDeviceId: session.uuids.androidDeviceId,
    phoneId: session.uuids.phoneId,
    userId: session.userId ?? ''
})

export const withSessionDefaults = (
    session: SessionData,
    data: Record<string, unknown> = {}
): Record<string, unknown> =>
    withDefaultData(data, session.uuids.uuid, session.uuids.androidDeviceId)

export const request = async (
    api: PrivateApiPort,
    endpoint: string,
    data: Record<string, unknown> = {},
    options: PrivateRequestOptions = {}
): Promise<JsonRecord> => {
    const response = await api.request(endpoint, { ...options, data })
    return asRecord(response)
}

export const get = async (
    api: PrivateApiPort,
    endpoint: string,
    params: Record<string, string | number | boolean | undefined | null> = {},
    options: PrivateRequestOptions = {}
): Promise<JsonRecord> => {
    const response = await api.request(endpoint, { ...options, method: 'GET', params })
    return asRecord(response)
}

export const post = async (
    api: PrivateApiPort,
    endpoint: string,
    data: Record<string, unknown> = {},
    options: PrivateRequestOptions = {}
): Promise<JsonRecord> => {
    const response = await api.request(endpoint, { ...options, method: 'POST', data })
    return asRecord(response)
}

export const postWithDefaults = async (
    deps: ContentCoordinatorDependencies,
    endpoint: string,
    data: Record<string, unknown> = {},
    options: PrivateRequestOptions = {}
): Promise<JsonRecord> => post(deps.api, endpoint, withSessionDefaults(deps.session, data), options)

/**
 * POST an action payload (like/save/follow style): the complete action
 * fields from {@link withActionData} (`radio_type`, `_uuid`, `device_id`)
 * plus `_uid` when the session is signed in. Signed by default.
 */
export const postWithAction = async (
    deps: ContentCoordinatorDependencies,
    endpoint: string,
    data: Record<string, unknown> = {},
    options: PrivateRequestOptions = {}
): Promise<JsonRecord> => {
    const action = withActionData(data, deps.session.uuids.uuid, deps.session.uuids.androidDeviceId)
    if (deps.session.userId && action._uid === undefined) action._uid = String(deps.session.userId)
    return post(deps.api, endpoint, action, options)
}

/** Wire-format `device` object: snake_case keys only, as the app sends. */
export const devicePayload = (device: DeviceSettings): JsonRecord => ({
    manufacturer: device.manufacturer,
    model: device.model,
    android_version: device.androidVersion,
    android_release: device.androidRelease
})

/**
 * Serialize a configure `location` as a JSON string. A location carrying
 * only a pk/id is rejected: the configure payload needs the place itself
 * (name and/or coordinates, plus external identity when known), and a
 * bare pk would silently publish without the intended place.
 */
export const serializeLocation = (
    location: Record<string, unknown> | null | undefined
): string | null => {
    if (location === undefined || location === null) return null
    const record = asRecord(location)
    const nested = asRecord(record.location)
    const source = Object.keys(nested).length > 0 ? { ...nested, ...record } : record
    const hasName = typeof source.name === 'string' && source.name.trim().length > 0
    const lat = source.lat ?? source.latitude
    const lng = source.lng ?? source.longitude
    const hasCoords =
        typeof lat === 'number' &&
        Number.isFinite(lat) &&
        typeof lng === 'number' &&
        Number.isFinite(lng)
    const hasExternal =
        (typeof source.external_id === 'string' && source.external_id.length > 0) ||
        typeof source.external_id === 'number'
    if (!hasName && !hasCoords && !hasExternal) {
        throw new TypeError(
            'location requires a place (name and/or lat/lng, or external_id); a bare pk/id is not accepted'
        )
    }
    const payload: JsonRecord = {}
    if (hasName) payload.name = source.name
    if (typeof source.address === 'string') payload.address = source.address
    if (hasCoords) {
        payload.lat = lat
        payload.lng = lng
    }
    if (hasExternal) payload.external_id = source.external_id
    if (typeof source.external_id_source === 'string') {
        payload.external_id_source = source.external_id_source
    }
    return JSON.stringify(payload)
}

/** Explicit cross-post destination; discovery is never implicit here. */
export interface CrosspostDestination {
    readonly destinationId: string | number
    readonly destinationType?: string
    readonly validationBypass?: ReadonlyArray<string>
}

/** Opt-in publishing fields shared by the upload configure payloads. */
export interface PublishOptions {
    /** Scheduled publish time (Date, ISO string, or Unix seconds/ms). */
    readonly scheduleAt?: Date | string | number
    /** Collaborator user ids to invite as coauthors. */
    readonly coauthorUserIds?: ReadonlyArray<string | number>
    /**
     * Cross-post to Facebook. `true` requires `facebookDestinationId`;
     * an object carries its own explicit `destinationId`.
     */
    readonly shareToFacebook?: boolean | CrosspostDestination
    readonly facebookDestinationId?: string | number
    readonly facebookDestinationType?: string
    /** Cross-post to Threads; same explicit-destination rule. */
    readonly shareToThreads?: boolean | CrosspostDestination
    readonly threadsDestinationId?: string | number
}

const scheduleSeconds = (value: Date | string | number): number => {
    const ms =
        value instanceof Date
            ? value.getTime()
            : typeof value === 'number'
              ? value > 1e12
                  ? value
                  : value * 1000
              : Date.parse(value)
    if (!Number.isFinite(ms) || ms <= 0) {
        throw new TypeError('scheduleAt must be a valid date or Unix timestamp')
    }
    return Math.floor(ms / 1000)
}

const crosspostFields = (
    kind: 'facebook' | 'threads',
    share: boolean | CrosspostDestination | undefined,
    explicitId: string | number | undefined,
    explicitType: string | undefined
): JsonRecord => {
    if (share === undefined || share === false) return {}
    const destination = typeof share === 'object' ? share : undefined
    const destinationId = destination?.destinationId ?? explicitId
    if (destinationId === undefined || String(destinationId).length === 0) {
        throw new TypeError(
            `shareTo${kind === 'facebook' ? 'Facebook' : 'Threads'} requires an explicit destinationId`
        )
    }
    if (kind === 'facebook') {
        const fields: JsonRecord = {
            share_to_facebook: '1',
            no_token_crosspost: '1',
            share_to_fb_destination_id: String(destinationId),
            attempt_id: generateUuid()
        }
        const type = destination?.destinationType ?? explicitType
        if (type)
            fields.share_to_fb_destination_type = String(type).toUpperCase().replace(/^FB_/, '')
        if (destination?.validationBypass?.length) {
            fields.share_to_facebook_validation_bypass = [...destination.validationBypass]
        }
        return fields
    }
    const fields: JsonRecord = {
        share_to_threads: '1',
        share_to_threads_destination_id: String(destinationId),
        attempt_id: generateUuid()
    }
    if (destination?.validationBypass?.length) {
        fields.share_to_threads_validation_bypass = [...destination.validationBypass]
    }
    return fields
}

/**
 * Build the opt-in configure fields for scheduling, coauthor invites and
 * cross-posting. With no options set this returns `{}`, so the default
 * configure payload is unchanged.
 */
export const publishFields = (options: PublishOptions): JsonRecord => {
    const fields: JsonRecord = {}
    if (options.scheduleAt !== undefined) {
        fields.schedule_at = scheduleSeconds(options.scheduleAt)
    }
    if (options.coauthorUserIds?.length) {
        fields.invite_coauthor_user_ids = options.coauthorUserIds.map((id) => String(id))
    }
    Object.assign(
        fields,
        crosspostFields(
            'facebook',
            options.shareToFacebook,
            options.facebookDestinationId,
            options.facebookDestinationType
        ),
        crosspostFields('threads', options.shareToThreads, options.threadsDestinationId, undefined)
    )
    return fields
}

export const extractItems = (value: unknown, keys: readonly string[] = ['items']): JsonRecord[] => {
    const record = asRecord(value)
    for (const key of keys) {
        const items = record[key]
        if (Array.isArray(items)) return asJsonRecords(items)
    }
    if (Array.isArray(value)) return asJsonRecords(value)
    return []
}

export const extractNextMaxId = (value: unknown): string | undefined => {
    const record = asRecord(value)
    const next = record.next_max_id ?? record.nextMaxId ?? record.max_id
    if (typeof next === 'string') return next.length > 0 ? next : undefined
    if (typeof next === 'number' && Number.isFinite(next)) return String(next)
    if (typeof next === 'bigint') return next.toString()
    return undefined
}

/** One page of a cursor-paginated feed. */
export interface Page<T> {
    readonly items: T[]
    /** Cursor for the next page, when the server returned one. */
    readonly nextMaxId?: string
}

/**
 * Lazily fetch a cursor-paginated feed, yielding one {@link Page} per
 * request. Stops at `amount` items, on a repeated/empty cursor, after 200
 * pages, or when a page comes back empty — the same stopping rules as
 * {@link paginate}.
 */
export async function* paginateAsync(
    fetchPage: (maxId?: string) => Promise<JsonRecord>,
    amount: number | undefined,
    keys: readonly string[] = ['items'],
    nextKeyCandidates: readonly string[] = ['next_max_id', 'nextMaxId']
): AsyncGenerator<Page<JsonRecord>, void, undefined> {
    // Uniform amount semantics: omitted or 0 means all available.
    const limit = amount === undefined || amount === 0 ? undefined : Math.max(0, amount)
    let remaining = limit
    let maxId: string | undefined
    const seenCursors = new Set<string>()
    let pages = 0
    const maxPages = 200

    while (pages++ < maxPages) {
        const page = await fetchPage(maxId)
        let items = extractItems(page, keys)
        if (items.length === 0) {
            for (const key of nextKeyCandidates) {
                const nested = asRecord(page[key])
                if (Object.keys(nested).length > 0) {
                    items = extractItems(nested, keys)
                    if (items.length > 0) break
                }
            }
        }
        if (items.length === 0) return
        if (remaining !== undefined) items = items.slice(0, remaining)

        let next: string | undefined
        for (const key of nextKeyCandidates) {
            const value = asRecord(page)[key]
            if (typeof value === 'string' && value.length > 0) {
                next = value
                break
            }
            if (typeof value === 'number' && Number.isFinite(value)) {
                next = String(value)
                break
            }
        }
        yield { items, nextMaxId: next }
        if (remaining !== undefined) {
            remaining -= items.length
            if (remaining <= 0) return
        }
        if (!next || seenCursors.has(next)) return
        seenCursors.add(next)
        maxId = next
    }
}

export const paginate = async (
    fetchPage: (maxId?: string) => Promise<JsonRecord>,
    amount: number | undefined,
    keys: readonly string[] = ['items'],
    nextKeyCandidates: readonly string[] = ['next_max_id', 'nextMaxId']
): Promise<JsonRecord[]> => {
    const results: JsonRecord[] = []
    for await (const page of paginateAsync(fetchPage, amount, keys, nextKeyCandidates)) {
        results.push(...page.items)
    }
    return results
}

export const mediaIdToPk = (value: string | number | bigint): string => {
    const raw = String(value)
    return raw.includes('_') ? raw.split('_')[0] : raw
}

export const pkToMediaId = (pk: string | number | bigint): string => String(pk)

export const encodePkToCode = (pk: string | number | bigint): string =>
    encodeShortcode(mediaIdToPk(pk))

export const decodeCodeToPk = (code: string): string =>
    decodeShortcode(code.slice(0, 11)).toString()

export const extractPkFromUrl = (url: string): string => {
    const match = /\/(?:p|reel|tv|reels)\/([^/?#]+)/.exec(url)
    if (!match?.[1]) {
        throw new Error(`Unable to extract media code from URL: ${url}`)
    }
    return decodeCodeToPk(match[1])
}

export const extractHighlightPkFromUrl = (url: string): string => {
    const match = /\/stories\/highlights\/(\d+)/.exec(url)
    if (!match?.[1]) {
        throw new Error(`Unable to extract highlight pk from URL: ${url}`)
    }
    return match[1]
}

export const boolFromStatus = (value: unknown): boolean => ok(value)

export const randomUuid = (): string => generateUuid()
