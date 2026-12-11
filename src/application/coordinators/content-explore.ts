import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asJsonRecord, get, mediaIdToPk, postWithDefaults } from './content-shared.js'
import type { ContentCoordinatorDependencies, JsonRecord } from './content-shared.js'

export interface ExploreCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

/** Dedicated home for the Explore surface (feed, reporting, media info). */
export class ExploreCoordinator {
    public constructor(private readonly deps: ExploreCoordinatorDependencies) {}

    /** Explore feed (topical explore). */
    public async explore(): Promise<JsonRecord> {
        return get(this.deps.api, 'discover/topical_explore/', {
            is_prefetch: false,
            omit_cover_media: false
        })
    }

    /** Report an explore media item. */
    public reportExploreMedia(pk: string | number): Promise<JsonRecord> {
        return postWithDefaults(this.deps, `discover/explore_report/`, {
            m_pk: String(pk),
            a_pk: String(this.deps.session.userId ?? '')
        })
    }

    /** Media metadata shown when an explore item is opened. */
    public async explorePageMediaInfo(mediaPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, '/v1/discover/media_metadata/', {
            media_id: mediaIdToPk(mediaPk)
        })
        return asJsonRecord(response.media_or_ad ?? response)
    }
}
