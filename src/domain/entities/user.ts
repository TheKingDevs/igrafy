import { asRecord } from '@shared/utils.js'

/** Normalized short user profile used by Direct threads. */
export class IGUser {
    public readonly id: string
    public readonly username: string | null
    public readonly fullName: string
    public readonly profilePictureUrl: string | null
    public readonly isPrivate: boolean
    public readonly isVerified: boolean
    public readonly profilePicUrlHd?: string | null
    public readonly latestReelMedia?: number | null
    public readonly profilePicId?: string | null
    public readonly hasAnonymousProfilePicture?: boolean | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.id = String(data.pk ?? data.user_id ?? '')
        this.username = (data.username as string | undefined) ?? null
        this.fullName = String(data.full_name ?? '')
        this.profilePictureUrl = (data.profile_pic_url as string | undefined) ?? null
        this.isPrivate = Boolean(data.is_private ?? false)
        this.isVerified = Boolean(data.is_verified ?? false)
        this.profilePicUrlHd = (data.profile_pic_url_hd as string | undefined) ?? null
        this.latestReelMedia =
            typeof data.latest_reel_media === 'number' ? data.latest_reel_media : null
        this.profilePicId =
            data.profile_pic_id === undefined || data.profile_pic_id === null
                ? null
                : String(data.profile_pic_id)
        this.hasAnonymousProfilePicture =
            typeof data.has_anonymous_profile_picture === 'boolean'
                ? data.has_anonymous_profile_picture
                : null
    }

    public static from(value: unknown): IGUser {
        return new IGUser(asRecord(value))
    }
}
