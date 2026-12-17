import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { get } from './content-shared.js'
import type { ContentCoordinatorDependencies, JsonRecord } from './content-shared.js'

export interface FundraiserCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

/** Dedicated home for fundraiser (standalone donation campaign) lookups. */
export class FundraiserCoordinator {
    public constructor(private readonly deps: FundraiserCoordinatorDependencies) {}

    /** Standalone fundraiser info for a fundraiser id. */
    public standaloneFundraiserInfo(fundraiserId: string | number): Promise<JsonRecord> {
        return this.standaloneFundraiserInfoV1(fundraiserId)
    }

    /**
     * Standalone fundraiser info from
     * `fundraiser/{id}/standalone_fundraiser_info/` (the v1 route; same
     * endpoint {@link standaloneFundraiserInfo} has always used).
     */
    public standaloneFundraiserInfoV1(fundraiserId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `fundraiser/${String(fundraiserId)}/standalone_fundraiser_info/`)
    }
}
