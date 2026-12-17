import { IGUser } from './user.js'
import { IGStory } from './story.js'
import { asArray, asRecord } from '@shared/utils.js'

/** Domain entity for a story highlight (a saved reel of story items). */
export class IGHighlight {
    public readonly pk: string
    public readonly id: string
    public readonly title: string | null
    public readonly coverUrl: string | null
    public readonly user: IGUser | null
    public readonly itemCount: number | null
    public readonly items: readonly IGStory[]
    public readonly takenAt: Date | null
    public readonly takenAtTimestamp: number | null
    public readonly createdAt?: Date | null
    public readonly isPinnedHighlight?: boolean | null
    public readonly mediaIds?: readonly number[]
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.pk = String(data.pk ?? data.id ?? '')
        this.id = String(data.id ?? data.pk ?? '')
        this.title = asString(data.title)
        const cover = asRecord(data.cover_media ?? data.cover)
        this.coverUrl = bestImageUrl(cover.image_versions2 ?? cover)
        const user = asRecord(data.user)
        this.user = Object.keys(user).length ? IGUser.from(user) : null
        this.items = asArray(data.items).map((item) => IGStory.from(item))
        this.itemCount = asNumber(data.media_count ?? data.item_count ?? this.items.length)
        this.takenAtTimestamp = asNumber(data.latest_reel_media ?? data.taken_at)
        this.takenAt = fromSeconds(data.latest_reel_media ?? data.taken_at)
        this.createdAt = fromSeconds(data.created_at)
        this.isPinnedHighlight =
            typeof data.is_pinned_highlight === 'boolean' ? data.is_pinned_highlight : null
        this.mediaIds = asArray(data.media_ids)
            .map((id) => asNumber(id))
            .filter((id): id is number => id !== null)
    }

    /** Build from a raw highlight tray payload. */
    public static from(value: unknown): IGHighlight {
        return new IGHighlight(asRecord(value))
    }
}

/** Parse a raw highlight payload into an {@link IGHighlight}. */
export const parseHighlight = (value: unknown): IGHighlight => IGHighlight.from(value)

const asString = (value: unknown): string | null => {
    if (typeof value === 'string' && value.length > 0) return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return null
}

const asNumber = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim().length > 0) {
        const parsed = Number(value)
        if (Number.isFinite(parsed)) return parsed
    }
    return null
}

/** Instagram highlight timestamps arrive as seconds since the Unix epoch. */
const fromSeconds = (value: unknown): Date | null => {
    const seconds = asNumber(value)
    if (seconds === null) return null
    const date = new Date(seconds * 1000)
    return Number.isNaN(date.getTime()) ? null : date
}

const candidateArea = (candidate: Record<string, unknown>): number =>
    (asNumber(candidate.width) ?? 0) * (asNumber(candidate.height) ?? 0)

const bestImageUrl = (value: unknown): string | null => {
    const candidates = asArray(asRecord(value).candidates)
        .map((entry) => asRecord(entry))
        .filter((entry) => asString(entry.url) !== null)
    candidates.sort((a, b) => candidateArea(b) - candidateArea(a))
    return asString(candidates[0]?.url)
}
