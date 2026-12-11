import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { GraphQlClient } from '@infra/http/graphql-client.js'
import { compactJson } from '@shared/utils.js'
import { asJsonRecord, post, type JsonRecord } from './content-shared.js'

/** Dependencies for the web/mobile GraphQL helpers. */
export interface GraphQlHelpersCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

const USER_PROFILE_DOC_ID = '28036671149327607'
const PUBLIC_GRAPHQL_URL = 'https://www.instagram.com/graphql/query/'
const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded; charset=UTF-8'

/**
 * Web and mobile GraphQL helpers with raw JSON results. Extracted from
 * `MiscExtrasCoordinator` (kept as a deprecated facade); account conversion
 * lives in `AccountConversionService`.
 */
export class GraphQlHelpersCoordinator {
    private readonly graphql: GraphQlClient

    public constructor(private readonly deps: GraphQlHelpersCoordinatorDependencies) {
        this.graphql = new GraphQlClient(deps.api)
    }

    /** Submit a doc-id query on the authenticated mobile GraphQL surface. */
    private privateGraphQl(
        friendlyName: string,
        rootField: string,
        variables: JsonRecord,
        docId: string,
        priority?: string,
        extraHeaders: Readonly<Record<string, string>> = {}
    ): Promise<JsonRecord> {
        return this.graphql.docQuery({
            friendlyName,
            rootField,
            variables,
            docId,
            priority,
            extraHeaders
        })
    }

    /** Compact user record from the web profile GraphQL document. */
    public async userShortGql(userId: string | number): Promise<JsonRecord> {
        const id = String(userId)
        const headers: Record<string, string> = {
            'Content-Type': FORM_CONTENT_TYPE,
            Referer: `https://www.instagram.com/${id}/`
        }
        const csrfToken = this.deps.session.cookies.csrftoken
        if (csrfToken) headers['X-CSRFToken'] = csrfToken
        const response = await post(
            this.deps.api,
            'graphql/query',
            {
                variables: compactJson({
                    enable_integrity_filters: true,
                    id,
                    render_surface: 'PROFILE',
                    __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
                    __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
                    __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
                    __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: false,
                    __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: false
                }),
                doc_id: USER_PROFILE_DOC_ID,
                server_timestamps: 'true'
            },
            { url: PUBLIC_GRAPHQL_URL, signed: false, headers }
        )
        return asJsonRecord(asJsonRecord(response.data).user)
    }

    public memoriesPog(): Promise<JsonRecord> {
        return this.privateGraphQl(
            'MemoriesPogQuery',
            'xdt_get_story_memories_pog',
            { request: { user_id: 0 } },
            '4160563056814166588457451196'
        )
    }

    public realtimeRegionHint(): Promise<JsonRecord> {
        return this.privateGraphQl(
            'IGRealtimeRegionHintQuery',
            'xdt_igd_msg_region',
            {},
            '52232106018313849661757113193',
            'u=3, i'
        )
    }

    public topAudioTrendsEligibleCategories(): Promise<JsonRecord> {
        return this.privateGraphQl(
            'GetTopAudioTrendsEligibleCategories',
            'xdt_top_audio_trends_eligible_tabs',
            {},
            '10243243298540497152200027985'
        )
    }

    public updateInboxTrayLastSeen(): Promise<JsonRecord> {
        return this.privateGraphQl(
            'UpdateInboxTrayLastSeenTimestamp',
            '__typename',
            {},
            '41048505499858972910914091441'
        )
    }
}
