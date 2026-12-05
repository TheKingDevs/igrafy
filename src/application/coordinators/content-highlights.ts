import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import {
    boolFromStatus,
    extractHighlightPkFromUrl,
    get,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface HighlightsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export class HighlightsCoordinator {
    public constructor(private readonly deps: HighlightsCoordinatorDependencies) {}

    public pkFromUrl(url: string): string {
        return extractHighlightPkFromUrl(url)
    }

    public async userHighlights(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `highlights/${String(userId)}/highlights_tray/`)
        const tray = asArray(response.tray).map((item) => asRecord(item))
        return amount === undefined ? tray : tray.slice(0, Math.max(0, amount))
    }

    public async info(highlightPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, 'feed/reels_media/', undefined, {
            params: { reel_ids: `highlight:${String(highlightPk)}` }
        })
        const reels = asRecord(response.reels ?? response.reels_media)
        return asRecord(reels[`highlight:${String(highlightPk)}`])
    }

    public create(
        title: string,
        storyIds: ReadonlyArray<string | number>,
        coverStoryId?: string | number
    ): Promise<JsonRecord> {
        const mediaIds = storyIds.map(String)
        const coverId = String(coverStoryId ?? storyIds[0] ?? '')
        return postWithDefaults(this.deps, 'highlights/create_reel/', {
            creation_id: String(Date.now()),
            source: 'story_viewer_default',
            title,
            media_ids: JSON.stringify(mediaIds),
            cover: JSON.stringify({
                media_id: coverId,
                crop_rect: JSON.stringify([0.0, 0.0, 1.0, 1.0])
            })
        })
    }

    public edit(highlightPk: string | number, data: Record<string, unknown>): Promise<JsonRecord> {
        return postWithDefaults(
            this.deps,
            `highlights/highlight:${String(highlightPk)}/edit_reel/`,
            {
                ...data
            }
        )
    }

    public async delete(highlightPk: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(
                this.deps,
                `highlights/highlight:${String(highlightPk)}/delete_reel/`,
                {}
            )
        )
    }
}
