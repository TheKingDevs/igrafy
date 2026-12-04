import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asArray, asRecord } from '../../shared/utils.js'
import { resolveMedia } from '../../infra/media/media.js'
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
    readonly session: SessionData
}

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

    private buildSeenReels(
        storyPks: ReadonlyArray<string | number>
    ): Record<string, string[]> {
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

    public async download(storyPk: string | number, folder = '.'): Promise<string> {
        const story = await this.info(storyPk)
        const candidates = [
            ...asArray(asRecord(story.video_versions)).map((item) => asRecord(item).url),
            ...asArray(asRecord(asRecord(story.image_versions2).candidates)).map(
                (item) => asRecord(item).url
            )
        ].filter((value): value is string => typeof value === 'string' && value.length > 0)
        const url = candidates[0]
        if (!url) throw new Error(`No downloadable media found for story ${String(storyPk)}`)
        const media = await resolveMedia(url, fetch, { allowLocalPaths: false })
        await mkdir(folder, { recursive: true })
        const safeName = basename(media.filename) || 'media.bin'
        const path = join(folder, `${mediaIdToPk(storyPk)}-${safeName}`)
        await writeFile(path, media.data)
        return path
    }
}
