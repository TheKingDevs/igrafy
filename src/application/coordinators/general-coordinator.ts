import type { PrivateApi, RequestContext } from '../../infrastructure/http/private-api.js'
import type { SessionData } from '../../domain/types/session.js'
import { withDefaultData } from '../ports/private-api.js'

export interface GeneralCoordinatorDependencies {
    readonly api: PrivateApi
    readonly context: RequestContext
    readonly session: SessionData
}

/** Small general-purpose endpoints that do not belong to Direct or auth flows. */
export class GeneralCoordinator {
    public constructor(private readonly deps: GeneralCoordinatorDependencies) {}

    /** Boosts the profile-contextual-feed experiment, matching the reference implementation's `expose()`. */
    public expose(): Promise<Record<string, unknown>> {
        const { api, session } = this.deps
        return api.request(
            'qe/expose/',
            withDefaultData(
                {
                    id: session.uuids.uuid,
                    experiment: 'ig_android_profile_contextual_feed'
                },
                session.uuids.uuid,
                session.uuids.androidDeviceId
            )
        )
    }
}
