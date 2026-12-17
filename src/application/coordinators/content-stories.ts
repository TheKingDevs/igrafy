import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RequestContext } from '@infra/http/private-api.js'
import type { PublicApi } from '@infra/http/public-api.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { INSTAGRAM_PUBLIC_GRAPHQL_URL } from '@shared/instagram-links.js'
import { asArray, asRecord } from '@shared/utils.js'
import { resolveMedia, safeFilename } from '@infra/media/media.js'
import { IG_SUPPORTED_CAPABILITIES } from '@infra/config/constants.js'
import { collectChunks, sliceAmount, type ChunkPage } from './content-chunk.js'
import {
    storyMusicExtraData,
    type MusicExtraDataOptions,
    type MusicTrackInput
} from './music-extra-data.js'
import {
    boolFromStatus,
    get,
    mediaIdToPk,
    paginate,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface StoriesCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    /** Login-free web helper used by `userStoriesWeb`. */
    readonly publicApi?: PublicApi
}

const STORIES_WEB_DOC_ID = '29184890191114309'
const STORIES_WEB_FRIENDLY_NAME = 'PolarisStoriesV3ReelPageStandaloneQuery'
const SUPPORTED_CAPABILITIES = JSON.stringify(IG_SUPPORTED_CAPABILITIES)

export class StoriesCoordinator {
    public constructor(private readonly deps: StoriesCoordinatorDependencies) {}

    public pkFromUrl(url: string): string {
        const path = new URL(url).pathname
        const parts = path.split('/').filter((part) => /^[0-9]+$/.test(part))
        if (!parts[0]) throw new Error(`Unable to extract story pk from URL: ${url}`)
        return parts[0]
    }

    public async info(storyPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, `media/${mediaIdToPk(storyPk)}/info/`)
        const items = asArray(response.items)
        return items.length > 0 ? asRecord(items[0]) : response
    }

    public async userStories(userId: string | number, _amount?: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `feed/user/${String(userId)}/story/`)
        const reel = asRecord(response.reel)
        return asArray(reel.items).map((item) => asRecord(item))
    }

    /**
     * Fetch a user's stories through the modern web GraphQL API. Requires a
     * saved session and the `fb_dtsg` token from the logged-in web page.
     */
    public async userStoriesWeb(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        const publicApi = this.deps.publicApi
        if (!publicApi) throw new Error('userStoriesWeb requires a PublicApi instance')
        const data = await publicApi.docIdGraphqlRequest(
            STORIES_WEB_DOC_ID,
            {
                reel_ids_arr: [String(userId)],
                __relay_internal__pv__PolarisCommunityNoteStoriesLabelEnabledrelayprovider: true
            },
            {
                url: INSTAGRAM_PUBLIC_GRAPHQL_URL,
                referer: `https://www.instagram.com/stories/${encodeURIComponent(String(userId))}/`,
                friendlyName: STORIES_WEB_FRIENDLY_NAME,
                includeFbDtsg: true
            }
        )
        const root = asRecord(data.xdt_api__v1__feed__reels_media)
        const stories = asArray(root.reels_media).flatMap((reel) =>
            asArray(asRecord(reel).items).map((item) => asRecord(item))
        )
        return amount === undefined ? stories : stories.slice(0, Math.max(0, amount))
    }

    /**
     * Story info resolved through the author's story reel: the full media id
     * (`pk_userPk`) selects the author, a bare pk is first resolved through
     * {@link info}. Throws when the story is not in the author's reel.
     */
    public async infoV1(storyPk: string | number): Promise<JsonRecord> {
        const raw = String(storyPk)
        let pk = mediaIdToPk(raw)
        let userId = raw.includes('_') ? raw.split('_')[1] : undefined
        if (!userId) {
            const media = await this.info(pk)
            const user = asRecord(media.user)
            userId = String(user.pk ?? user.id ?? '')
            pk = mediaIdToPk(String(media.pk ?? media.id ?? pk))
        }
        if (!userId) throw new Error(`Story not found: ${raw}`)
        const stories = await this.userStoriesV1(userId)
        const found = stories.find(
            (story) => mediaIdToPk(String(story.pk ?? story.id ?? '')) === pk
        )
        if (!found) throw new Error(`Story not found: ${raw}`)
        return found
    }

    /**
     * A user's stories from the private `feed/user/{id}/story/` route with
     * the supported-capabilities parameter.
     */
    public async userStoriesV1(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `feed/user/${String(userId)}/story/`, {
            supported_capabilities_new: SUPPORTED_CAPABILITIES
        })
        const reel = asRecord(response.reel)
        const stories = asArray(reel.items).map((item) => asRecord(item))
        return amount === undefined ? stories : stories.slice(0, Math.max(0, amount))
    }

    /**
     * Stories for several users from the web GraphQL route (batches of 25),
     * one record per author with its `stories` list attached. Requires a
     * saved web session.
     */
    public async usersStoriesGql(
        userIds: ReadonlyArray<string | number>,
        amount = 0
    ): Promise<JsonRecord[]> {
        if (userIds.length === 0) return []
        const publicApi = this.deps.publicApi
        if (!publicApi) throw new Error('usersStoriesGql requires a PublicApi instance')
        const users: JsonRecord[] = []
        for (let start = 0; start < userIds.length; start += 25) {
            const batch = userIds.slice(start, start + 25).map(String)
            const data = await publicApi.docIdGraphqlRequest(
                STORIES_WEB_DOC_ID,
                {
                    reel_ids_arr: batch,
                    __relay_internal__pv__PolarisCommunityNoteStoriesLabelEnabledrelayprovider: true
                },
                {
                    url: INSTAGRAM_PUBLIC_GRAPHQL_URL,
                    referer: 'https://www.instagram.com/stories/',
                    friendlyName: STORIES_WEB_FRIENDLY_NAME,
                    includeFbDtsg: true
                }
            )
            const root = asRecord(data.xdt_api__v1__feed__reels_media)
            if (!Array.isArray(root.reels_media)) {
                throw new Error('Malformed web stories response')
            }
            for (const entry of root.reels_media) {
                const reel = asRecord(entry)
                if (!Array.isArray(reel.items)) throw new Error('Malformed web stories response')
                const items = reel.items
                    .map((item) => asRecord(item))
                    .slice(0, amount > 0 ? amount : undefined)
                if (items.length === 0) continue
                const author = { ...asRecord(items[0]?.user) }
                users.push({ ...author, stories: items })
            }
        }
        return users
    }

    /** A user's stories from the web GraphQL route. */
    public async userStoriesGql(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        const users = await this.usersStoriesGql([userId], amount ?? 0)
        const stories = asArray(users[0]?.stories).map((item) => asRecord(item))
        return amount === undefined ? stories : stories.slice(0, Math.max(0, amount))
    }

    /**
     * Build the `extra_data` payload that burns a music track into a story
     * video. Pure builder; see `music-extra-data.ts` for the shape.
     */
    public storyMusicExtraData(
        track: MusicTrackInput,
        options: MusicExtraDataOptions = {}
    ): JsonRecord {
        return storyMusicExtraData(track, options)
    }

    public async archiveDays(amount?: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'archive/reel/day_shells/', {
            include_suggested_highlights: false,
            include_cover: 0,
            is_in_archive_home: true,
            include_archive_suggestions: false
        })
        const items = asArray(response.items).map((item) => asRecord(item))
        return amount === undefined ? items : items.slice(0, Math.max(0, amount))
    }

    public archiveStories(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, 'feed/reels_media_stream/', {
                    include_suggested_highlights: false,
                    max_id: maxId
                }),
            amount,
            ['items']
        )
    }

    /**
     * One page of archived story days plus its cursor
     * (`archive/reel/day_shells_paginated/`).
     */
    public async archiveDaysPaginatedV1(
        amount = 0,
        endCursor = '',
        options: { includeMemories?: boolean; reelId?: string } = {}
    ): Promise<ChunkPage> {
        const response = await get(this.deps.api, 'archive/reel/day_shells_paginated/', {
            timezone_offset: this.deps.context.timezoneOffset,
            include_memories: options.includeMemories === false ? '0' : '1',
            max_id: endCursor || undefined,
            reel_id: options.reelId || undefined
        })
        const items = asArray(response.items).map((item) => asRecord(item))
        const next = response.max_id
        return {
            items: sliceAmount(items, amount || undefined),
            nextMaxId: typeof next === 'string' && next ? next : undefined
        }
    }

    /** Archived story days drained through {@link archiveDaysPaginatedV1}. */
    public archiveDaysV1(amount = 0, includeMemories = true): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.archiveDaysPaginatedV1(amount, cursor ?? '', { includeMemories }),
            amount || undefined
        )
    }

    /**
     * Archived stories resolved day by day: archive days first, then
     * `feed/reels_media_stream/` batches of up to 50 day ids.
     */
    public async archiveStoriesV1(amount = 0): Promise<JsonRecord[]> {
        const days = await this.archiveDaysV1(0)
        const stories: JsonRecord[] = []
        for (let start = 0; start < days.length; start += 50) {
            const dayIds = days
                .slice(start, start + 50)
                .map((day) => day.id)
                .filter((id) => id !== undefined && id !== null && id !== '')
                .map(String)
            if (dayIds.length === 0) continue
            const response = await postWithDefaults(this.deps, 'feed/reels_media_stream/', {
                reel_ids: dayIds,
                reason: 'on_tap',
                source: 'archive',
                batch_size: dayIds.length
            })
            const reels = [
                ...asArray(response.reels),
                ...Object.values(asRecord(response.reels_media))
            ]
            for (const entry of reels) {
                for (const item of asArray(asRecord(entry).items)) {
                    stories.push(asRecord(item))
                    if (amount > 0 && stories.length >= amount) return stories.slice(0, amount)
                }
            }
        }
        return stories
    }

    private buildSeenReels(storyPks: ReadonlyArray<string | number>): Record<string, string[]> {
        const result: Record<string, string[]> = {}
        const now = Math.floor(Date.now() / 1000)
        for (const storyId of storyPks) {
            const raw = mediaIdToPk(storyId)
            const end = now
            const begin = Math.max(0, end - (100 + Math.floor(Math.random() * 2900)))
            result[`${raw}_${raw}_${raw}`] = [`${begin}_${end}`]
        }
        return result
    }

    public async seen(
        storyPks: ReadonlyArray<string | number>,
        skipped: ReadonlyArray<string | number> = []
    ): Promise<JsonRecord> {
        return postWithDefaults(this.deps, '/v2/media/seen/', {
            container_module: 'feed_timeline',
            live_vods_skipped: {},
            nuxes_skipped: {},
            nuxes: {},
            reels: this.buildSeenReels(storyPks),
            live_vods: {},
            reel_media_skipped: this.buildSeenReels(skipped)
        })
    }

    public async like(storyId: string | number, revert = false): Promise<boolean> {
        const id = mediaIdToPk(storyId)
        const endpoint = revert
            ? 'story_interactions/unsend_story_like'
            : 'story_interactions/send_story_like'
        return boolFromStatus(
            await postWithDefaults(this.deps, endpoint, {
                media_id: id,
                container_module: 'reel_feed_timeline',
                tray_session_id: this.deps.session.uuids.traySessionId,
                viewer_session_id: this.deps.session.uuids.clientSessionId
            })
        )
    }

    public async unlike(storyId: string | number): Promise<boolean> {
        return this.like(storyId, true)
    }

    public async pollVote(
        storyId: string | number,
        pollId: string | number,
        vote: number
    ): Promise<boolean> {
        const id = mediaIdToPk(storyId)
        return boolFromStatus(
            await postWithDefaults(this.deps, `media/${id}/${String(pollId)}/story_poll_vote/`, {
                vote: String(vote),
                radio_type: 'wifi-none',
                container_module: 'reel_feed_timeline'
            })
        )
    }

    public viewers(storyPk: string | number, amount?: number): Promise<JsonRecord[]> {
        const id = mediaIdToPk(storyPk)
        return paginate(
            async (maxId) =>
                get(this.deps.api, `media/${id}/list_reel_media_viewer/`, { max_id: maxId }),
            amount,
            ['users', 'viewers']
        )
    }

    public likers(storyPk: string | number, amount?: number): Promise<JsonRecord[]> {
        return this.viewers(storyPk, amount).then((items) =>
            items.filter((item) => item.has_liked === true)
        )
    }

    private async viewersChunkInternal(
        storyPk: string | number,
        maxAmount: number,
        maxId: string,
        likersOnly: boolean
    ): Promise<ChunkPage> {
        const id = mediaIdToPk(storyPk)
        const items: JsonRecord[] = []
        const seen = new Set<string>()
        let cursor: string | undefined = maxId || undefined
        for (let page = 0; page < 200; page += 1) {
            const response = await get(this.deps.api, `media/${id}/list_reel_media_viewer/`, {
                supported_capabilities_new: SUPPORTED_CAPABILITIES,
                max_id: cursor
            })
            for (const entry of asArray(response.viewers ?? response.users)) {
                const viewer = asRecord(entry)
                if (likersOnly && viewer.has_liked !== true) continue
                const user = likersOnly ? asRecord(viewer.user) : viewer
                const record = Object.keys(user).length > 0 ? user : viewer
                const pk = String(record.pk ?? record.id ?? '')
                if (pk && seen.has(pk)) continue
                if (pk) seen.add(pk)
                items.push(record)
            }
            const next = response.next_max_id
            cursor = typeof next === 'string' && next ? next : undefined
            if (!cursor || (maxAmount > 0 && items.length >= maxAmount)) break
        }
        return { items: sliceAmount(items, maxAmount || undefined), nextMaxId: cursor }
    }

    /**
     * Story viewers as one deduplicated chunk (up to `maxAmount` when given)
     * plus the cursor for the next chunk.
     */
    public viewersChunk(storyPk: string | number, maxAmount = 0, maxId = ''): Promise<ChunkPage> {
        return this.viewersChunkInternal(storyPk, maxAmount, maxId, false)
    }

    /** Story likers as one deduplicated chunk plus its cursor. */
    public likersChunk(storyPk: string | number, maxAmount = 0, maxId = ''): Promise<ChunkPage> {
        return this.viewersChunkInternal(storyPk, maxAmount, maxId, true)
    }

    public async delete(storyPk: string | number): Promise<boolean> {
        const id = mediaIdToPk(storyPk)
        return boolFromStatus(
            await postWithDefaults(this.deps, `media/${id}/delete/`, { media_id: id })
        )
    }

    private static pickBestUrl(candidates: unknown[]): string | undefined {
        const records = candidates.map((item) => asRecord(item))
        records.sort((a, b) => {
            const aw = Number(a.width ?? 0)
            const ah = Number(a.height ?? 0)
            const bw = Number(b.width ?? 0)
            const bh = Number(b.height ?? 0)
            const ascore = aw * ah || aw || ah
            const bscore = bw * bh || bw || bh
            return bscore - ascore
        })
        for (const candidate of records) {
            const url = candidate.url
            if (typeof url === 'string' && url.length > 0) return url
        }
        return undefined
    }

    private static extractStoryMediaUrl(story: JsonRecord): string | undefined {
        const video = this.pickBestUrl(asArray(story.video_versions))
        if (video) return video
        const image = this.pickBestUrl(asArray(asRecord(story.image_versions2).candidates))
        if (image) return image
        const carousel = asArray(story.carousel_media)
        for (const item of carousel) {
            const nested = this.extractStoryMediaUrl(asRecord(item))
            if (nested) return nested
        }
        return undefined
    }

    public async download(
        storyPk: string | number,
        folder = '.',
        storyItem?: JsonRecord
    ): Promise<string> {
        let story: JsonRecord | undefined = storyItem
        let url = story ? StoriesCoordinator.extractStoryMediaUrl(story) : undefined
        if (!url) {
            try {
                story = await this.info(storyPk)
                url = StoriesCoordinator.extractStoryMediaUrl(story)
            } catch (error) {
                // Fallback: some story IDs are not resolvable via media/info but are downloadable from feed payload URLs.
                if (storyItem) {
                    url = StoriesCoordinator.extractStoryMediaUrl(storyItem)
                }
                if (!url) {
                    const message = error instanceof Error ? error.message : String(error)
                    throw new Error(
                        `Story ${String(storyPk)} unavailable for info download (${message})`,
                        {
                            cause: error
                        }
                    )
                }
            }
        }
        if (!url) throw new Error(`No downloadable media found for story ${String(storyPk)}`)
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        await mkdir(folder, { recursive: true })
        const safeName = safeFilename(media.filename, 'media.bin')
        const path = join(folder, `${mediaIdToPk(storyPk)}-${safeName}`)
        // `safeName` is reduced to a single segment by `safeFilename`.
        await writeFile(path, media.data)
        return path
    }

    public async downloadByUrl(url: string, folder = '.', filename?: string): Promise<string> {
        if (url.includes('/stories/')) {
            return this.download(this.pkFromUrl(url), folder)
        }
        const media = await resolveMedia(url, this.deps.context.fetchImpl, {
            allowLocalPaths: false
        })
        await mkdir(folder, { recursive: true })
        const safeName = safeFilename(filename ?? media.filename ?? 'story.bin', 'story.bin')
        const path = join(folder, safeName)
        // `safeName` is reduced to a single segment by `safeFilename`.
        await writeFile(path, media.data)
        return path
    }

    public async downloadMany(
        userId: string | number,
        folder = '.',
        amount?: number
    ): Promise<string[]> {
        const stories = await this.userStories(userId, amount)
        const paths: string[] = []
        for (const story of stories) {
            const pk = story.pk ?? story.id
            if (pk === undefined || pk === null) continue
            paths.push(await this.download(String(pk), folder, story))
        }
        return paths
    }
}
