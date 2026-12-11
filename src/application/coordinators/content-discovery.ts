import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { PublicApiPort } from '@application/ports/public-api.js'
import { IGTrack } from '@domain/entities/track.js'
import { asArray, asRecord, generateUuid } from '@shared/utils.js'
import { compactJson } from '@utils/json.js'
import { ExploreCoordinator } from './content-explore.js'
import {
    boolFromStatus,
    get,
    paginate,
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
        return get(this.deps.api, `tags/${encodeURIComponent(name)}/info/`)
    }

    public hashtagMedias(name: string, amount?: number, tab = 'top'): Promise<JsonRecord[]> {
        const supportedTabs = ['top', 'recent', 'clips'] as const
        if (!supportedTabs.includes(tab as (typeof supportedTabs)[number])) {
            throw new Error(`Unsupported hashtag tab: ${tab}`)
        }
        const recencyFilter: Record<string, string> = { top: 'default', recent: 'top_recent_posts' }
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, `tags/${encodeURIComponent(name)}/sections/`, {
                    tab,
                    media_recency_filter: recencyFilter[tab] ?? tab,
                    max_id: maxId,
                    include_persistent: 'false',
                    rank_token: this.deps.session.uuids.uuid
                }),
            amount,
            ['sections', 'items']
        ).then((sections) => {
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
                        const record = asRecord(node)
                        const media = asRecord(record.media)
                        if (Object.keys(media).length > 0) medias.push(media)
                    }
                }
                if (medias.length === 0 && Object.keys(layout).length === 0) {
                    const media = asRecord(section.media)
                    if (Object.keys(media).length > 0) medias.push(media)
                }
            }
            return medias.length > 0 ? medias : sections
        })
    }

    public hashtagMediasTop(name: string, amount?: number): Promise<JsonRecord[]> {
        return this.hashtagMedias(name, amount, 'top')
    }

    public hashtagMediasRecent(name: string, amount?: number): Promise<JsonRecord[]> {
        return this.hashtagMedias(name, amount, 'recent')
    }

    public hashtagMediasReels(name: string, amount?: number): Promise<JsonRecord[]> {
        return this.hashtagMedias(name, amount, 'clips')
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

    public async locationInfo(pk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, `locations/${String(pk)}/location_info/`)
        return Object.keys(asRecord(response.location)).length > 0
            ? asRecord(response.location)
            : response
    }

    public locationMedias(
        pk: string | number,
        amount?: number,
        tab = 'ranked'
    ): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, `locations/${String(pk)}/sections/`, {
                    tab,
                    max_id: maxId,
                    session_id: this.deps.session.uuids.clientSessionId,
                    rank_token: this.deps.session.uuids.uuid
                }),
            amount,
            ['sections', 'items']
        ).then((sections) => {
            const medias: JsonRecord[] = []
            for (const section of sections) {
                const layout = asRecord(section.layout_content)
                for (const node of asArray(layout.medias)) {
                    const media = asRecord(asRecord(node).media)
                    if (Object.keys(media).length > 0) medias.push(media)
                }
            }
            return medias.length > 0 ? medias : sections
        })
    }

    public locationInfoV1(pk: string | number): Promise<JsonRecord> {
        return this.locationInfo(pk)
    }

    public async locationSearchPk(locationPk: string | number): Promise<JsonRecord> {
        const pk = String(locationPk)
        const info = await this.locationInfo(pk)
        const externalId = info.external_id
        if (
            String(info.pk ?? '') === pk &&
            typeof externalId === 'number' &&
            externalId > 0 &&
            info.external_id_source
        ) {
            return info
        }
        const name = typeof info.name === 'string' ? info.name : ''
        if (!name) return info
        for (const location of await this.locationSearchName(name)) {
            if (String(location.pk ?? '') === pk) return location
        }
        return info
    }

    public async locationComplete(location: JsonRecord): Promise<JsonRecord> {
        const result: JsonRecord = { ...location }
        if (result.pk && !result.lat) {
            const info = await this.locationInfo(String(result.pk))
            result.lat = info.lat
            result.lng = info.lng
        }
        if (result.pk && !result.external_id) {
            const resolved = await this.locationSearchPk(String(result.pk))
            result.external_id = resolved.external_id
            result.external_id_source = resolved.external_id_source
        } else if (!result.external_id && result.lat) {
            const venues = await this.locationSearch(Number(result.lat), Number(result.lng))
            const venue = venues[0]
            if (venue) {
                result.external_id = venue.external_id
                result.external_id_source = venue.external_id_source
            }
        }
        if (!result.pk && result.external_id) {
            const info = await this.locationInfo(String(result.external_id))
            const sameName = info.name === result.name
            const sameCoords = info.lat === result.lat && info.lng === result.lng
            if (sameName || sameCoords) result.pk = info.external_id
        }
        return result
    }

    public locationStoryStickerId(location: JsonRecord): string {
        return String(location.external_id ?? location.pk ?? '')
    }

    public async locationGuides(locationPk: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `guides/location/${String(locationPk)}/`)
        return asArray(response.guides).map((item) => asRecord(item))
    }

    public locationMediasTop(pk: string | number, amount?: number): Promise<JsonRecord[]> {
        return this.locationMedias(pk, amount, 'ranked')
    }

    public locationMediasRecent(pk: string | number, amount?: number): Promise<JsonRecord[]> {
        return this.locationMedias(pk, amount, 'recent')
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
    public reportExploreMedia(pk: string | number): Promise<JsonRecord> {
        return this.exploreCoordinator.reportExploreMedia(pk)
    }

    public topSearch(query: string): Promise<JsonRecord> {
        return get(this.deps.api, 'fbsearch/topsearch_flat/', {
            search_surface: 'top_search_page',
            context: 'blended',
            timezone_offset: 0,
            count: 30,
            query
        })
    }

    public async mediaSearch(query: string, amount?: number): Promise<JsonRecord[]> {
        const response = await postWithDefaults(this.deps, 'fbsearch/top_serp/', {
            query,
            search_surface: 'top_serp',
            timezone_offset: 0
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
