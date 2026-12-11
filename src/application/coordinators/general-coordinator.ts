import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import { MiscExtrasCoordinator } from './misc-extras-coordinator.js'

export interface GeneralCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
}

/**
 * Small general-purpose endpoints that do not belong to Direct or auth flows.
 *
 * @deprecated The single endpoint (`expose()`) moved to
 * `MiscExtrasCoordinator`; this class is kept as a thin alias so
 * `client.general.expose()` keeps working. Use `client.misc.expose()` instead.
 */
export class GeneralCoordinator {
    private readonly misc: MiscExtrasCoordinator

    public constructor(private readonly deps: GeneralCoordinatorDependencies) {
        this.misc = new MiscExtrasCoordinator({ api: deps.api, session: deps.session })
    }

    /** Boosts the profile-contextual-feed experiment, matching the reference implementation's `expose()`. */
    public expose(): Promise<Record<string, unknown>> {
        return this.misc.expose()
    }
}
