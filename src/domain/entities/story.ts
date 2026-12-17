import { IGUser } from './user.js'
import { asArray, asRecord } from '@shared/utils.js'

/** Domain entity for a single story item from a user's story reel. */
export class IGStory {
    public readonly pk: string
    public readonly id: string
    public readonly mediaType: number | null
    public readonly takenAt: Date | null
    public readonly takenAtTimestamp: number | null
    public readonly expiringAt: Date | null
    public readonly expiringAtTimestamp: number | null
    public readonly user: IGUser | null
    public readonly isVideo: boolean
    public readonly width: number | null
    public readonly height: number | null
    public readonly imageUrl: string | null
    public readonly videoUrl: string | null
    /** Story caption text, when the story carries one. */
    public readonly caption: string | null
    /** Outbound link attached to the story (link sticker), when present. */
    public readonly linkUrl: string | null
    /** Usernames mentioned by mention stickers, in sticker order. */
    public readonly mentions: readonly string[]
    /** Hashtag names attached by hashtag stickers, without the leading `#`. */
    public readonly hashtags: readonly string[]
    /** Display name of the location sticker, when present. */
    public readonly locationName: string | null
    public readonly viewerCount: number | null
    public readonly likeCount: number | null
    public readonly isPaidPartnership: boolean
    public readonly code?: string | null
    public readonly productType?: string | null
    public readonly videoDuration?: number | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.pk = String(data.pk ?? '')
        this.id = String(data.id ?? data.pk ?? '')
        this.mediaType = asNumber(data.media_type)
        this.takenAtTimestamp = asNumber(data.taken_at)
        this.takenAt = fromSeconds(data.taken_at)
        this.expiringAtTimestamp = asNumber(data.expiring_at)
        this.expiringAt = fromSeconds(data.expiring_at)
        const user = asRecord(data.user)
        this.user = Object.keys(user).length ? IGUser.from(user) : null
        this.isVideo = this.mediaType === 2
        this.width = asNumber(data.original_width ?? data.width)
        this.height = asNumber(data.original_height ?? data.height)
        this.imageUrl = bestImageUrl(data.image_versions2)
        this.videoUrl = bestVideoUrl(data.video_versions)
        const caption = asRecord(data.caption)
        this.caption = asString(caption.text ?? data.caption_text)
        this.linkUrl = asString(asRecord(data.story_link).url ?? asRecord(data.link).url)
        this.mentions = asArray(data.reel_mentions)
            .map((entry) => asString(asRecord(asRecord(entry).user).username))
            .filter((name): name is string => name !== null)
        this.hashtags = asArray(data.story_hashtags)
            .map((entry) => {
                const tag = asString(asRecord(asRecord(entry).hashtag).name)
                return tag === null ? null : tag.replace(/^#+/, '')
            })
            .filter((name): name is string => name !== null)
        this.locationName = asString(asRecord(data.location).name)
        this.viewerCount = asNumber(data.viewer_count)
        this.likeCount = asNumber(data.like_count)
        this.isPaidPartnership = data.is_paid_partnership === true
        this.code = asString(data.code)
        this.productType = asString(data.product_type)
        this.videoDuration = asNumber(data.video_duration)
    }

    /** Build from a raw story item payload. */
    public static from(value: unknown): IGStory {
        return new IGStory(asRecord(value))
    }
}

/** Parse a raw story item payload into an {@link IGStory}. */
export const parseStory = (value: unknown): IGStory => IGStory.from(value)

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

/** Instagram story timestamps arrive as seconds since the Unix epoch. */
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

const bestVideoUrl = (value: unknown): string | null => {
    const versions = asArray(value)
        .map((entry) => asRecord(entry))
        .filter((entry) => asString(entry.url) !== null)
    versions.sort((a, b) => candidateArea(b) - candidateArea(a))
    return asString(versions[0]?.url)
}
