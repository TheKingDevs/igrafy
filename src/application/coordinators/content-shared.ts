import type { JsonRecord } from '@utils/record.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort, PrivateRequestOptions } from '@application/ports/private-api.js'
import { withDefaultData } from '@application/ports/private-api.js'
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
    return typeof next === 'string' && next.length > 0 ? next : undefined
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
    const limit = amount === undefined ? undefined : Math.max(0, amount)
    if (limit === 0) return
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
