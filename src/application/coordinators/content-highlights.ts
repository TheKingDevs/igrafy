import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import { IG_SUPPORTED_CAPABILITIES } from '@infra/config/constants.js'
import {
    boolFromStatus,
    extractHighlightPkFromUrl,
    get,
    post,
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

    /**
     * A user's highlights tray from `highlights/{id}/highlights_tray/` with
     * the device capability parameters the mobile client sends.
     */
    public async userHighlightsV1(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `highlights/${String(userId)}/highlights_tray/`, {
            supported_capabilities_new: JSON.stringify(IG_SUPPORTED_CAPABILITIES),
            phone_id: this.deps.session.uuids.phoneId,
            battery_level: 100,
            panavision_mode: '',
            is_charging: 0,
            is_dark_mode: 0,
            will_sound_on: 0
        })
        const tray = asArray(response.tray).map((item) => asRecord(item))
        return amount > 0 ? tray.slice(0, amount) : tray
    }

    /**
     * Highlight reel from the `feed/reels_media/` POST route
     * (`user_ids: ["highlight:{pk}"]`); throws when the reel is absent.
     */
    public async infoV1(highlightPk: string | number): Promise<JsonRecord> {
        const highlightId = `highlight:${String(highlightPk)}`
        const response = await post(this.deps.api, 'feed/reels_media/', {
            exclude_media_ids: '[]',
            supported_capabilities_new: JSON.stringify(IG_SUPPORTED_CAPABILITIES),
            source: 'profile',
            _uid: String(this.deps.session.userId ?? ''),
            _uuid: this.deps.session.uuids.uuid,
            user_ids: [highlightId]
        })
        const reels = asRecord(response.reels ?? response.reels_media)
        const reel = asRecord(reels[highlightId])
        if (Object.keys(reel).length === 0) {
            throw new Error(`Highlight not found: ${String(highlightPk)}`)
        }
        return reel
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
