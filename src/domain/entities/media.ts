import { IGUser } from './user.js'
import { asArray, asRecord } from '@shared/utils.js'

/**
 * Domain entity for a media item (feed post, Reel, IGTV or album child).
 * It shares the media payload shape with {@link IGPost} but is the home for
 * generic media parsing: album children, collection items and explore media
 * are media first and posts only in context. The original payload is kept in
 * `raw` so callers can still reach fields this entity does not model.
 */
export class IGMedia {
    public readonly pk: string
    public readonly id: string
    public readonly code: string | null
    public readonly mediaType: number | null
    public readonly productType: string | null
    public readonly caption: string | null
    public readonly user: IGUser | null
    public readonly likeCount: number | null
    public readonly commentCount: number | null
    public readonly playCount: number | null
    public readonly takenAt: Date | null
    public readonly takenAtTimestamp: number | null
    public readonly isVideo: boolean
    public readonly width: number | null
    public readonly height: number | null
    public readonly imageUrl: string | null
    public readonly videoUrl: string | null
    public readonly carouselMedia: readonly IGMedia[]
    public readonly viewCount?: number | null
    public readonly hasLiked?: boolean | null
    public readonly commentsDisabled?: boolean | null
    public readonly isPaidPartnership?: boolean | null
    public readonly videoDuration?: number | null
    public readonly title?: string | null
    public readonly accessibilityCaption?: string | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.pk = String(data.pk ?? '')
        this.id = String(data.id ?? data.pk ?? '')
        this.code = asString(data.code)
        this.mediaType = asNumber(data.media_type)
        this.productType = asString(data.product_type)
        const caption = asRecord(data.caption)
        this.caption = asString(caption.text ?? data.caption_text)
        const user = asRecord(data.user)
        this.user = Object.keys(user).length ? IGUser.from(user) : null
        this.likeCount = asNumber(data.like_count)
        this.commentCount = asNumber(data.comment_count)
        this.playCount = asNumber(data.play_count ?? data.view_count)
        this.takenAtTimestamp = asNumber(data.taken_at)
        this.takenAt = fromSeconds(data.taken_at)
        this.videoUrl = bestVideoUrl(data.video_versions)
        this.isVideo = this.mediaType === 2 || this.videoUrl !== null
        this.width = asNumber(data.original_width ?? data.width)
        this.height = asNumber(data.original_height ?? data.height)
        this.imageUrl = bestImageUrl(data.image_versions2)
        this.carouselMedia = asArray(data.carousel_media).map((child) => IGMedia.from(child))
        this.viewCount = asNumber(data.view_count ?? data.video_view_count)
        this.hasLiked = typeof data.has_liked === 'boolean' ? data.has_liked : null
        this.commentsDisabled =
            typeof data.comments_disabled === 'boolean' ? data.comments_disabled : null
        this.isPaidPartnership =
            typeof data.is_paid_partnership === 'boolean' ? data.is_paid_partnership : null
        this.videoDuration = asNumber(data.video_duration)
        this.title = asString(data.title)
        this.accessibilityCaption = asString(data.accessibility_caption)
    }

    /** Build from a raw media payload, or from an envelope holding it. */
    public static from(value: unknown): IGMedia {
        const record = asRecord(value)
        const nested = asRecord(record.media)
        return new IGMedia(Object.keys(nested).length > 0 ? nested : record)
    }
}

/** Parse a raw media payload (or an envelope holding one) into an {@link IGMedia}. */
export const parseMedia = (value: unknown): IGMedia => IGMedia.from(value)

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

/** Instagram media timestamps arrive as seconds since the Unix epoch. */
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
