import { asRecord } from '@shared/utils.js'

/** Domain entity for a full user profile, as returned by `users/:id/info/`. */
export class IGUserProfile {
    public readonly id: string
    public readonly username: string | null
    public readonly fullName: string
    public readonly biography: string | null
    public readonly profilePicUrl: string | null
    public readonly followerCount: number | null
    public readonly followingCount: number | null
    public readonly mediaCount: number | null
    public readonly isPrivate: boolean
    public readonly isVerified: boolean
    public readonly isBusinessAccount: boolean
    public readonly categoryName: string | null
    public readonly externalUrl: string | null
    public readonly email?: string | null
    public readonly phoneNumber?: string | null
    public readonly birthday?: string | null
    public readonly gender?: number | null
    public readonly publicEmail?: string | null
    public readonly accountType?: number | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.id = String(data.pk ?? data.id ?? '')
        this.username = asString(data.username)
        this.fullName = String(data.full_name ?? '')
        this.biography = asString(data.biography)
        this.profilePicUrl = asString(data.profile_pic_url)
        this.followerCount = asNumber(data.follower_count)
        this.followingCount = asNumber(data.following_count)
        this.mediaCount = asNumber(data.media_count)
        this.isPrivate = Boolean(data.is_private ?? false)
        this.isVerified = Boolean(data.is_verified ?? false)
        this.isBusinessAccount = Boolean(data.is_business ?? false)
        this.categoryName = asString(data.category)
        this.externalUrl = asString(data.external_url)
        this.email = asString(data.email)
        this.phoneNumber = asString(data.phone_number)
        this.birthday = asString(data.birthday)
        this.gender = asNumber(data.gender)
        this.publicEmail = asString(data.public_email)
        this.accountType = asNumber(data.account_type)
    }

    /** Build from a raw profile payload, or from an envelope holding it in `user`. */
    public static from(value: unknown): IGUserProfile {
        const record = asRecord(value)
        return new IGUserProfile(asRecord(record.user ?? record))
    }
}

/**
 * Parse a raw profile payload into an {@link IGUserProfile}. Accepts either
 * the profile itself or an envelope such as `{ status, user }`.
 */
export const parseUserProfile = (value: unknown): IGUserProfile => IGUserProfile.from(value)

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
