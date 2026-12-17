import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import { nestedRecord } from './content-chunk.js'
import { post, type ContentCoordinatorDependencies, type JsonRecord } from './content-shared.js'

export interface InsightsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export interface InsightsFeedOptions extends Record<string, unknown> {
    readonly docId?: string | number
    readonly queryParams?: Record<string, unknown>
}

/** Post-type filter accepted by {@link InsightsCoordinator.mediaFeedAll}. */
export type InsightsPostType = 'ALL' | 'CAROUSEL_V2' | 'IMAGE' | 'SHOPPING' | 'VIDEO'
/** Time-frame filter accepted by {@link InsightsCoordinator.mediaFeedAll}. */
export type InsightsTimeFrame =
    'ONE_WEEK' | 'ONE_MONTH' | 'THREE_MONTHS' | 'SIX_MONTHS' | 'ONE_YEAR' | 'TWO_YEARS'
/** Ordering accepted by {@link InsightsCoordinator.mediaFeedAll}. */
export type InsightsDataOrdering =
    'REACH_COUNT' | 'LIKE_COUNT' | 'FOLLOW' | 'SHARE_COUNT' | 'BIO_LINK_CLICK' | 'COMMENT_COUNT'

const INSIGHTS_POST_TYPES: readonly InsightsPostType[] = [
    'ALL',
    'CAROUSEL_V2',
    'IMAGE',
    'SHOPPING',
    'VIDEO'
]
const INSIGHTS_TIME_FRAMES: readonly InsightsTimeFrame[] = [
    'ONE_WEEK',
    'ONE_MONTH',
    'THREE_MONTHS',
    'SIX_MONTHS',
    'ONE_YEAR',
    'TWO_YEARS'
]
const INSIGHTS_DATA_ORDERS: readonly InsightsDataOrdering[] = [
    'REACH_COUNT',
    'LIKE_COUNT',
    'FOLLOW',
    'SHARE_COUNT',
    'BIO_LINK_CLICK',
    'COMMENT_COUNT'
]

/** Options for {@link InsightsCoordinator.mediaFeedAll}. */
export interface InsightsMediaFeedAllOptions {
    readonly postType?: InsightsPostType
    readonly timeFrame?: InsightsTimeFrame
    readonly dataOrdering?: InsightsDataOrdering
    /** Stop after this many edges; 0 drains every page. */
    readonly count?: number
    /** Delay between pages in milliseconds; defaults to no delay. */
    readonly sleepMs?: number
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

    /**
     * Every insights media-feed edge for the signed-in business/creator
     * account, paging `ads/graphql/` (post-grid surface) until the cursor
     * ends or `count` edges were collected.
     */
    public async mediaFeedAll(options: InsightsMediaFeedAllOptions = {}): Promise<JsonRecord[]> {
        const postType = options.postType ?? 'ALL'
        const timeFrame = options.timeFrame ?? 'TWO_YEARS'
        const dataOrdering = options.dataOrdering ?? 'REACH_COUNT'
        const count = options.count ?? 0
        if (!INSIGHTS_POST_TYPES.includes(postType)) {
            throw new Error(`Unsupported postType: ${postType}`)
        }
        if (!INSIGHTS_TIME_FRAMES.includes(timeFrame)) {
            throw new Error(`Unsupported timeFrame: ${timeFrame}`)
        }
        if (!INSIGHTS_DATA_ORDERS.includes(dataOrdering)) {
            throw new Error(`Unsupported dataOrdering: ${dataOrdering}`)
        }
        const userId = this.deps.session.userId
        if (!userId) throw new Error('mediaFeedAll requires login')
        const medias: JsonRecord[] = []
        let cursor: string | undefined
        const seenCursors = new Set<string>()
        for (let page = 0; page < 200; page += 1) {
            const queryParams: Record<string, unknown> = {
                IgInsightsGridMediaImage_SIZE: 480,
                count: 200,
                dataOrdering,
                postType,
                timeframe: timeFrame,
                search_base: 'USER',
                is_user: 'true',
                queryParams: { access_token: '', id: userId }
            }
            if (cursor) queryParams.cursor = cursor
            const result = await this.graphql({
                surface: 'post_grid',
                docId: 2345520318892697,
                queryParams
            })
            const business = nestedRecord(
                result,
                'data',
                'shadow_instagram_user',
                'business_manager'
            )
            if (Object.keys(business).length === 0) {
                throw new Error('Account is not a business account')
            }
            const stats = nestedRecord(business, 'top_posts_unit', 'top_posts')
            const edges = asArray(stats.edges).map((edge) => asRecord(edge))
            medias.push(...edges)
            const pageInfo = asRecord(stats.page_info)
            const next = pageInfo.end_cursor
            cursor = typeof next === 'string' && next ? next : undefined
            if (pageInfo.has_next_page !== true || !cursor || seenCursors.has(cursor)) break
            seenCursors.add(cursor)
            if (count > 0 && medias.length >= count) break
            if (options.sleepMs) {
                await new Promise((resolve) => setTimeout(resolve, options.sleepMs))
            }
        }
        return count > 0 ? medias.slice(0, count) : medias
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
