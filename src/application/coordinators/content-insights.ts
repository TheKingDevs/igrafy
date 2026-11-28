import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asRecord } from '../../shared/utils.js'
import { post, type ContentCoordinatorDependencies, type JsonRecord } from './content-shared.js'

export interface InsightsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export interface InsightsFeedOptions extends Record<string, unknown> {
    readonly docId?: string | number
    readonly queryParams?: Record<string, unknown>
}

export class InsightsCoordinator {
    public constructor(private readonly deps: InsightsCoordinatorDependencies) {}

    public account(): Promise<JsonRecord> {
        return this.graphql({ surface: 'account', queryParams: {} })
    }

    public media(mediaPk: string | number): Promise<JsonRecord> {
        return this.graphql({
            surface: 'post',
            queryParams: { media_pk: String(mediaPk) }
        })
    }

    public feed(options: InsightsFeedOptions = {}): Promise<JsonRecord> {
        return this.graphql(options)
    }

    private async graphql(options: InsightsFeedOptions): Promise<JsonRecord> {
        const { docId, queryParams = {}, ...rest } = options
        const data: Record<string, unknown> = {
            query_params: JSON.stringify(queryParams),
            locale: 'en_US',
            vc_policy: 'insights_policy',
            strip_nulls: false,
            strip_defaults: false,
            ...rest
        }
        if (docId !== undefined) data.doc_id = String(docId)
        const response = await post(this.deps.api, 'ads/graphql/', data, { signed: false })
        return asRecord(response)
    }
}
