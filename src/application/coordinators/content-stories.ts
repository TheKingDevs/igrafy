import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RequestContext } from '@infra/http/private-api.js'
import type { PublicApi } from '@infra/http/public-api.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { INSTAGRAM_PUBLIC_GRAPHQL_URL } from '@shared/instagram-links.js'
import { asArray, asRecord } from '@shared/utils.js'
import { resolveMedia, safeFilename } from '@infra/media/media.js'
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
        // codeql[js/http-to-file-access]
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
        // codeql[js/http-to-file-access]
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
