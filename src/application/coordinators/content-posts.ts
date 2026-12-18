import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { PublicApiPort } from '@application/ports/public-api.js'
import {
    INSTAGRAM_PRIVATE_GRAPHQL_URL,
    INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL
} from '@shared/instagram-links.js'
import { asArray, asRecord, compactJson } from '@shared/utils.js'
import {
    boolFromStatus,
    decodeCodeToPk,
    encodePkToCode,
    extractPkFromUrl,
    get,
    mediaIdToPk,
    paginate,
    post,
    postWithAction,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'
import {
    collectChunks,
    edgeNodes,
    hasPrivateAuth,
    nestedRecord,
    pageInfoCursor,
    publicGraphqlQueryHash,
    requirePublicApi,
    sliceAmount,
    type ChunkPage
} from './content-chunk.js'

export interface PostsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
    /** Saved-session web helper used by the doc-id GraphQL variants. */
    readonly publicApi?: PublicApiPort
}

const MEDIA_INFO_DOC_ID = '27830990013244856'
const MEDIA_LIKERS_DOC_ID = '24452425501069647'
const PROFILE_TIMELINE_DOC_ID = '56030350814417327502004290437'
const USER_MEDIAS_GQL_QUERY_HASH = 'e7e2f4da4b02303f74f0841279e52d76'
const USERTAG_MEDIAS_GQL_QUERY_HASH = 'be13233562af2d229b008d2976b998b5'

/** Find the profile-timeline payload anywhere inside a GraphQL response. */
const findTimelinePayload = (value: unknown, depth = 0): JsonRecord => {
    if (depth > 8) return {}
    const record = asRecord(value)
    if (Array.isArray(record.profile_grid_items)) return record
    for (const child of Object.values(record)) {
        const found = findTimelinePayload(child, depth + 1)
        if (Object.keys(found).length > 0) return found
    }
    return {}
}

/** Fill `pk`/`id`/`user.pk` aliases on a timeline media record. */
const normalizeTimelineMedia = (media: JsonRecord): JsonRecord => {
    const user = { ...asRecord(media.user) }
    if (user.pk === undefined && user.id !== undefined) user.pk = user.id
    const result: JsonRecord = { ...media, user }
    const mediaId = String(media.id ?? media.pk ?? '')
    if (result.pk === undefined && mediaId) result.pk = mediaId.split('_')[0]
    if (mediaId && !mediaId.includes('_') && user.pk !== undefined) {
        result.id = `${mediaId}_${String(user.pk)}`
    }
    if (result.taken_at === undefined && media['1ltaken_at'] !== undefined) {
        result.taken_at = media['1ltaken_at']
    }
    if (Array.isArray(media.carousel_media)) {
        result.carousel_media = media.carousel_media.map((item) =>
            normalizeTimelineMedia(asRecord(item))
        )
    }
    return result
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

    /** Leading media pk from a media id (`pk_userPk` or bare pk). */
    public mediaPk(mediaId: string | number): string {
        const raw = String(mediaId ?? '')
        if (!raw) {
            throw new TypeError(
                "mediaId is required (got empty). Pass a media id like '2277033926878261772' or '2277033926878261772_1903424587'."
            )
        }
        return raw.split('_')[0] as string
    }

    /**
     * Media info from the private `media/{pk}/info/` route only, without the
     * discover-metadata fallback {@link info} applies.
     */
    public async infoV1(mediaPk: string | number): Promise<JsonRecord> {
        const pk = this.mediaPk(mediaPk)
        const response = await get(this.deps.api, `media/${pk}/info/`)
        const items = asArray(response.items)
        if (items.length === 0) throw new Error(`Media not found: ${pk}`)
        return asRecord(items[0])
    }

    /**
     * Media info from the web doc-id GraphQL route (shortcode based).
     * Requires a saved web session (injected public API port).
     */
    public async infoGql(mediaPk: string | number): Promise<JsonRecord> {
        const pk = this.mediaPk(mediaPk)
        const shortcode = this.codeFromPk(pk)
        const publicApi = requirePublicApi(this.deps.publicApi, 'infoGql')
        const data = await publicApi.docIdGraphqlRequest(
            MEDIA_INFO_DOC_ID,
            {
                shortcode,
                __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: false,
                __relay_internal__pv__PolarisMultiCaptionCarouselEnabledrelayprovider: true
            },
            {
                referer: `https://www.instagram.com/p/${shortcode}/`,
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                friendlyName: 'PolarisPostRootQuery',
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const media = asRecord(data.xdt_shortcode_media ?? data.shortcode_media)
        if (Object.keys(media).length > 0) return normalizeTimelineMedia(media)
        const items = asArray(nestedRecord(data, 'xdt_api__v1__media__shortcode__web_info').items)
        if (items.length === 0) throw new Error(`Media not found: ${pk}`)
        return normalizeTimelineMedia(asRecord(items[0]))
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
            await postWithAction(this.deps, endpoint, {
                media_id: id,
                module_name: 'feed_timeline',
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

    /**
     * Media likers from the web doc-id GraphQL route. The route returns the
     * full liker list in one page, so the chunk cursor is always absent.
     * Requires a saved web session (injected public API port).
     */
    public async likersGqlChunk(mediaPk: string | number): Promise<ChunkPage> {
        const pk = this.mediaPk(mediaPk)
        const publicApi = requirePublicApi(this.deps.publicApi, 'likersGqlChunk')
        const data = await publicApi.docIdGraphqlRequest(
            MEDIA_LIKERS_DOC_ID,
            { id: pk },
            {
                referer: `https://www.instagram.com/p/${this.codeFromPk(pk)}/`,
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const users = asArray(nestedRecord(data, 'xdt_api__v1__likes__media_id__likers').users)
        return { items: users.map((user) => asRecord(user)) }
    }

    /** Media likers from the web GraphQL route, sliced to `amount`. */
    public async likersGql(mediaPk: string | number, amount = 0): Promise<JsonRecord[]> {
        const chunk = await this.likersGqlChunk(mediaPk)
        return sliceAmount(chunk.items, amount || undefined)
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
        return boolFromStatus(await postWithAction(this.deps, `media/${id}/${action}/`, data))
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
        return collectChunks(
            (cursor) => this.archiveMediasPaginatedV1(amount || 0, cursor ?? ''),
            amount
        )
    }

    /** One page of archived media plus its cursor (`feed/only_me_feed/`). */
    public async archiveMediasPaginatedV1(amount = 0, endCursor = ''): Promise<ChunkPage> {
        const response = await get(this.deps.api, 'feed/only_me_feed/', {
            max_id: endCursor || undefined,
            include_feed_video: true
        })
        const items = asArray(response.items).map((item) => {
            const record = asRecord(item)
            const media = asRecord(record.media)
            return Object.keys(media).length > 0 ? media : record
        })
        const next = response.max_id ?? response.next_max_id
        return {
            items: sliceAmount(items, amount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** Archived media drained through {@link archiveMediasPaginatedV1}. */
    public archiveMediasV1(amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.archiveMediasPaginatedV1(amount, cursor ?? ''),
            amount || undefined
        )
    }

    /** One page of a user's media from the private feed route, with cursor. */
    public async userMediasPaginatedV1(
        userId: string | number,
        amount = 33,
        endCursor = ''
    ): Promise<ChunkPage> {
        const response = await get(this.deps.api, `feed/user/${String(userId)}/`, {
            max_id: endCursor,
            count: amount || undefined,
            exclude_comment: false,
            only_fetch_first_carousel_media: false,
            rank_token: this.deps.session.uuids.uuid,
            ranked_content: 'true'
        })
        const items = asArray(response.items).map((item) => asRecord(item))
        const next = response.next_max_id ?? response.max_id
        return {
            items: sliceAmount(items, amount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** One private-feed chunk of a user's media (33 per page), with cursor. */
    public userMediasChunkV1(userId: string | number, endCursor = ''): Promise<ChunkPage> {
        return this.userMediasPaginatedV1(userId, 33, endCursor)
    }

    /** A user's media from the private feed route, drained by chunk. */
    public userMediasV1(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.userMediasPaginatedV1(userId, amount || 33, cursor ?? ''),
            amount || undefined
        )
    }

    private async userMediasChunkAppGql(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        const count = !amount || amount > 50 ? 50 : amount
        const variables: JsonRecord = {
            request_media_chunk: true,
            skip_clips_captions_fields: false,
            fetch_profile_grid_items: true,
            exclude_comment: 'false',
            request_hints_chunk: false,
            include_unseen_media_ids: false,
            exclude_pinned_posts: false,
            enable_carousel_media_count_in_deferred: true,
            include_fb_mentioned_users: false,
            include_attribution_ui_data: true,
            include_profile_grid_rendering_option: false,
            count,
            initial_count_carousel_media: 5,
            exclude_collaborative_posts: false,
            include_is_photo_comments_composer_enabled_for_author: false,
            include_associated_highlights: false,
            include_attribution_ui_data_v2: true,
            include_media_notes_fields: true,
            include_eligible_insights_entrypoints: false,
            include_accessibility_caption_for_carousel: true,
            defer_maybe_non_essential_lightweight_fields: false,
            num_previews_for_associated_highlights: 3,
            include_videos_for_associated_highlights: false,
            exclude_user: false,
            defer_hints_chunk: false,
            exclude_highlights: true,
            include_ring_creator_fields: false,
            include_timeline_ordered_edge: false,
            user_id: String(userId),
            exclude_besties_content: true,
            force_compute_user_tags: false,
            enable_profile_fm_integration: false,
            include_is_unseen_by_viewer: false
        }
        if (endCursor) variables.max_id = endCursor
        const response = await post(
            this.deps.api,
            'graphql/query',
            {
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: 'IGProfileTimelineQuery',
                fb_api_caller_class: 'graphservice',
                client_doc_id: PROFILE_TIMELINE_DOC_ID,
                variables: compactJson(variables)
            },
            {
                url: INSTAGRAM_PRIVATE_GRAPHQL_URL,
                signed: false,
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'X-FB-Friendly-Name': 'IGProfileTimelineQuery',
                    'X-Client-Doc-Id': PROFILE_TIMELINE_DOC_ID
                }
            }
        )
        const timeline = findTimelinePayload(asRecord(response.data ?? response))
        if (Object.keys(timeline).length === 0) {
            throw new Error('Missing profile timeline payload in GraphQL response')
        }
        const items = asArray(timeline.profile_grid_items)
            .map((item) => asRecord(asRecord(item).media))
            .filter((media) => Object.keys(media).length > 0)
            .map(normalizeTimelineMedia)
        let nextMaxId: string | undefined
        if (timeline.more_available) {
            const next = timeline.next_max_id ?? timeline.profile_grid_items_cursor
            if (typeof next === 'string' && next) nextMaxId = next
        }
        return { items: sliceAmount(items, amount || undefined), nextMaxId }
    }

    private async userMediasChunkPublicGql(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        const variables: JsonRecord = {
            id: String(userId),
            first: !amount || amount > 50 ? 50 : amount,
            after: endCursor ?? null
        }
        const data = await publicGraphqlQueryHash(
            this.deps.api,
            this.deps.session,
            USER_MEDIAS_GQL_QUERY_HASH,
            variables
        )
        const connection = nestedRecord(data, 'user', 'edge_owner_to_timeline_media')
        return {
            items: sliceAmount(edgeNodes(connection), amount || undefined),
            nextMaxId: pageInfoCursor(connection)
        }
    }

    /**
     * One GraphQL chunk of a user's media, with cursor. Signed-in sessions
     * use the mobile profile-timeline query; without private auth the public
     * web connection is the fallback. Cursors are prefixed by route
     * (`app:`/`public:`) so pages never mix routes.
     */
    public async userMediasChunkGql(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        const routed = /^(app|public):/.exec(endCursor ?? '')
        if (routed) {
            const route = routed[1] as string
            const cursor = (endCursor as string).slice(route.length + 1)
            if (route === 'public' && hasPrivateAuth(this.deps.session)) {
                throw new Error('Use the same authentication for a routed public cursor')
            }
            const chunk =
                route === 'app'
                    ? await this.userMediasChunkAppGql(userId, amount, cursor)
                    : await this.userMediasChunkPublicGql(userId, amount, cursor)
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `${route}:${chunk.nextMaxId}` : undefined
            }
        }
        try {
            const chunk = await this.userMediasChunkAppGql(userId, amount, endCursor)
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `app:${chunk.nextMaxId}` : undefined
            }
        } catch (error) {
            if (hasPrivateAuth(this.deps.session) || endCursor) throw error
            const chunk = await this.userMediasChunkPublicGql(userId, amount, endCursor)
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `public:${chunk.nextMaxId}` : undefined
            }
        }
    }

    /** One GraphQL page of a user's media; same chunk as {@link userMediasChunkGql}. */
    public userMediasPaginatedGql(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        return this.userMediasChunkGql(userId, amount, endCursor)
    }

    /** A user's media from the GraphQL routes, drained by chunk. */
    public userMediasGql(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.userMediasChunkGql(userId, amount, cursor),
            amount || undefined
        )
    }

    /**
     * One page of a user's media with a route-prefixed cursor (`v1:`/`gql:`).
     * Signed-in sessions and v1-shaped cursors use the private feed route;
     * otherwise the GraphQL route is tried first with a private fallback.
     */
    public async userMediasPaginated(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        const routed = /^(v1|gql):/.exec(endCursor ?? '')
        if (routed) {
            const route = routed[1] as string
            const cursor = (endCursor as string).slice(route.length + 1)
            const chunk =
                route === 'v1'
                    ? await this.userMediasPaginatedV1(userId, amount || 33, cursor)
                    : await this.userMediasChunkGql(userId, amount, cursor)
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `${route}:${chunk.nextMaxId}` : undefined
            }
        }
        const v1Cursor = Boolean(endCursor && endCursor.includes('_'))
        if (hasPrivateAuth(this.deps.session) || v1Cursor) {
            try {
                const chunk = await this.userMediasPaginatedV1(
                    userId,
                    amount || 33,
                    endCursor ?? ''
                )
                return {
                    items: chunk.items,
                    nextMaxId: chunk.nextMaxId ? `v1:${chunk.nextMaxId}` : undefined
                }
            } catch (error) {
                if (endCursor) throw error
                const chunk = await this.userMediasChunkGql(userId, amount)
                return {
                    items: chunk.items,
                    nextMaxId: chunk.nextMaxId ? `gql:${chunk.nextMaxId}` : undefined
                }
            }
        }
        try {
            const chunk = await this.userMediasChunkGql(userId, amount, endCursor)
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `gql:${chunk.nextMaxId}` : undefined
            }
        } catch (error) {
            if (endCursor) throw error
            const chunk = await this.userMediasPaginatedV1(userId, amount || 33, '')
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `v1:${chunk.nextMaxId}` : undefined
            }
        }
    }

    /** One chunk of a user's media; same page as {@link userMediasPaginated}. */
    public userMediasChunk(userId: string | number, endCursor?: string): Promise<ChunkPage> {
        return this.userMediasPaginated(userId, 0, endCursor)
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

    /** One page of a user's videos from `igtv/channel/`, with cursor. */
    public async userVideosPaginatedV1(
        userId: string | number,
        amount = 50,
        endCursor = ''
    ): Promise<ChunkPage> {
        const response = await get(this.deps.api, 'igtv/channel/', {
            id: `uservideo_${String(userId)}`,
            count: amount,
            max_id: endCursor
        })
        const items = asArray(response.items).map((item) => asRecord(item))
        const next = response.next_max_id ?? response.max_id
        return {
            items: sliceAmount(items, amount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** One chunk of a user's videos (50 per page), with cursor. */
    public userVideosChunkV1(userId: string | number, endCursor = ''): Promise<ChunkPage> {
        return this.userVideosPaginatedV1(userId, 50, endCursor)
    }

    /** A user's videos from `igtv/channel/`, drained by chunk. */
    public userVideosV1(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.userVideosPaginatedV1(userId, amount || 50, cursor ?? ''),
            amount || undefined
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

    /** One page of a user's clips from `clips/user/`, with cursor. */
    public async userClipsPaginatedV1(
        userId: string | number,
        amount = 50,
        endCursor = ''
    ): Promise<ChunkPage> {
        const response = await postWithDefaults(this.deps, 'clips/user/', {
            target_user_id: String(userId),
            max_id: endCursor,
            page_size: amount,
            include_feed_video: 'true'
        })
        const items = asArray(response.items).map((item) => {
            const record = asRecord(item)
            const media = asRecord(record.media)
            return Object.keys(media).length > 0 ? media : record
        })
        const next = nestedRecord(response, 'paging_info').max_id
        return {
            items: sliceAmount(items, amount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** One chunk of a user's clips (50 per page), with cursor. */
    public userClipsChunkV1(userId: string | number, endCursor = ''): Promise<ChunkPage> {
        return this.userClipsPaginatedV1(userId, 50, endCursor)
    }

    /** A user's clips from `clips/user/`, drained by chunk. */
    public userClipsV1(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.userClipsPaginatedV1(userId, amount || 50, cursor ?? ''),
            amount || undefined
        )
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

    /** One page of media tagging a user from `usertags/{id}/feed/`, with cursor. */
    public async usertagMediasPaginatedV1(
        userId: string | number,
        amount = 0,
        endCursor = ''
    ): Promise<ChunkPage> {
        const response = await get(this.deps.api, `usertags/${String(userId)}/feed/`, {
            max_id: endCursor
        })
        const items = asArray(response.items).map((item) => asRecord(item))
        const next = response.next_max_id ?? response.max_id
        return {
            items: sliceAmount(items, amount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** One chunk of media tagging a user, with cursor. */
    public usertagMediasV1Chunk(userId: string | number, maxId = ''): Promise<ChunkPage> {
        return this.usertagMediasPaginatedV1(userId, 0, maxId)
    }

    /** Media tagging a user from the private route, drained by chunk. */
    public usertagMediasV1(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.usertagMediasPaginatedV1(userId, amount, cursor ?? ''),
            amount || undefined
        )
    }

    /** One page of media tagging a user from the web GraphQL route, with cursor. */
    public async usertagMediasPaginatedGql(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        const variables: JsonRecord = {
            id: String(userId),
            first: !amount || amount > 50 ? 50 : amount
        }
        if (endCursor) variables.after = endCursor
        const data = await publicGraphqlQueryHash(
            this.deps.api,
            this.deps.session,
            USERTAG_MEDIAS_GQL_QUERY_HASH,
            variables
        )
        const connection = nestedRecord(data, 'user', 'edge_user_to_photos_of_you')
        return {
            items: sliceAmount(edgeNodes(connection), amount || undefined),
            nextMaxId: pageInfoCursor(connection)
        }
    }

    /** Media tagging a user from the web GraphQL route, drained by chunk. */
    public usertagMediasGql(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.usertagMediasPaginatedGql(userId, amount, cursor),
            amount || undefined
        )
    }

    /**
     * One page of media tagging a user with a route-prefixed cursor
     * (`v1:` when the private route served it). Signed-in sessions use the
     * private route; otherwise GraphQL first with a private fallback.
     */
    public async usertagMediasPaginated(
        userId: string | number,
        amount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        if (endCursor?.startsWith('v1:')) {
            const chunk = await this.usertagMediasPaginatedV1(userId, amount, endCursor.slice(3))
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `v1:${chunk.nextMaxId}` : undefined
            }
        }
        if (hasPrivateAuth(this.deps.session)) {
            return this.usertagMediasPaginatedV1(userId, amount, endCursor ?? '')
        }
        try {
            return await this.usertagMediasPaginatedGql(userId, amount, endCursor)
        } catch (error) {
            if (endCursor) throw error
            const chunk = await this.usertagMediasPaginatedV1(userId, amount, '')
            return {
                items: chunk.items,
                nextMaxId: chunk.nextMaxId ? `v1:${chunk.nextMaxId}` : undefined
            }
        }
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

    /** Reels from accounts the viewer follows (`clips/connected/`). */
    public friendsReels(amount?: number): Promise<JsonRecord[]> {
        return this.clipsConnected(amount)
    }

    /** Connected (following) clips feed, paginated by `max_id`. */
    public clipsConnected(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/connected/', {
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    /** Discover clips feed, paginated by `max_id`. */
    public clipsDiscover(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/discover/', {
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    /** Social discover clips feed, paginated by `max_id`. */
    public clipsDiscoverSocial(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                postWithDefaults(this.deps, 'clips/discover/social/', {
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    /** Validate a Reel/story link URL before attaching it. */
    public validateReelUrl(url: string): Promise<JsonRecord> {
        if (!url.trim()) throw new TypeError('url must not be blank')
        return postWithDefaults(this.deps, 'media/validate_reel_url/', {
            url,
            _uid: String(this.deps.session.userId ?? '')
        })
    }

    public oembed(url: string): Promise<JsonRecord> {
        return get(this.deps.api, 'oembed/', { url })
    }
}
