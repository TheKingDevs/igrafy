import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { PublicApiPort } from '@application/ports/public-api.js'
import { INSTAGRAM_PUBLIC_GRAPHQL_URL, INSTAGRAM_WWW_URL } from '@shared/instagram-links.js'
import { asArray, asRecord, compactJson } from '@shared/utils.js'
import { get, type JsonRecord } from './content-shared.js'

/**
 * One page of a chunk/paginated variant plus the opaque cursor for the next
 * page. Pass `nextMaxId` back to the same chunk method until it is absent;
 * cursors are route-specific and must not be mixed between variants.
 */
export interface ChunkPage<T = JsonRecord> {
    readonly items: T[]
    readonly nextMaxId?: string
}

/** Whether the session carries credentials usable on the private surface. */
export const hasPrivateAuth = (session: SessionData): boolean =>
    Boolean(session.userId || session.authorization || session.cookies.sessionid)

/** Whether a saved web session cookie is available for web GraphQL calls. */
export const hasSavedWebSession = (session: SessionData): boolean =>
    Boolean(session.cookies.sessionid)

/**
 * Normalize a server cursor to its exact string form. Numeric cursors are
 * preserved digit-for-digit (never dropped, never rounded through a
 * float when they arrive as strings); empty/absent cursors are `undefined`.
 */
export const cursorString = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value ? value : undefined
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    if (typeof value === 'bigint') return value.toString()
    return undefined
}

/**
 * Drain a chunk method into a flat list, stopping at `amount` items, on an
 * empty page, or on a repeated/absent cursor (at most 200 pages).
 *
 * Amount semantics are uniform across the client: `amount` omitted or
 * `0` means "all available"; a positive amount caps the result. Items
 * repeated across pages (same `pk`/`id`) are deduplicated.
 */
export const collectChunks = async (
    fetchChunk: (cursor?: string) => Promise<ChunkPage>,
    amount?: number
): Promise<JsonRecord[]> => {
    const limit = amount === undefined || amount === 0 ? undefined : Math.max(0, amount)
    if (limit === 0) return []
    const items: JsonRecord[] = []
    const seenCursors = new Set<string>()
    const seenItems = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < 200; page += 1) {
        const chunk = await fetchChunk(cursor)
        for (const item of chunk.items) {
            const key = item.pk ?? item.id
            if (typeof key === 'string' || typeof key === 'number') {
                const marker = String(key)
                if (seenItems.has(marker)) continue
                seenItems.add(marker)
            }
            items.push(item)
        }
        if (limit !== undefined && items.length >= limit) return items.slice(0, limit)
        if (!chunk.items.length || !chunk.nextMaxId || seenCursors.has(chunk.nextMaxId)) break
        seenCursors.add(chunk.nextMaxId)
        cursor = chunk.nextMaxId
    }
    return limit === undefined ? items : items.slice(0, limit)
}

/** Slice to a positive `amount`; omitted/`0` keeps everything (see above). */
export const sliceAmount = (items: JsonRecord[], amount?: number): JsonRecord[] =>
    amount === undefined || amount === 0 ? items : items.slice(0, Math.max(0, amount))

/** Read a nested record by path, returning `{}` when any step is missing. */
export const nestedRecord = (value: unknown, ...path: readonly string[]): JsonRecord => {
    let current: unknown = value
    for (const key of path) current = asRecord(current)[key]
    return asRecord(current)
}

/** Extract `edges[].node` records from a GraphQL connection object. */
export const edgeNodes = (connection: JsonRecord): JsonRecord[] =>
    asArray(connection.edges)
        .map((edge) => asRecord(asRecord(edge).node))
        .filter((node) => Object.keys(node).length > 0)

/** Next cursor from a GraphQL `page_info`, only when another page exists. */
export const pageInfoCursor = (connection: JsonRecord): string | undefined => {
    const pageInfo = asRecord(connection.page_info)
    if (pageInfo.has_next_page !== true) return undefined
    const cursor = pageInfo.end_cursor
    return typeof cursor === 'string' && cursor ? cursor : undefined
}

/** Encode a composite sections cursor the way the mobile sections routes do. */
export const encodeSectionsCursor = (parts: readonly unknown[]): string =>
    Buffer.from(JSON.stringify(parts), 'utf8').toString('base64')

/** Decode a composite sections cursor; throws on a malformed cursor. */
export const decodeSectionsCursor = (cursor: string, expectedParts: number): unknown[] => {
    let parsed: unknown
    try {
        parsed = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8')) as unknown
    } catch {
        throw new Error('Wrong cursor: pass back the cursor returned by the same chunk method')
    }
    if (!Array.isArray(parsed) || parsed.length !== expectedParts) {
        throw new Error('Wrong cursor: pass back the cursor returned by the same chunk method')
    }
    return parsed
}

const WEB_APP_ID = '936619743392459'

/**
 * Run a legacy web GraphQL `query_hash` query and return its `data` object.
 * Session cookies ride along through the private transport, matching the
 * existing web-profile helper; no extra dependency is involved.
 */
export const publicGraphqlQueryHash = async (
    api: PrivateApiPort,
    session: SessionData,
    queryHash: string,
    variables: JsonRecord,
    referer: string = INSTAGRAM_WWW_URL
): Promise<JsonRecord> => {
    const headers: Record<string, string> = {
        Accept: '*/*',
        Referer: referer,
        'X-IG-App-ID': WEB_APP_ID
    }
    const csrfToken = session.cookies.csrftoken
    if (csrfToken) headers['X-CSRFToken'] = csrfToken
    const response = await get(
        api,
        'graphql/query',
        { query_hash: queryHash, variables: compactJson(variables) },
        { url: INSTAGRAM_PUBLIC_GRAPHQL_URL, signed: false, headers }
    )
    if (response.status !== undefined && response.status !== 'ok') {
        throw new Error(
            `GraphQL query_hash request failed: ${String(response.message ?? response.status)}`
        )
    }
    const data = asRecord(response.data)
    if (Object.keys(data).length === 0) {
        const errors = asArray(response.errors)
        const first = asRecord(errors[0])
        const detail = first.summary ?? first.description ?? first.message
        throw new Error(
            detail
                ? `GraphQL query_hash request failed: ${String(detail)}`
                : 'Missing data in GraphQL query_hash response'
        )
    }
    return data
}

/**
 * Run a web doc-id GraphQL query through the injected public API port, which
 * owns the `lsd`/`fb_dtsg` bootstrap. Throws a clear error when the
 * coordinator was built without that port (client wiring supplies it).
 */
export const requirePublicApi = (
    publicApi: PublicApiPort | undefined,
    method: string
): PublicApiPort => {
    if (!publicApi) {
        throw new Error(`${method} requires a PublicApi instance (saved web session)`)
    }
    return publicApi
}
