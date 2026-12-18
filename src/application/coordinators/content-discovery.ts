import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { PublicApiPort } from '@application/ports/public-api.js'
import { IGTrack } from '@domain/entities/track.js'
import { asArray, asRecord, generateUuid } from '@shared/utils.js'
import { compactJson } from '@utils/json.js'
import { INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL } from '@shared/instagram-links.js'
import { ExploreCoordinator } from './content-explore.js'
import {
    collectChunks,
    decodeSectionsCursor,
    edgeNodes,
    encodeSectionsCursor,
    hasPrivateAuth,
    hasSavedWebSession,
    nestedRecord,
    pageInfoCursor,
    publicGraphqlQueryHash,
    sliceAmount,
    type ChunkPage
} from './content-chunk.js'
import {
    boolFromStatus,
    get,
    post,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface DiscoveryCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
    /** Login-free web helper used by `webSearchUsers`. */
    readonly publicApi?: PublicApiPort
}

const WEB_SEARCH_USERS_DOC_ID = '27706427925724183'
const WEB_SEARCH_USERS_FRIENDLY_NAME = 'PolarisSearchBoxRefetchableQuery'
const TOP_SERP_DOC_ID = '418531681916451609839969517761'
const TOP_SERP_FRIENDLY_NAME = 'TopSerpQuery'
const TOP_SERP_ROOT_FIELD = 'xdt_fbsearch__top_serp_graphql'
const PRIVATE_GRAPHQL_URL = 'https://i.instagram.com/graphql/query'
const LOCATION_WEB_PAGE_DOC_ID = '28572807415659320'
const LOCATION_WEB_PAGE_FRIENDLY_NAME = 'PolarisExploreLocationsContainerQuery'
const LOCATION_EDITOR_SEARCH_DOC_ID = '39936483222632937'
const LOCATION_EDITOR_SEARCH_FRIENDLY_NAME = 'PolarisAPILocationSearchQuery'
const HASHTAG_GQL_QUERY_HASH = 'f92f56d47dc7a55b606908374b43a314'

/** Tab keys accepted by the hashtag sections routes. */
export type HashtagTab = 'top' | 'recent' | 'clips'
/** Tab keys accepted by the location sections routes. */
export type LocationTab = 'ranked' | 'recent'
/** Provenance of a recovered location `external_id`. */
export type LocationExternalIdSource = 'facebook_places' | 'meta_places'

const normalizeHashtagName = (name: string): string => {
    const normalized = name.trim().replace(/^#+/, '').trim()
    if (!normalized) throw new TypeError('Hashtag name cannot be empty')
    return normalized
}

/** Trim, case-fold and collapse whitespace for strict place-name matching. */
const normalizePlaceName = (value: unknown): string =>
    typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : ''

const validCoordinate = (value: unknown, limit: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= -limit && value <= limit

/** Numeric-string pk comparison without float precision loss. */
const samePk = (left: unknown, right: unknown): boolean => {
    const normalize = (value: unknown): string => {
        if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
        if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
            return value.trim().replace(/^0+(?=\d)/, '')
        }
        return ''
    }
    const a = normalize(left)
    return a !== '' && a === normalize(right)
}

const isNotFoundError = (error: unknown): boolean => {
    const record = asRecord(error)
    return record.status === 404 || record.code === 404 || record.name === 'ClientNotFoundError'
}

/** Extract media records from a sections payload (hashtag/location shape). */
const sectionMedias = (sections: JsonRecord[]): JsonRecord[] => {
    const medias: JsonRecord[] = []
    for (const section of sections) {
        const layout = asRecord(section.layout_content)
        for (const key of ['medias', 'fill_items', 'one_by_two_item']) {
            const value = layout[key]
            const nodes = Array.isArray(value)
                ? value
                : key === 'one_by_two_item' && value
                  ? [value]
                  : []
            for (const node of nodes) {
                const media = asRecord(asRecord(node).media)
                if (Object.keys(media).length > 0) medias.push(media)
            }
        }
        if (Object.keys(layout).length === 0) {
            const media = asRecord(section.media)
            if (Object.keys(media).length > 0) medias.push(media)
        }
    }
    return medias
}
const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded; charset=UTF-8'

/** Opaque pagination cursor for `mediaSearchTopGqlChunk`. */
export interface MediaSearchTopCursor {
    readonly query: string
    readonly searchIds: readonly [string, string, string]
    readonly after: string
    readonly seenMedia: readonly string[]
    readonly seenCursors: readonly string[]
}

/** One page of mobile Top search media plus the cursor for the next page. */
export interface MediaSearchTopPage {
    readonly media: JsonRecord[]
    readonly cursor: MediaSearchTopCursor | null
}

/** Extract the leading media pk from a Top SERP item id (`pk_userPk`). */
const topSerpMediaPk = (item: JsonRecord): string => {
    const raw = String(item.pk ?? item.id ?? '')
    const pk = raw.split('_')[0] ?? ''
    return /^[0-9]+$/.test(pk) ? pk : ''
}

/** Drop user tags whose position is unusable, keeping valid `x`/`y`. */
const sanitizeTopSerpUserTags = (media: JsonRecord): JsonRecord => {
    const usertags = asRecord(media.usertags)
    const tags = asArray(usertags.in)
    if (!tags.length) return media
    const isValidPosition = (value: unknown): boolean =>
        Array.isArray(value) &&
        value.length === 2 &&
        value.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate))

    let changed = false
    const positioned: unknown[] = []
    for (const raw of tags) {
        if (!raw || typeof raw !== 'object') {
            positioned.push(raw)
            continue
        }
        const tag = { ...(raw as JsonRecord) }
        const fields = [tag.x, tag.y]
        const position = tag.position ?? fields
        if (isValidPosition(position)) {
            positioned.push(tag)
            continue
        }
        changed = true
        if (!('position' in tag)) continue
        if (!isValidPosition(fields)) continue
        delete tag.position
        positioned.push(tag)
    }
    if (!changed) return media
    return { ...media, usertags: { ...usertags, in: positioned } }
}

/** Build the TopSerpQuery variables accepted by the mobile GraphQL surface. */
const topSerpVariables = (
    query: string,
    searchIds: readonly [string, string, string],
    after?: string
): JsonRecord => {
    const variables: JsonRecord = {
        query,
        search_session_id: searchIds[0],
        serp_session_id: searchIds[1],
        journey_session_id: searchIds[2],
        turn_id: 0,
        skip_over_fetched_user_fields: false,
        should_include_media_overlay_info_in_lightweight: true,
        in_serp_interacted_media_ids: [],
        is_pagination_request: after !== undefined,
        should_fetch_timeline_in_skw: false,
        serp_origination_context: {
            serp_origination: 'keyboard',
            session_state: 'typeahead',
            keyword_context: 'null',
            cdd_ranking_token: null
        },
        is_incremental_delivery_enabled: false,
        enable_clips_metadata_in_light_media: false,
        include_profile_update_info: true,
        search_type: 'SEARCH',
        remove_view_count_from_lightweight: true,
        remove_unused_video_subtitles_status: true,
        include_journey_header: false,
        is_page_info_fetched_in_separate_chunk: true,
        remove_unused_deprecated_owner_counts: true,
        exclude_main_user_field: false,
        enable_pando_connection: false,
        num_media_to_fetch: 10,
        remove_unused_video_subtitles_confidence: true,
        lightweight_carousel_type: 'DELAYED_METADATA',
        delay_clips_viewer_fragment: true,
        search_surface: 'TOP_SERP',
        enable_tentpole_story_previews: true,
        exclude_pinned_posts: true,
        is_discovery_grid_enabled: true,
        exclude_caption_user_field: false,
        hcm_entrypoint: 'IG_SEARCH_TYPEAHEAD_KEYBOARD_SEND',
        lightweight_carousel_count: 1,
        include_clips_viewer_fragment: true,
        remove_unused_carousel_pending_post_count: true,
        remove_paid_partnership_and_subtitles_from_lightweight: true,
        enable_thumbnails_in_light_media: false,
        include_search_engine_attributes: false,
        remove_unused_views_on_grid_status: false,
        include_search_social_context: false,
        enable_serp_clips_viewer_deduplication: true
    }
    if (after !== undefined) variables.after = after
    return variables
}

export class DiscoveryCoordinator {
    private readonly exploreCoordinator: ExploreCoordinator

    public constructor(private readonly deps: DiscoveryCoordinatorDependencies) {
        this.exploreCoordinator = new ExploreCoordinator(deps)
    }

    public hashtagInfo(name: string): Promise<JsonRecord> {
        return this.hashtagInfoV1(name)
    }

    /** Hashtag info from the private `tags/{name}/info/` route. */
    public hashtagInfoV1(name: string): Promise<JsonRecord> {
        return get(this.deps.api, `tags/${encodeURIComponent(normalizeHashtagName(name))}/info/`)
    }

    /** Hashtag info (with its media connection) from the web GraphQL route. */
    public async hashtagInfoGql(
        name: string,
        amount = 12,
        endCursor?: string
    ): Promise<JsonRecord> {
        const normalized = normalizeHashtagName(name)
        const variables: JsonRecord = { tag_name: normalized, show_ranked: false, first: amount }
        if (endCursor) variables.after = endCursor
        const data = await publicGraphqlQueryHash(
            this.deps.api,
            this.deps.session,
            HASHTAG_GQL_QUERY_HASH,
            variables,
            `https://www.instagram.com/explore/tags/${encodeURIComponent(normalized)}/`
        )
        const hashtag = asRecord(data.hashtag)
        if (Object.keys(hashtag).length === 0) {
            throw new Error(`Hashtag not found: ${normalized}`)
        }
        return hashtag
    }

    /**
     * One page of hashtag section media plus its opaque cursor. The cursor
     * packs the sections `max_id`/`next_media_ids` pair; pass it back to this
     * same method (same tab) for the next page.
     */
    public async hashtagMediasV1Chunk(
        name: string,
        maxAmount = 27,
        tab: HashtagTab = 'top',
        maxId?: string
    ): Promise<ChunkPage> {
        const supportedTabs: readonly HashtagTab[] = ['top', 'recent', 'clips']
        if (!supportedTabs.includes(tab)) throw new Error(`Unsupported hashtag tab: ${tab}`)
        const recencyFilter: Record<string, string> = { top: 'default', recent: 'top_recent_posts' }
        const data: JsonRecord = {
            tab,
            media_recency_filter: recencyFilter[tab] ?? tab,
            include_persistent: 'false',
            rank_token: this.deps.session.uuids.uuid
        }
        if (maxId) {
            const [pageId, nextMediaIds] = decodeSectionsCursor(maxId, 2)
            data.max_id = pageId
            data.next_media_ids = JSON.stringify(nextMediaIds ?? [])
        }
        const response = await postWithDefaults(
            this.deps,
            `tags/${encodeURIComponent(normalizeHashtagName(name))}/sections/`,
            data,
            { signed: false }
        )
        const sections = asArray(response.sections).map((item) => asRecord(item))
        const medias = sectionMedias(sections)
        const items = sliceAmount(medias.length > 0 ? medias : sections, maxAmount || undefined)
        let nextMaxId: string | undefined
        if (response.more_available !== false && response.next_max_id) {
            nextMaxId = encodeSectionsCursor([response.next_max_id, response.next_media_ids ?? []])
        }
        return { items, nextMaxId }
    }

    /** All hashtag section media for a tab, drained through {@link hashtagMediasV1Chunk}. */
    public hashtagMediasV1(
        name: string,
        amount = 27,
        tab: HashtagTab = 'top'
    ): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.hashtagMediasV1Chunk(name, amount || 27, tab, cursor),
            amount || undefined
        )
    }

    public hashtagMedias(name: string, amount?: number, tab = 'top'): Promise<JsonRecord[]> {
        return this.hashtagMediasV1(name, amount ?? 0, tab as HashtagTab)
    }

    public hashtagMediasTop(name: string, amount?: number): Promise<JsonRecord[]> {
        return this.hashtagMedias(name, amount, 'top')
    }

    /** Top hashtag media from the private sections route. */
    public hashtagMediasTopV1(name: string, amount = 9): Promise<JsonRecord[]> {
        return this.hashtagMediasV1(name, amount, 'top')
    }

    public hashtagMediasRecent(name: string, amount?: number): Promise<JsonRecord[]> {
        return this.hashtagMedias(name, amount, 'recent')
    }

    /** Recent hashtag media from the private sections route. */
    public hashtagMediasRecentV1(name: string, amount = 27): Promise<JsonRecord[]> {
        return this.hashtagMediasV1(name, amount, 'recent')
    }

    public hashtagMediasReels(name: string, amount?: number): Promise<JsonRecord[]> {
        return this.hashtagMedias(name, amount, 'clips')
    }

    /** Clips hashtag media from the private sections route. */
    public hashtagMediasReelsV1(name: string, amount = 27): Promise<JsonRecord[]> {
        return this.hashtagMediasV1(name, amount, 'clips')
    }

    /** One page of hashtag media from the web GraphQL route, with cursor. */
    public async hashtagMediasPaginatedGql(
        name: string,
        amount = 27,
        endCursor?: string
    ): Promise<ChunkPage> {
        const hashtag = await this.hashtagInfoGql(name, amount, endCursor)
        const connection = asRecord(hashtag.edge_hashtag_to_media)
        return {
            items: sliceAmount(edgeNodes(connection), amount || undefined),
            nextMaxId: pageInfoCursor(connection)
        }
    }

    /** One page of hashtag media from the private sections route, with cursor. */
    public hashtagMediasPaginatedV1(
        name: string,
        amount = 27,
        tab: HashtagTab = 'recent',
        endCursor?: string
    ): Promise<ChunkPage> {
        return this.hashtagMediasV1Chunk(name, amount, tab, endCursor)
    }

    /**
     * One page of hashtag media with cursor, choosing the route by tab and
     * authentication: non-recent tabs and sections cursors stay on the
     * private route; otherwise the web GraphQL route is used when there is
     * no private session, falling back to private on failure.
     */
    public async hashtagMediasPaginated(
        name: string,
        amount = 27,
        tab: HashtagTab = 'recent',
        endCursor?: string
    ): Promise<ChunkPage> {
        let v1Cursor = false
        if (endCursor) {
            try {
                decodeSectionsCursor(endCursor, 2)
                v1Cursor = true
            } catch {
                v1Cursor = false
            }
        }
        if (tab !== 'recent' || v1Cursor || hasPrivateAuth(this.deps.session)) {
            return this.hashtagMediasPaginatedV1(name, amount, tab, endCursor)
        }
        try {
            return await this.hashtagMediasPaginatedGql(name, amount, endCursor)
        } catch (error) {
            if (endCursor) throw error
            return this.hashtagMediasPaginatedV1(name, amount, tab, endCursor)
        }
    }

    public async hashtagFollow(name: string, unfollow = false): Promise<boolean> {
        const action = unfollow ? 'unfollow' : 'follow'
        return boolFromStatus(
            await postWithDefaults(this.deps, `tags/${action}/${encodeURIComponent(name)}/`, {})
        )
    }

    public async hashtagFollowing(amount?: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'tags/following/')
        const tags = asArray(response.tags ?? response.results).map((item) => asRecord(item))
        return amount === undefined ? tags : tags.slice(0, Math.max(0, amount))
    }

    public async searchUsers(query: string): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'users/search/', { q: query })
        return asArray(response.users).map((item) => asRecord(item))
    }

    /** User search on the private `users/search/` route (`query` parameter). */
    public async searchUsersV1(query: string, count = 30): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'users/search/', { query, count })
        return asArray(response.users).map((item) => asRecord(item))
    }

    public async searchHashtags(query: string): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'tags/search/', { q: query })
        return asArray(response.results).map((item) => asRecord(item))
    }

    public async searchMusic(query: string): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'music/audio_global_search/', { query })
        return asArray(response.items ?? response.results).map((item) => asRecord(item))
    }

    public async locationSearch(lat: number, lng: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'location_search/', {
            latitude: lat,
            longitude: lng
        })
        return asArray(response.venues).map((item) => asRecord(item))
    }

    public async locationSearchName(name: string): Promise<JsonRecord[]> {
        const q = name.trim()
        if (!q) return []
        const response = await get(this.deps.api, 'fbsearch/places/', { query: q })
        return asArray(response.items).map((item) => {
            const record = asRecord(item)
            const location = asRecord(record.location)
            return Object.keys(location).length > 0 ? { ...record, ...location } : record
        })
    }

    /**
     * Location info from `locations/{pk}/location_info/`, normalized so
     * `pk`, `external_id` and `external_id_source` are present when the
     * payload carries them under alias fields. The `facebook_places` source
     * is only inferred from an explicit `facebook_places_id` when no source
     * field was supplied; a supplied source (e.g. `meta_places`) is kept.
     */
    public async locationInfo(pk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, `locations/${String(pk)}/location_info/`)
        const nested = asRecord(response.location)
        return DiscoveryCoordinator.normalizeLocation(
            Object.keys(nested).length > 0 ? nested : response
        )
    }

    /** Same route and normalization as {@link locationInfo}. */
    public locationInfoV1(pk: string | number): Promise<JsonRecord> {
        return this.locationInfo(pk)
    }

    private static normalizeLocation(record: JsonRecord): JsonRecord {
        const place = asRecord(asRecord(record.place).location)
        const source = Object.keys(place).length > 0 ? { ...record, ...place } : record
        const result: JsonRecord = { ...source }
        if (result.pk === undefined) result.pk = source.id ?? source.location_id
        const hadExternalId =
            source.external_id !== undefined &&
            source.external_id !== null &&
            source.external_id !== ''
        const rawExternal = hadExternalId ? source.external_id : source.facebook_places_id
        if (typeof rawExternal === 'string' && /^\d+$/.test(rawExternal)) {
            const numeric = Number(rawExternal)
            result.external_id = Number.isSafeInteger(numeric) ? numeric : rawExternal
        } else if (rawExternal !== undefined && rawExternal !== null && rawExternal !== '') {
            result.external_id = rawExternal
        }
        const suppliedSource = source.external_id_source ?? source.external_source
        if (suppliedSource !== undefined && suppliedSource !== null && suppliedSource !== '') {
            result.external_id_source = suppliedSource
        } else if (
            !hadExternalId &&
            (typeof source.facebook_places_id === 'string' ||
                typeof source.facebook_places_id === 'number') &&
            typeof result.external_id === 'number' &&
            result.external_id > 0
        ) {
            result.external_id_source = 'facebook_places'
        }
        return result
    }

    private static hasProvenIdentity(info: JsonRecord, pk: string): boolean {
        const externalId = info.external_id
        const positive =
            (typeof externalId === 'number' && externalId > 0) ||
            (typeof externalId === 'string' && /^\d+$/.test(externalId) && externalId !== '0')
        return samePk(info.pk, pk) && positive && Boolean(info.external_id_source)
    }

    /**
     * Resolve a location by exact pk. When the legacy name search fails with
     * 404 (or returns no exact-pk match) and the identity is still unproven,
     * a saved web session is used to recover it from the place page plus the
     * editor place search, with strict pk/name/coordinate validation. Without
     * proof no `external_id` is invented: a legacy 404 is rethrown, otherwise
     * the plain info record is returned.
     */
    public async locationSearchPk(locationPk: string | number): Promise<JsonRecord> {
        const pk = String(locationPk)
        const info = await this.locationInfo(pk)
        if (DiscoveryCoordinator.hasProvenIdentity(info, pk)) return info
        const name = typeof info.name === 'string' ? info.name : ''
        if (!name) return info
        let locations: JsonRecord[]
        try {
            locations = await this.locationSearchName(name)
        } catch (error) {
            if (!isNotFoundError(error) || !this.canRecoverIdentity(info, pk)) throw error
            const recovered = await this.locationFromWebPlace(info)
            if (!recovered) throw error
            return recovered
        }
        for (const location of locations) {
            const normalized = DiscoveryCoordinator.normalizeLocation(location)
            if (samePk(normalized.pk, pk)) return normalized
        }
        if (this.canRecoverIdentity(info, pk)) {
            const recovered = await this.locationFromWebPlace(info)
            if (recovered) return recovered
        }
        return info
    }

    /**
     * Explicit identity resolution for a pk or a partial location record.
     * Unlike {@link locationSearchPk} this never throws for a missing proof:
     * it returns the best record available, without an invented
     * `external_id`, when the web recovery cannot prove the identity.
     */
    public async locationResolveIdentity(input: string | number | JsonRecord): Promise<JsonRecord> {
        const record = typeof input === 'object' ? { ...input } : undefined
        const pk = String(record?.pk ?? record?.id ?? input)
        if (!/^\d+$/.test(pk)) throw new TypeError('location pk must be numeric')
        if (record && DiscoveryCoordinator.hasProvenIdentity(record, pk)) return record
        try {
            const resolved = await this.locationSearchPk(pk)
            return record ? { ...record, ...resolved } : resolved
        } catch (error) {
            if (!isNotFoundError(error)) throw error
            const info = record ?? (await this.locationInfo(pk).catch(() => ({ pk })))
            if (this.canRecoverIdentity(info, pk)) {
                const recovered = await this.locationFromWebPlace(info)
                if (recovered) return recovered
            }
            return info
        }
    }

    private canRecoverIdentity(info: JsonRecord, pk: string): boolean {
        return Boolean(
            this.deps.publicApi &&
            hasSavedWebSession(this.deps.session) &&
            samePk(info.pk, pk) &&
            typeof info.name === 'string' &&
            info.name.trim() &&
            !info.external_id &&
            !info.external_id_source
        )
    }

    /**
     * Recover `external_id`/`external_id_source` from the web place page and
     * the editor place search. Every candidate must match the exact pk, the
     * normalized name, and coordinates within 0.001 degrees; any mismatch
     * returns null instead of a best-effort identity.
     */
    private async locationFromWebPlace(info: JsonRecord): Promise<JsonRecord | null> {
        const publicApi = this.deps.publicApi
        if (!publicApi) return null
        const pk = String(info.pk)
        const page = await publicApi.docIdGraphqlRequest(
            LOCATION_WEB_PAGE_DOC_ID,
            { location_id_str: pk, show_nearby: false },
            {
                referer: `https://www.instagram.com/explore/locations/${pk}/`,
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                friendlyName: LOCATION_WEB_PAGE_FRIENDLY_NAME,
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const place = nestedRecord(
            page,
            'xdt_location_get_web_info',
            'native_location_data',
            'location_info'
        )
        if (
            !samePk(place.location_id, pk) ||
            !normalizePlaceName(info.name) ||
            normalizePlaceName(place.name) !== normalizePlaceName(info.name) ||
            !validCoordinate(place.lat, 90) ||
            !validCoordinate(place.lng, 180)
        ) {
            return null
        }
        const pageLat = place.lat
        const pageLng = place.lng
        const search = await publicApi.docIdGraphqlRequest(
            LOCATION_EDITOR_SEARCH_DOC_ID,
            { request: { latitude: pageLat, longitude: pageLng, search_query: info.name } },
            {
                referer: 'https://www.instagram.com/',
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                friendlyName: LOCATION_EDITOR_SEARCH_FRIENDLY_NAME,
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const rows = asArray(nestedRecord(search, 'ig_place_search').meta_places)
        const matches = rows.map((row) => asRecord(row)).filter((row) => samePk(row.id, pk))
        if (matches.length !== 1) return null
        const row = matches[0] as JsonRecord
        if (normalizePlaceName(row.name) !== normalizePlaceName(info.name)) return null
        if (!validCoordinate(row.latitude, 90) || !validCoordinate(row.longitude, 180)) {
            return null
        }
        if (
            Math.abs(row.latitude - pageLat) >= 0.001 ||
            Math.abs(row.longitude - pageLng) >= 0.001
        ) {
            return null
        }
        if (validCoordinate(info.lat, 90) && validCoordinate(info.lng, 180)) {
            if (
                Math.abs(row.latitude - info.lat) >= 0.001 ||
                Math.abs(row.longitude - info.lng) >= 0.001 ||
                Math.abs(pageLat - info.lat) >= 0.001 ||
                Math.abs(pageLng - info.lng) >= 0.001
            ) {
                return null
            }
        }
        const pageId = row.best_page_fbid
        let externalId: string | number = Number.isSafeInteger(Number(pk)) ? Number(pk) : pk
        let source: LocationExternalIdSource = 'meta_places'
        if (
            pageId !== undefined &&
            pageId !== null &&
            pageId !== '' &&
            pageId !== 0 &&
            pageId !== '0'
        ) {
            if (typeof pageId !== 'string' && typeof pageId !== 'number') return null
            const digits = String(pageId)
            if (!/^\d+$/.test(digits) || digits === '0') return null
            const numeric = Number(digits)
            externalId = Number.isSafeInteger(numeric) ? numeric : digits
            source = 'facebook_places'
        }
        return {
            ...info,
            lat: row.latitude,
            lng: row.longitude,
            external_id: externalId,
            external_id_source: source
        }
    }

    /**
     * Fill in missing coordinates/`external_id`/`pk` for a partial location
     * record. A pk is only adopted from `external_id` when the normalized
     * name matches or both coordinates agree within 0.001 degrees.
     */
    public async locationComplete(location: JsonRecord): Promise<JsonRecord> {
        const result: JsonRecord = { ...location }
        if (result.pk && (result.lat === undefined || result.lat === null)) {
            const info = await this.locationInfo(String(result.pk))
            result.lat = info.lat
            result.lng = info.lng
        }
        if (result.pk && !result.external_id) {
            const resolved = await this.locationSearchPk(String(result.pk))
            if (resolved.external_id) {
                result.external_id = resolved.external_id
                result.external_id_source = resolved.external_id_source
            }
        } else if (!result.external_id && result.lat !== undefined && result.lat !== null) {
            const venues = await this.locationSearch(Number(result.lat), Number(result.lng))
            const venue = venues.find((candidate) => {
                const nameOk =
                    !normalizePlaceName(result.name) ||
                    !normalizePlaceName(candidate.name) ||
                    normalizePlaceName(candidate.name) === normalizePlaceName(result.name)
                const coordsOk =
                    !validCoordinate(candidate.lat, 90) ||
                    !validCoordinate(candidate.lng, 180) ||
                    !validCoordinate(result.lat, 90) ||
                    !validCoordinate(result.lng, 180) ||
                    (Math.abs(candidate.lat - result.lat) < 0.001 &&
                        Math.abs(candidate.lng - result.lng) < 0.001)
                return nameOk && coordsOk
            })
            if (venue?.external_id) {
                result.external_id = venue.external_id
                result.external_id_source = venue.external_id_source
            }
        }
        if (!result.pk && result.external_id) {
            const info = await this.locationInfo(String(result.external_id))
            const sameName =
                normalizePlaceName(result.name) !== '' &&
                normalizePlaceName(info.name) === normalizePlaceName(result.name)
            const sameCoords =
                validCoordinate(info.lat, 90) &&
                validCoordinate(info.lng, 180) &&
                validCoordinate(result.lat, 90) &&
                validCoordinate(result.lng, 180) &&
                Math.abs(info.lat - result.lat) < 0.001 &&
                Math.abs(info.lng - result.lng) < 0.001
            if (sameName || sameCoords) result.pk = result.external_id
        }
        return result
    }

    public locationStoryStickerId(location: JsonRecord): string {
        return String(location.external_id ?? location.pk ?? '')
    }

    public async locationGuides(locationPk: string | number): Promise<JsonRecord[]> {
        return this.locationGuidesV1(locationPk)
    }

    /** Guides for a location from `guides/location/{pk}/`. */
    public async locationGuidesV1(locationPk: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `guides/location/${String(locationPk)}/`)
        return asArray(response.guides).map((item) => asRecord(item))
    }

    /**
     * One page of location section media plus its opaque cursor, which packs
     * the sections `max_id`/`page`/`next_media_ids` triple.
     */
    public async locationMediasV1Chunk(
        pk: string | number,
        maxAmount = 63,
        tab: LocationTab = 'ranked',
        maxId?: string
    ): Promise<ChunkPage> {
        if (tab !== 'ranked' && tab !== 'recent') {
            throw new Error(`Unsupported location tab: ${tab}`)
        }
        const data: JsonRecord = {
            session_id: this.deps.session.uuids.clientSessionId,
            tab,
            rank_token: this.deps.session.uuids.uuid
        }
        if (maxId) {
            const [pageMaxId, page, nextMediaIds] = decodeSectionsCursor(maxId, 3)
            data.max_id = pageMaxId
            data.page = page
            data.next_media_ids = nextMediaIds
        }
        const response = await postWithDefaults(
            this.deps,
            `locations/${String(pk)}/sections/`,
            data
        )
        const sections = asArray(response.sections).map((item) => asRecord(item))
        const medias = sectionMedias(sections)
        const items = sliceAmount(medias.length > 0 ? medias : sections, maxAmount || undefined)
        let nextMaxId: string | undefined
        if (response.next_page && response.next_max_id) {
            nextMaxId = encodeSectionsCursor([
                response.next_max_id,
                response.next_page,
                response.next_media_ids ?? []
            ])
        }
        return { items, nextMaxId }
    }

    /** Location section media drained through {@link locationMediasV1Chunk}. */
    public async locationMediasV1(
        pk: string | number,
        amount = 63,
        tab: LocationTab = 'ranked'
    ): Promise<JsonRecord[]> {
        const chunk = await this.locationMediasV1Chunk(pk, amount, tab)
        return sliceAmount(chunk.items, amount || undefined)
    }

    public locationMedias(
        pk: string | number,
        amount?: number,
        tab = 'ranked'
    ): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.locationMediasV1Chunk(pk, amount || 63, tab as LocationTab, cursor),
            amount
        )
    }

    public locationMediasTop(pk: string | number, amount?: number): Promise<JsonRecord[]> {
        return this.locationMedias(pk, amount, 'ranked')
    }

    /** Top location media; one sections page unless `amount` drains more. */
    public locationMediasTopV1(pk: string | number, amount = 21): Promise<JsonRecord[]> {
        return this.locationMediasV1(pk, amount, 'ranked')
    }

    public locationMediasRecent(pk: string | number, amount?: number): Promise<JsonRecord[]> {
        return this.locationMedias(pk, amount, 'recent')
    }

    /** Recent location media from the private sections route. */
    public locationMediasRecentV1(pk: string | number, amount = 63): Promise<JsonRecord[]> {
        return this.locationMediasV1(pk, amount, 'recent')
    }

    /**
     * @deprecated Use {@link ExploreCoordinator.explore} instead.
     */
    public async explore(): Promise<JsonRecord> {
        return this.exploreCoordinator.explore()
    }

    /**
     * @deprecated Use {@link ExploreCoordinator.reportExploreMedia} instead.
     */
    public reportExploreMedia(pk: string | number): Promise<boolean> {
        return this.exploreCoordinator.reportExploreMedia(pk)
    }

    public topSearch(query: string): Promise<JsonRecord> {
        return get(this.deps.api, 'fbsearch/topsearch_flat/', {
            search_surface: 'top_search_page',
            context: 'blended',
            timezone_offset: this.deps.session.timezoneOffset ?? 0,
            count: 30,
            query
        })
    }

    public async mediaSearch(query: string, amount?: number): Promise<JsonRecord[]> {
        const response = await postWithDefaults(this.deps, 'fbsearch/top_serp/', {
            query,
            search_surface: 'top_serp',
            timezone_offset: this.deps.session.timezoneOffset ?? 0
        })
        const mediaGrid = asRecord(response.media_grid)
        const items = asArray(mediaGrid.sections ?? response.items).map((item) => asRecord(item))
        return amount === undefined ? items : items.slice(0, Math.max(0, amount))
    }

    public fbsearch(query: string, item = 'top_serp'): Promise<JsonRecord> {
        return get(this.deps.api, `fbsearch/${encodeURIComponent(item)}/`, { query })
    }

    /**
     * Search accounts through Instagram's web search box. Requires a saved
     * session and the `lsd`/`fb_dtsg` tokens from the logged-in web page.
     */
    public async webSearchUsers(query: string): Promise<JsonRecord[]> {
        if (!query.trim()) throw new TypeError('query must not be blank')
        const publicApi = this.deps.publicApi
        if (!publicApi) throw new Error('webSearchUsers requires a PublicApi instance')
        const data = await publicApi.docIdGraphqlRequest(
            WEB_SEARCH_USERS_DOC_ID,
            {
                data: {
                    context: 'blended',
                    include_reel: 'true',
                    query,
                    rank_token: '',
                    search_session_id: generateUuid(),
                    search_surface: 'web_top_search'
                },
                hasQuery: true
            },
            {
                referer: 'https://www.instagram.com/explore/',
                friendlyName: WEB_SEARCH_USERS_FRIENDLY_NAME,
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const connection = asRecord(data.xdt_api__v1__fbsearch__topsearch_connection)
        return asArray(connection.users).map((entry) => asRecord(asRecord(entry).user))
    }

    /** Return media from the first page of mobile Top search. */
    public async mediaSearchTopGql(query: string, amount = 0): Promise<JsonRecord[]> {
        if (amount < 0) throw new RangeError('amount must be non-negative')
        const searchIds: [string, string, string] = [generateUuid(), generateUuid(), generateUuid()]
        const connection = await this.topSerpConnection(query, searchIds)
        return this.extractTopSerpMedia(connection, new Set(), amount)
    }

    /**
     * Return one page of mobile Top search media plus a cursor for the next
     * page. Pass the returned cursor back with the same query until it is null.
     */
    public async mediaSearchTopGqlChunk(
        query: string,
        cursor?: MediaSearchTopCursor
    ): Promise<MediaSearchTopPage> {
        let searchIds: readonly [string, string, string]
        let after: string | undefined
        let seenMedia: Set<string>
        let seenCursors: Set<string>

        if (!cursor) {
            searchIds = [generateUuid(), generateUuid(), generateUuid()]
            seenMedia = new Set()
            seenCursors = new Set()
        } else {
            if (cursor.query !== query) {
                throw new Error('cursor belongs to a different search query')
            }
            searchIds = cursor.searchIds
            after = cursor.after
            seenMedia = new Set(cursor.seenMedia)
            seenCursors = new Set(cursor.seenCursors)
        }

        const connection = await this.topSerpConnection(query, searchIds, after)
        const media = this.extractTopSerpMedia(connection, seenMedia)
        const pageInfo = asRecord(connection.page_info)
        if (pageInfo.has_next_page !== true) return { media, cursor: null }
        const nextAfter = pageInfo.end_cursor
        if (typeof nextAfter !== 'string' || !nextAfter || seenCursors.has(nextAfter)) {
            return { media, cursor: null }
        }
        return {
            media,
            cursor: {
                query,
                searchIds,
                after: nextAfter,
                seenMedia: [...seenMedia],
                seenCursors: [...seenCursors, nextAfter]
            }
        }
    }

    /** POST TopSerpQuery and return its media connection object. */
    private async topSerpConnection(
        query: string,
        searchIds: readonly [string, string, string],
        after?: string
    ): Promise<JsonRecord> {
        const result = await post(
            this.deps.api,
            'graphql/query',
            {
                method: 'post',
                format: 'json',
                locale: 'user',
                server_timestamps: 'true',
                fb_api_req_friendly_name: TOP_SERP_FRIENDLY_NAME,
                client_doc_id: TOP_SERP_DOC_ID,
                variables: compactJson(topSerpVariables(query, searchIds, after))
            },
            {
                url: PRIVATE_GRAPHQL_URL,
                signed: false,
                headers: {
                    'Content-Type': FORM_CONTENT_TYPE,
                    'X-FB-Friendly-Name': TOP_SERP_FRIENDLY_NAME,
                    'X-Root-Field-Name': TOP_SERP_ROOT_FIELD,
                    'X-Client-Doc-Id': TOP_SERP_DOC_ID
                }
            }
        )
        const data = asRecord(result.data)
        const connection = asRecord(
            data.manual_pagination_query ?? data.xdt_fbsearch__top_serp_graphql
        )
        if (!Array.isArray(connection.edges)) {
            throw new Error('Missing TopSerpQuery edges in GraphQL response')
        }
        return connection
    }

    /** Flatten and normalize the media nodes of a TopSerpQuery connection. */
    private extractTopSerpMedia(
        connection: JsonRecord,
        seen: Set<string>,
        amount = 0
    ): JsonRecord[] {
        const media: JsonRecord[] = []
        for (const edge of asArray(connection.edges)) {
            const node = asRecord(asRecord(edge).node)
            if (node.__typename !== 'XDTTopSerpMediaGridUnit') continue
            for (const raw of asArray(node.items)) {
                const item = asRecord(raw)
                if (item.__typename !== 'XDTMediaDict') continue
                const mediaPk = topSerpMediaPk(item)
                const user = asRecord(item.user)
                if (!mediaPk || seen.has(mediaPk) || Object.keys(user).length === 0) continue
                const userPk = user.id ?? user.pk
                if (userPk === undefined || userPk === null || userPk === '') continue
                let normalized = sanitizeTopSerpUserTags({
                    ...item,
                    pk: mediaPk,
                    id: `${mediaPk}_${String(userPk)}`,
                    user: { ...user, id: userPk }
                })
                const children = asArray(item.carousel_media)
                if (children.length) {
                    normalized = {
                        ...normalized,
                        carousel_media: children
                            .map((child) => {
                                const childRecord = asRecord(child)
                                const childPk = topSerpMediaPk(childRecord)
                                return childPk
                                    ? sanitizeTopSerpUserTags({ ...childRecord, pk: childPk })
                                    : undefined
                            })
                            .filter((child): child is JsonRecord => child !== undefined)
                    }
                }
                media.push(normalized)
                seen.add(mediaPk)
                if (amount && media.length >= amount) return media
            }
        }
        return media
    }

    public async recentSearches(): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'fbsearch/recent_searches/')
        return asArray(response.recent).map((item) => asRecord(item))
    }

    public musicTrending(product = 'feed_post'): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/trending/',
            { product, _uuid: this.deps.session.uuids.uuid },
            { signed: false }
        )
    }

    public musicTopTrends(product = 'music_in_feed', pageSize = 15): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/top_trends/',
            {
                product,
                _uuid: this.deps.session.uuids.uuid,
                page_size: String(pageSize)
            },
            { signed: false }
        )
    }

    public musicSearchV2(
        query: string,
        product = 'music_in_feed',
        options: {
            fromTypeahead?: boolean
            searchSessionId?: string
            browseSessionId?: string
        } = {}
    ): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/search_v2/',
            {
                from_typeahead: options.fromTypeahead ? 'true' : 'false',
                search_session_id: options.searchSessionId ?? generateUuid(),
                product,
                q: query,
                _uuid: this.deps.session.uuids.uuid,
                browse_session_id: options.browseSessionId ?? generateUuid()
            },
            { signed: false }
        )
    }

    public async musicSearch(query: string, product = 'music_in_feed'): Promise<JsonRecord[]> {
        const response = await this.musicSearchV2(query, product)
        return asArray(response.items ?? response.results).map((item) => asRecord(item))
    }

    public musicInFeedAudioBrowser(browseSessionId?: string): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/music_in_feed_audio_browser/',
            {
                product: 'music_in_feed',
                _uuid: this.deps.session.uuids.uuid,
                browse_session_id: browseSessionId ?? generateUuid()
            },
            { signed: false }
        )
    }

    public musicClipsAudioBrowser(
        product = 'story_camera_clips_v2',
        browseSessionId?: string
    ): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/clips_audio_browser/',
            {
                product,
                _uuid: this.deps.session.uuids.uuid,
                browse_session_id: browseSessionId ?? generateUuid()
            },
            { signed: false }
        )
    }

    public musicKeywordSearch(
        query: string,
        options: {
            product?: string
            numKeywords?: number
            searchSessionId?: string
            browseSessionId?: string
        } = {}
    ): Promise<JsonRecord> {
        return get(this.deps.api, 'music/keyword_search/', {
            num_keywords: String(options.numKeywords ?? 3),
            search_session_id: options.searchSessionId ?? '',
            product: options.product ?? 'music_in_feed',
            q: query,
            browse_session_id: options.browseSessionId ?? generateUuid()
        })
    }

    public trackInfo(canonicalId: string | number): Promise<JsonRecord> {
        return this.trackInfoByCanonicalId(canonicalId)
    }

    /** Same as {@link trackInfo} but parsed into a typed {@link IGTrack}. */
    public async trackInfoTyped(canonicalId: string | number): Promise<IGTrack> {
        return IGTrack.from(await this.trackInfo(canonicalId))
    }

    public trackInfoByCanonicalId(canonicalId: string | number): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'clips/music/', {
            tab_type: 'clips',
            referrer_media_id: '',
            music_canonical_id: String(canonicalId)
        })
    }

    public trackInfoById(trackId: string | number, maxId = ''): Promise<JsonRecord> {
        const data: JsonRecord = {
            audio_cluster_id: String(trackId),
            original_sound_audio_asset_id: String(trackId)
        }
        if (maxId) data.max_id = maxId
        return postWithDefaults(this.deps, 'clips/music/', data)
    }

    public trackStreamInfoById(trackId: string | number, maxId = ''): Promise<JsonRecord> {
        const musicPage: JsonRecord = {
            tab_type: 'clips',
            audio_asset_id: String(trackId),
            audio_cluster_id: String(trackId)
        }
        if (maxId) musicPage.max_id = maxId
        return postWithDefaults(this.deps, 'clips/stream_clips_pivot_page/', {
            pivot_page_type: 'audio',
            music_page: musicPage
        })
    }
}
