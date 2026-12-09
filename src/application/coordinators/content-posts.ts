import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asRecord } from '@shared/utils.js'
import {
    boolFromStatus,
    decodeCodeToPk,
    encodePkToCode,
    extractPkFromUrl,
    get,
    mediaIdToPk,
    paginate,
    post,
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
        try {
            const response = await get(this.deps.api, `media/${mediaIdToPk(mediaPk)}/info/`)
            const items = Array.isArray(response.items) ? response.items : []
            if (items.length > 0) return asRecord(items[0])
            if (Object.keys(asRecord(response.media_or_ad)).length > 0) {
                return asRecord(response.media_or_ad)
            }
        } catch {
            // Fall through to the discover metadata endpoint.
        }
        return this.infoV2(mediaPk)
    }

    /** Fallback metadata endpoint used for sponsored and ad-tagged media. */
    public async infoV2(mediaPk: string | number): Promise<JsonRecord> {
        const id = mediaIdToPk(mediaPk).split('_')[0]
        const response = await get(this.deps.api, 'discover/media_metadata/', { media_id: id })
        const media = asRecord(response.media_or_ad)
        if (Object.keys(media).length === 0) {
            throw new Error(`Media ${id} not found in discover/media_metadata/`)
        }
        return media
    }

    /** Create a note attached to a feed post or Reel. */
    public createNote(
        mediaId: string | number,
        text = '',
        options: {
            audience?: number
            noteStyle?: number
            extraData?: Readonly<Record<string, unknown>>
        } = {}
    ): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'media/create_note/v2/',
            {
                inventory_source: 'recommended_clips_chaining_model',
                media_client_position: '0',
                media_id: mediaIdToPk(mediaId),
                note_style: String(options.noteStyle ?? 13),
                carousel_index: '-1',
                text,
                _uuid: this.deps.session.uuids.uuid,
                audience: String(options.audience ?? 7),
                event_source: 'ufi',
                container_module: 'clips_viewer_clips_tab',
                ...(options.extraData ?? {})
            },
            { signed: false }
        )
    }

    /** Delete a note previously attached to a feed post or Reel. */
    public async deleteNote(
        noteId: string | number,
        extraData: Readonly<Record<string, unknown>> = {}
    ): Promise<boolean> {
        return boolFromStatus(
            await post(
                this.deps.api,
                'media/delete_note/',
                {
                    inventory_source: 'recommended_clips_chaining_model',
                    carousel_index: '-1',
                    _uuid: this.deps.session.uuids.uuid,
                    event_source: 'ufi',
                    container_module: 'clips_viewer_clips_tab',
                    note_id: String(noteId),
                    ...extraData
                },
                { signed: false }
            )
        )
    }

    /** Extract the share code from an Instagram share URL. */
    public shareCodeFromUrl(url: string): string {
        const raw = url.trim()
        if (!raw) throw new Error('Share URL is required')
        try {
            const parsed = new URL(raw)
            const parts = parsed.pathname.split('/').filter(Boolean)
            if (parts[0] === 'share' && parts[1]) return parts[1]
            if (parts[0] === 'stories' && parts[2]) return parts[2]
        } catch {
            // Fall back to the path pattern below for non-absolute URLs.
        }
        const match = raw.match(/\/(?:share|stories)\/(?:[^/]+\/)?([A-Za-z0-9_-]+)/)
        if (!match?.[1]) throw new Error(`Unable to extract share code from ${raw}`)
        return match[1]
    }

    /**
     * Decodes a share code into its media type and pk.
     *
     * @param codeOrUrl - Base64 share code or a share/stories URL.
     * @returns The decoded media type and pk.
     * @throws Error When the share code cannot be decoded.
     */
    public shareInfo(codeOrUrl: string): { type: string; pk: string } {
        const code = /^https?:\/\//i.test(codeOrUrl) ? this.shareCodeFromUrl(codeOrUrl) : codeOrUrl
        const normalized = code.replace(/-/g, '+').replace(/_/g, '/')
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
        const decoded = Buffer.from(padded, 'base64').toString('utf8')
        const [type, pk] = decoded.split('\x1d')
        if (!type || !pk) throw new Error(`Invalid Instagram share code: ${code}`)
        return { type, pk }
    }

    /** Resolve a share URL into its type and pk. */
    public shareInfoByUrl(url: string): { type: string; pk: string } {
        return this.shareInfo(this.shareCodeFromUrl(url))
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

    private buildSeenReels(mediaIds: ReadonlyArray<string | number>): Record<string, string[]> {
        const result: Record<string, string[]> = {}
        const now = Math.floor(Date.now() / 1000)
        for (const mediaId of mediaIds) {
            const raw = String(mediaId)
            const [pk, userId] = raw.includes('_')
                ? raw.split('_')
                : [raw, this.deps.session.userId ?? '0']
            const end = now
            const begin = Math.max(0, end - (100 + Math.floor(Math.random() * 2900)))
            result[`${pk}_${userId}_${userId}`] = [`${begin}_${end}`]
        }
        return result
    }

    public async seen(
        mediaIds: ReadonlyArray<string | number>,
        skipped: ReadonlyArray<string | number> = []
    ): Promise<JsonRecord> {
        return postWithDefaults(this.deps, '/v2/media/seen/', {
            container_module: 'feed_timeline',
            live_vods_skipped: {},
            nuxes_skipped: {},
            nuxes: {},
            reels: this.buildSeenReels(mediaIds),
            live_vods: {},
            reel_media_skipped: this.buildSeenReels(skipped)
        })
    }

    public mediaSeen(
        mediaIds: ReadonlyArray<string | number>,
        skipped: ReadonlyArray<string | number> = []
    ): Promise<JsonRecord> {
        return this.seen(mediaIds, skipped)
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

    /**
     * Pin/unpin any timeline media (posts, reels/clips, etc.).
     * `profileGrid` controls the target grid: omit for main profile grid, 'clips' for Reels grid.
     */
    public async pin(
        pk: string | number,
        revert = false,
        options: { profileGrid?: 'clips' | 'main' | string } = {}
    ): Promise<boolean> {
        const id = mediaIdToPk(pk)
        const action = revert ? 'unpin' : 'pin'
        const data: Record<string, unknown> = { post_id: id }
        if (options.profileGrid) data.profile_grid = options.profileGrid
        return boolFromStatus(
            await postWithDefaults(this.deps, `users/${action}_timeline_media/`, data)
        )
    }

    public async unpin(
        pk: string | number,
        options: { profileGrid?: 'clips' | 'main' | string } = {}
    ): Promise<boolean> {
        return this.pin(pk, true, options)
    }

    public async clipPin(pk: string | number, revert = false): Promise<boolean> {
        return this.pin(pk, revert, { profileGrid: 'clips' })
    }

    public async clipUnpin(pk: string | number): Promise<boolean> {
        return this.clipPin(pk, true)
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
