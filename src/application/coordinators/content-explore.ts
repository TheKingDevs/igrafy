import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asJsonRecord, boolFromStatus, get, mediaIdToPk } from './content-shared.js'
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

    /**
     * Report an explore media item. The endpoint is a plain GET carrying
     * only `m_pk`; returns whether the server confirmed with `status: ok`.
     */
    public async reportExploreMedia(pk: string | number): Promise<boolean> {
        const response = await get(this.deps.api, 'discover/explore_report/', {
            m_pk: mediaIdToPk(pk)
        })
        return boolFromStatus(response)
    }

    /** Media metadata shown when an explore item is opened. */
    public async explorePageMediaInfo(mediaPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, '/v1/discover/media_metadata/', {
            media_id: mediaIdToPk(mediaPk)
        })
        return asJsonRecord(response.media_or_ad ?? response)
    }
}
