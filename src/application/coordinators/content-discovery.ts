import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asArray, asRecord, generateUuid } from '../../shared/utils.js'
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
}

export class DiscoveryCoordinator {
    public constructor(private readonly deps: DiscoveryCoordinatorDependencies) {}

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

    public async explore(): Promise<JsonRecord> {
        return get(this.deps.api, 'discover/topical_explore/', {
            is_prefetch: false,
            omit_cover_media: false
        })
    }

    public reportExploreMedia(pk: string | number): Promise<JsonRecord> {
        return postWithDefaults(this.deps, `discover/explore_report/`, {
            m_pk: String(pk),
            a_pk: String(this.deps.session.userId ?? '')
        })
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
