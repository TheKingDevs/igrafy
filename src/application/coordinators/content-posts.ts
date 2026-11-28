import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asRecord } from '../../shared/utils.js'
import {
    boolFromStatus,
    decodeCodeToPk,
    encodePkToCode,
    extractPkFromUrl,
    get,
    mediaIdToPk,
    paginate,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface PostsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export class PostsCoordinator {
    public constructor(private readonly deps: PostsCoordinatorDependencies) {}

    public idFromPk(pk: string | number | bigint): string {
        return mediaIdToPk(pk)
    }

    public pkFromId(id: string | number): string {
        return mediaIdToPk(id)
    }

    public codeFromPk(pk: string | number | bigint): string {
        return encodePkToCode(pk)
    }

    public pkFromCode(code: string): string {
        return decodeCodeToPk(code)
    }

    public pkFromUrl(url: string): string {
        return extractPkFromUrl(url)
    }

    public async info(mediaPk: string | number, _useCache = true): Promise<JsonRecord> {
        const response = await get(this.deps.api, `media/${mediaIdToPk(mediaPk)}/info/`)
        const items = Array.isArray(response.items) ? response.items : []
        return items.length > 0 ? asRecord(items[0]) : response
    }

    public async like(mediaId: string | number, revert = false): Promise<boolean> {
        const id = mediaIdToPk(mediaId)
        const endpoint = revert ? `media/${id}/unlike/` : `media/${id}/like/`
        return boolFromStatus(
            await postWithDefaults(this.deps, endpoint, {
                media_id: id,
                module_name: 'feed_timeline',
                radio_type: 'wifi-none',
                container_module: 'feed_timeline'
            })
        )
    }

    public async unlike(mediaId: string | number): Promise<boolean> {
        return this.like(mediaId, true)
    }

    public async delete(mediaId: string | number): Promise<boolean> {
        const id = mediaIdToPk(mediaId)
        return boolFromStatus(
            await postWithDefaults(this.deps, `media/${id}/delete/`, { media_id: id })
        )
    }

    public async edit(
        mediaId: string | number,
        data: Record<string, unknown>
    ): Promise<JsonRecord> {
        const id = mediaIdToPk(mediaId)
        return postWithDefaults(this.deps, `media/${id}/edit_media/`, {
            ...data,
            media_id: id
        })
    }

    public async archive(mediaId: string | number, revert = false): Promise<boolean> {
        const id = mediaIdToPk(mediaId)
        const action = revert ? 'undo_only_me' : 'only_me'
        return boolFromStatus(
            await postWithDefaults(this.deps, `media/${id}/${action}/`, { media_id: id })
        )
    }

    public async unarchive(mediaId: string | number): Promise<boolean> {
        return this.archive(mediaId, true)
    }

    public likers(mediaId: string | number, amount?: number): Promise<JsonRecord[]> {
        const id = mediaIdToPk(mediaId)
        return paginate(
            async (maxId) => get(this.deps.api, `media/${id}/likers/`, { max_id: maxId }),
            amount,
            ['users']
        )
    }

    public async seen(
        mediaIds: ReadonlyArray<string | number>,
        skipped: ReadonlyArray<string | number> = []
    ): Promise<JsonRecord> {
        const timestamp = Math.floor(Date.now() / 1000)
        const reels: Record<string, string[]> = {}
        for (const id of mediaIds) {
            reels[String(id)] = [`${timestamp}_${timestamp}`]
        }
        return postWithDefaults(this.deps, 'media/seen/', {
            reels,
            nuxes_skipped: skipped.map(String),
            nuxes: [],
            container_module: 'feed_timeline'
        })
    }

    public async save(
        mediaId: string | number,
        collectionPk?: string | number,
        revert = false
    ): Promise<boolean> {
        const id = mediaIdToPk(mediaId)
        const action = revert ? 'unsave' : 'save'
        const data: Record<string, unknown> = { media_id: id }
        if (collectionPk !== undefined) data.added_collection_ids = `[${String(collectionPk)}]`
        return boolFromStatus(await postWithDefaults(this.deps, `media/${id}/${action}/`, data))
    }

    public async unsave(
        mediaId: string | number,
        collectionPk?: string | number
    ): Promise<boolean> {
        return this.save(mediaId, collectionPk, true)
    }

    public async pin(pk: string | number, revert = false): Promise<boolean> {
        const id = mediaIdToPk(pk)
        const action = revert ? 'unpin' : 'pin'
        return boolFromStatus(
            await postWithDefaults(
                this.deps,
                `users/${this.deps.session.userId ?? '0'}/media/${id}/${action}/`,
                {}
            )
        )
    }

    public async unpin(pk: string | number): Promise<boolean> {
        return this.pin(pk, true)
    }

    public uploadStatus(postClientId: string): Promise<JsonRecord> {
        return get(this.deps.api, 'rupload_igphoto/status/', { post_client_id: postClientId })
    }

    public archiveFeed(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, 'feed/only_me_feed/', {
                    max_id: maxId,
                    include_feed_video: true
                }),
            amount,
            ['items']
        )
    }

    public userMedias(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `feed/user/${String(userId)}/`, {
                    max_id: maxId,
                    exclude_comment: false,
                    only_fetch_first_carousel_media: false
                }),
            amount,
            ['items']
        )
    }

    public userVideos(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `feed/user/${String(userId)}/`, {
                    max_id: maxId,
                    exclude_comment: false
                }),
            amount,
            ['items']
        ).then((items) => items.filter((item) => item.media_type === 2))
    }

    public userClips(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/user/', {
                    target_user_id: String(userId),
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    public usertagMedias(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `usertags/${String(userId)}/feed/`, { max_id: maxId }),
            amount,
            ['items']
        )
    }

    public timelineReels(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/timeline/', {
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    public exploreReels(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/discover/', {
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    public friendsReels(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/friendships_feed/', {
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    public oembed(url: string): Promise<JsonRecord> {
        return get(this.deps.api, 'oembed/', { url })
    }
}
