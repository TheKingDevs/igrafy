import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asArray, asRecord } from '../../shared/utils.js'
import {
    boolFromStatus,
    get,
    mediaIdToPk,
    paginate,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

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
