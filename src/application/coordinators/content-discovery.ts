import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asArray, asRecord } from '../../shared/utils.js'
import {
    boolFromStatus,
    get,
    paginate,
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
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, `tags/${encodeURIComponent(name)}/sections/`, {
                    tab,
                    max_id: maxId,
                    include_persistent: false,
                    rank_token: this.deps.session.uuids.uuid
                }),
            amount,
            ['sections', 'items']
        ).then((sections) => {
            // sections endpoint returns sections; flatten medias where possible
            const medias: JsonRecord[] = []
            for (const section of sections) {
                const layout = asRecord(section.layout_content)
                for (const key of ['medias', 'fill_items', 'one_by_two_item']) {
                    const value = layout[key]
                    if (Array.isArray(value)) {
                        for (const node of value) {
                            const record = asRecord(node)
                            const media = asRecord(record.media)
                            if (Object.keys(media).length > 0) medias.push(media)
                            else if (Object.keys(record).length > 0) medias.push(record)
                        }
                    } else if (key === 'one_by_two_item') {
                        const media = asRecord(asRecord(value).media)
                        if (Object.keys(media).length > 0) medias.push(media)
                    }
                }
                if (Object.keys(layout).length === 0 && asRecord(section.media).id) {
                    medias.push(asRecord(section.media))
                }
            }
            return medias.length > 0 ? medias : sections
        })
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
        const response = await get(this.deps.api, 'fbsearch/places/', { query: name })
        return asArray(response.items).map((item) => asRecord(item))
    }

    public locationInfo(pk: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `locations/${String(pk)}/location_info/`)
    }

    public locationMedias(
        pk: string | number,
        amount?: number,
        tab = 'ranked'
    ): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `locations/${String(pk)}/sections/`, {
                    tab,
                    max_id: maxId,
                    rank_token: this.deps.session.uuids.uuid
                }),
            amount,
            ['sections', 'items']
        )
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

    public musicTrending(product = 'clips_camera_format_v2'): Promise<JsonRecord> {
        return get(this.deps.api, 'music/trending/', {
            product,
            browse_session_id: this.deps.session.uuids.uuid
        })
    }

    public musicTopTrends(product = 'clips_camera_format_v2'): Promise<JsonRecord> {
        return get(this.deps.api, 'music/top_trends/', {
            product,
            browse_session_id: this.deps.session.uuids.uuid
        })
    }

    public async musicSearch(
        query: string,
        product = 'clips_camera_format_v2'
    ): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'music/music_search/', {
            q: query,
            product,
            browse_session_id: this.deps.session.uuids.uuid
        })
        return asArray(response.items ?? response.results).map((item) => asRecord(item))
    }

    public trackInfo(canonicalId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, 'music/track_info/', { audio_cluster_id: String(canonicalId) })
    }
}
