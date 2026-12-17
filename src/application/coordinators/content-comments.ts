import { ChallengeError, FeedbackRequired, LoginRequired } from '@domain/errors.js'
import { createHmac, randomInt } from 'node:crypto'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { PublicApiPort } from '@application/ports/public-api.js'
import { INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL } from '@shared/instagram-links.js'
import { asArray, asRecord, decodeShortcode, encodeShortcode, generateUuid } from '@shared/utils.js'
import {
    boolFromStatus,
    get,
    mediaIdToPk,
    paginate,
    post,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'
import {
    collectChunks,
    edgeNodes,
    pageInfoCursor,
    publicGraphqlQueryHash,
    requirePublicApi,
    sliceAmount,
    type ChunkPage
} from './content-chunk.js'

export interface CommentsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
    /** Saved-session web helper used by the doc-id GraphQL variants. */
    readonly publicApi?: PublicApiPort
}

/** One stream-comments page with its min/max cursors. */
export interface StreamCommentsPage {
    readonly items: JsonRecord[]
    readonly minId?: string
    readonly maxId?: string
}

const cursorText = (value: unknown): string | undefined =>
    typeof value === 'string' && value
        ? value
        : typeof value === 'number' && Number.isFinite(value)
          ? String(value)
          : undefined

const MEDIA_COMMENTS_DOC_ID = '6974885689225067'
const THREADED_COMMENTS_DOC_ID = '7171917939589632'
const COMMENT_LIKERS_GQL_QUERY_HASH = '5f0b1f6281e72053cbc07909c8d154ae'

/** Typing breadcrumb the mobile client attaches to a new comment. */
/** Exported for wire-format tests; see {@link userBreadcrumb} usage. */
export const userBreadcrumb = (size: number): string => {
    const elapsed = randomInt(500, 1500) + size * randomInt(500, 1500)
    const events = Math.max(1, Math.round(size / randomInt(3, 6)))
    const data = `${size} ${elapsed} ${events} ${Date.now()}`
    const signature = createHmac('sha256', 'iN4$aGr0m').update(data).digest('base64')
    return `${signature}\n${Buffer.from(data).toString('base64')}\n`
}

/** First `*comments*` connection inside a GraphQL data object. */
const commentsConnection = (data: JsonRecord): JsonRecord => {
    for (const [key, value] of Object.entries(data)) {
        if (key.includes('comments')) return asRecord(value)
    }
    return {}
}

export class CommentsCoordinator {
    public constructor(private readonly deps: CommentsCoordinatorDependencies) {}

    public list(mediaId: string | number, amount?: number): Promise<JsonRecord[]> {
        const id = mediaIdToPk(mediaId)
        return paginate(
            async (maxId) =>
                get(this.deps.api, `media/${id}/comments/`, {
                    can_support_threading: true,
                    max_id: maxId
                }),
            amount,
            ['comments']
        )
    }

    /** Bulk comment summaries for one or more media items. */
    public commentInfos(mediaIds: ReadonlyArray<string | number> | string): Promise<JsonRecord> {
        const joined = Array.isArray(mediaIds)
            ? mediaIds.map((id) => mediaIdToPk(id)).join(',')
            : String(mediaIds)
        return get(this.deps.api, 'media/comment_infos/', {
            can_support_carousel_mentions: 'false',
            media_ids: joined
        })
    }

    /** Stream comments with the app's min/max cursors. */
    public async streamComments(
        mediaId: string | number,
        options: { minId?: string; maxId?: string; amount?: number } = {}
    ): Promise<{ comments: JsonRecord[]; minId?: string; maxId?: string }> {
        const id = mediaIdToPk(mediaId)
        const params: Record<string, string> = {
            can_support_threading: 'true',
            inventory_source: 'explore_story',
            analytics_module: 'comments_v2_feed_timeline',
            is_carousel_bumped_post: 'false',
            feed_position: '1'
        }
        if (options.minId) params.min_id = options.minId
        if (options.maxId) params.max_id = options.maxId
        const response = await get(this.deps.api, `media/${id}/stream_comments/`, params)
        const rows = Array.isArray(response.stream_rows) ? response.stream_rows : [response]
        const comments: JsonRecord[] = []
        for (const row of rows) {
            const record = asRecord(row)
            for (const comment of asArray(record.comments)) {
                comments.push(asRecord(comment))
                if (options.amount && comments.length >= options.amount) break
            }
            if (options.amount && comments.length >= options.amount) break
        }
        const minId = response.next_min_id ?? response.min_id
        const maxId = response.next_max_id ?? response.max_id
        return {
            comments,
            minId: typeof minId === 'string' ? minId : undefined,
            maxId: typeof maxId === 'string' ? maxId : undefined
        }
    }

    public replies(
        mediaId: string | number,
        commentId: string | number,
        amount?: number
    ): Promise<JsonRecord[]> {
        const id = mediaIdToPk(mediaId)
        return paginate(
            async (maxId) =>
                get(this.deps.api, `media/${id}/comments/${String(commentId)}/child_comments/`, {
                    max_id: maxId
                }),
            amount,
            ['child_comments', 'comments']
        )
    }

    /**
     * Add a comment. Converges with {@link mediaComment}: same complete
     * payload, and returns the created comment record (not the envelope).
     */
    public add(
        mediaId: string | number,
        text: string,
        repliedToCommentId?: string | number
    ): Promise<JsonRecord> {
        return this.mediaComment(mediaId, text, repliedToCommentId)
    }

    /**
     * One page of comments from the private route; the cursor is the
     * next `min_id` while more headload pages exist.
     */
    public async listChunk(
        mediaId: string | number,
        maxAmount = 20,
        minId?: string
    ): Promise<ChunkPage> {
        const id = mediaIdToPk(mediaId)
        const response = await get(this.deps.api, `media/${id}/comments/`, {
            min_id: minId
        })
        const items = asArray(response.comments).map((item) => asRecord(item))
        const next = response.next_min_id
        const cursor =
            typeof next === 'string' && next
                ? next
                : typeof next === 'number' && Number.isFinite(next)
                  ? String(next)
                  : undefined
        return {
            items: sliceAmount(items, maxAmount || undefined),
            nextMaxId: response.has_more_headload_comments ? cursor : undefined
        }
    }

    /**
     * One private-route comments page with min/max cursors
     * (`media/{id}/comments/`, threading enabled).
     */
    public async listV1Chunk(
        mediaId: string | number,
        minId?: string,
        maxId?: string
    ): Promise<StreamCommentsPage> {
        const id = mediaIdToPk(mediaId)
        const response = await get(this.deps.api, `media/${id}/comments/`, {
            can_support_threading: 'true',
            permalink_enabled: 'false',
            min_id: minId || undefined,
            max_id: maxId || undefined
        })
        const nextMin = response.next_min_id ?? response.min_id
        const nextMax = response.next_max_id ?? response.max_id
        return {
            items: asArray(response.comments).map((item) => asRecord(item)),
            minId: cursorText(nextMin),
            maxId: cursorText(nextMax)
        }
    }

    /** Comments from the private route, drained through {@link listV1Chunk}. */
    public async listV1(mediaId: string | number, amount = 20): Promise<JsonRecord[]> {
        const items: JsonRecord[] = []
        let minId: string | undefined
        let maxId: string | undefined
        const seen = new Set<string>()
        for (let page = 0; page < 200; page += 1) {
            const chunk = await this.listV1Chunk(mediaId, minId, maxId)
            items.push(...chunk.items)
            if (!chunk.items.length) break
            if (amount > 0 && items.length >= amount) break
            const key = `${chunk.minId ?? ''}|${chunk.maxId ?? ''}`
            if ((!chunk.minId && !chunk.maxId) || seen.has(key)) break
            seen.add(key)
            minId = chunk.minId
            maxId = chunk.maxId
        }
        return sliceAmount(items, amount || undefined)
    }

    /**
     * One chunk of comments from the web doc-id GraphQL route, with cursor.
     * Requires a saved web session (injected public API port).
     */
    public async listGqlChunk(mediaId: string | number, endCursor = ''): Promise<ChunkPage> {
        const pk = mediaIdToPk(mediaId)
        const shortcode = encodeShortcode(pk)
        const publicApi = requirePublicApi(this.deps.publicApi, 'listGqlChunk')
        const data = await publicApi.docIdGraphqlRequest(
            MEDIA_COMMENTS_DOC_ID,
            {
                after: endCursor || null,
                before: null,
                first: 50,
                last: null,
                media_id: pk,
                sort_order: 'popular'
            },
            { referer: `https://www.instagram.com/p/${shortcode}/` }
        )
        const connection = commentsConnection(data)
        return { items: edgeNodes(connection), nextMaxId: pageInfoCursor(connection) }
    }

    /** Comments from the web GraphQL route, drained by chunk. */
    public listGql(mediaId: string | number, amount = 50, maxRequests = 0): Promise<JsonRecord[]> {
        let requests = 0
        return collectChunks(async (cursor) => {
            requests += 1
            if (maxRequests > 0 && requests > maxRequests) return { items: [] }
            return this.listGqlChunk(mediaId, cursor ?? '')
        }, amount || undefined)
    }

    /** One GraphQL comments chunk addressed by post shortcode. */
    public listPublicGqlChunk(code: string, endCursor = ''): Promise<ChunkPage> {
        return this.listGqlChunk(this.pkFromCode(code), endCursor)
    }

    /** GraphQL comments addressed by post shortcode. */
    public listPublicGql(code: string, amount = 50, maxRequests = 0): Promise<JsonRecord[]> {
        return this.listGql(this.pkFromCode(code), amount, maxRequests)
    }

    private pkFromCode(code: string): string {
        return decodeShortcode(code.slice(0, 11)).toString()
    }

    /**
     * One chunk of threaded replies from the web doc-id GraphQL route.
     * Requires a saved web session (injected public API port).
     */
    public async threadedGqlChunk(
        mediaId: string | number,
        commentId: string | number,
        endCursor = ''
    ): Promise<ChunkPage> {
        const pk = mediaIdToPk(mediaId)
        const publicApi = requirePublicApi(this.deps.publicApi, 'threadedGqlChunk')
        const data = await publicApi.docIdGraphqlRequest(
            THREADED_COMMENTS_DOC_ID,
            {
                after: endCursor || null,
                before: null,
                first: 50,
                last: null,
                media_id: pk,
                parent_comment_id: String(commentId),
                is_chronological: null
            },
            {
                referer: `https://www.instagram.com/p/${encodeShortcode(pk)}/`,
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                friendlyName: 'PolarisPostCommentsPaginationQuery',
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const connection = commentsConnection(data)
        const items = edgeNodes(connection)
        if (items.length === 0 && Object.keys(connection).length === 0) {
            throw new Error(`Comment not found: ${String(commentId)}`)
        }
        return { items, nextMaxId: pageInfoCursor(connection) }
    }

    /** Threaded replies from the web GraphQL route, drained by chunk. */
    public threadedGql(
        mediaId: string | number,
        commentId: string | number,
        amount = 0
    ): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.threadedGqlChunk(mediaId, commentId, cursor ?? ''),
            amount || undefined
        )
    }

    /**
     * Comments for a media item: web GraphQL first, private route as
     * fallback when the GraphQL route is unavailable.
     */
    public async listAll(mediaId: string | number, amount = 20): Promise<JsonRecord[]> {
        try {
            return await this.listGql(mediaId, amount)
        } catch (error) {
            // Auth/challenge outcomes are real answers, not route
            // failures: never swallow them into a silent second route.
            if (
                error instanceof ChallengeError ||
                error instanceof LoginRequired ||
                error instanceof FeedbackRequired
            ) {
                throw error
            }
            return this.listV1(mediaId, amount)
        }
    }

    /**
     * One chunk of comment replies from `inline_child_comments/`, with the
     * child cursor exposed. (The drained {@link replies} uses the
     * `child_comments/` route.)
     */
    public async repliesChunk(
        mediaId: string | number,
        commentId: string | number,
        maxAmount = 20,
        minId?: string
    ): Promise<ChunkPage> {
        const id = mediaIdToPk(mediaId)
        const response = await get(
            this.deps.api,
            `media/${id}/comments/${String(commentId)}/inline_child_comments/`,
            { min_id: minId || undefined }
        )
        const items = asArray(response.child_comments).map((item) => asRecord(item))
        const next = response.next_min_child_cursor
        return {
            items: sliceAmount(items, maxAmount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** One stream-comments page with min/max cursors (private route). */
    public async streamCommentsV1Chunk(
        mediaId: string | number,
        minId?: string,
        maxId?: string
    ): Promise<StreamCommentsPage> {
        const page = await this.streamComments(mediaId, { minId, maxId })
        return { items: page.comments, minId: page.minId, maxId: page.maxId }
    }

    /**
     * Post a comment with the full mobile payload (breadcrumb, idempotence
     * token, container metadata) and return the created comment record.
     * Requires a signed-in session.
     */
    public async mediaComment(
        mediaId: string | number,
        text: string,
        repliedToCommentId?: string | number
    ): Promise<JsonRecord> {
        const userId = this.deps.session.userId
        if (!userId) throw new Error('mediaComment requires login')
        const id = mediaIdToPk(mediaId)
        const token = generateUuid()
        const data: Record<string, unknown> = {
            delivery_class: 'organic',
            feed_position: String(randomInt(0, 7)),
            container_module: 'feed_timeline',
            media_id: id,
            _uid: String(userId),
            tap_source: 'button',
            is_2m_enabled: 'false',
            is_carousel_bumped_post: 'false',
            is_from_swipe: 'false',
            floating_context_items: '[]',
            media_pct_watched: '0',
            user_breadcrumb: userBreadcrumb(text.length),
            idempotence_token: token,
            comment_creation_key: token,
            include_e2ee_mentioned_user_list: 'true',
            include_media_code: 'true',
            comment_text: text
        }
        if (repliedToCommentId !== undefined) {
            data.replied_to_comment_id =
                typeof repliedToCommentId === 'number' ||
                Number.isSafeInteger(Number(repliedToCommentId))
                    ? Number(repliedToCommentId)
                    : String(repliedToCommentId)
        }
        const response = await postWithDefaults(this.deps, `media/${id}/comment/`, data)
        const comment = asRecord(response.comment)
        return Object.keys(comment).length > 0 ? comment : response
    }

    public async checkOffensive(mediaId: string | number, text: string): Promise<JsonRecord> {
        const id = mediaIdToPk(mediaId)
        return postWithDefaults(this.deps, 'media/comment/check_offensive_comment/', {
            comment_text: text,
            media_id: id
        })
    }

    /**
     * Offensive-comment check with the minimal v2 payload
     * (`comment_text`/`media_id`/`_uuid`, no device defaults).
     */
    public async checkOffensiveV2(mediaId: string | number, text: string): Promise<JsonRecord> {
        if (!this.deps.session.userId) throw new Error('checkOffensiveV2 requires login')
        return post(this.deps.api, 'media/comment/check_offensive_comment/', {
            comment_text: text,
            media_id: mediaIdToPk(mediaId),
            _uuid: this.deps.session.uuids.uuid
        })
    }

    public async like(commentPk: string | number, revert = false): Promise<boolean> {
        const action = revert ? 'comment_unlike' : 'comment_like'
        return boolFromStatus(
            await postWithDefaults(this.deps, `media/${String(commentPk)}/${action}/`, {})
        )
    }

    public async unlike(commentPk: string | number): Promise<boolean> {
        return this.like(commentPk, true)
    }

    public async pin(
        mediaId: string | number,
        commentPk: string | number,
        revert = false
    ): Promise<boolean> {
        const id = mediaIdToPk(mediaId)
        const action = revert ? 'unpin' : 'pin'
        return boolFromStatus(
            await postWithDefaults(
                this.deps,
                `media/${id}/${action}_comment/${String(commentPk)}/`,
                {}
            )
        )
    }

    public async unpin(mediaId: string | number, commentPk: string | number): Promise<boolean> {
        return this.pin(mediaId, commentPk, true)
    }

    public async bulkDelete(
        mediaId: string | number,
        commentPks: ReadonlyArray<string | number>
    ): Promise<boolean> {
        const id = mediaIdToPk(mediaId)
        return boolFromStatus(
            await postWithDefaults(this.deps, `media/${id}/comment/bulk_delete/`, {
                comment_ids_to_delete: commentPks.map(String).join(','),
                container_module: 'self_comments_v2_newsfeed_you'
            })
        )
    }

    public likers(commentPk: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `media/${String(commentPk)}/comment_likers/`, { max_id: maxId }),
            amount,
            ['users']
        )
    }

    /** Comment likers from the private route (single page, sliced). */
    public async likersV1(commentPk: string | number, amount = 0): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `media/${String(commentPk)}/comment_likers/`)
        const users = asArray(response.users).map((user) => asRecord(user))
        return sliceAmount(users, amount || undefined)
    }

    /** One chunk of comment likers from the web GraphQL route, with cursor. */
    public async likersGqlChunk(commentPk: string | number, endCursor = ''): Promise<ChunkPage> {
        const variables: JsonRecord = { comment_id: String(commentPk), first: 50 }
        if (endCursor) variables.after = endCursor
        const data = await publicGraphqlQueryHash(
            this.deps.api,
            this.deps.session,
            COMMENT_LIKERS_GQL_QUERY_HASH,
            variables
        )
        const connection = asRecord(asRecord(data.comment).edge_liked_by)
        return { items: edgeNodes(connection), nextMaxId: pageInfoCursor(connection) }
    }

    /** Comment likers from the web GraphQL route, drained by chunk. */
    public likersGql(commentPk: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.likersGqlChunk(commentPk, cursor ?? ''),
            amount || undefined
        )
    }
}
