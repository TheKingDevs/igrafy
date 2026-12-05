import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import {
    boolFromStatus,
    get,
    mediaIdToPk,
    paginate,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'
import { asArray, asRecord } from '@shared/utils.js'

export interface CommentsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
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

    public add(
        mediaId: string | number,
        text: string,
        repliedToCommentId?: string | number
    ): Promise<JsonRecord> {
        const id = mediaIdToPk(mediaId)
        const data: Record<string, unknown> = {
            comment_text: text,
            container_module: 'feed_timeline',
            feed_position: '0',
            idempotence_token: this.deps.session.uuids.uuid,
            inventory_source: 'media_or_ad',
            delivery_class: 'organic',
            radio_type: 'wifi-none'
        }
        if (repliedToCommentId !== undefined) {
            data.replied_to_comment_id = String(repliedToCommentId)
        }
        return postWithDefaults(this.deps, `media/${id}/comment/`, data)
    }

    public async checkOffensive(mediaId: string | number, text: string): Promise<JsonRecord> {
        const id = mediaIdToPk(mediaId)
        return postWithDefaults(this.deps, 'media/comment/check_offensive_comment/', {
            comment_text: text,
            media_id: id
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
}
