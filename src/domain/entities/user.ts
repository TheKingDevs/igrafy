import { asRecord } from '../../shared/utils.js'

/** Normalized short user profile used by Direct threads. */
export class IGUser {
    public readonly id: string
    public readonly username: string | null
    public readonly fullName: string
    public readonly profilePictureUrl: string | null
    public readonly isPrivate: boolean
    public readonly isVerified: boolean
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.id = String(data.pk ?? data.user_id ?? '')
        this.username = (data.username as string | undefined) ?? null
        this.fullName = String(data.full_name ?? '')
        this.profilePictureUrl = (data.profile_pic_url as string | undefined) ?? null
        this.isPrivate = Boolean(data.is_private ?? false)
        this.isVerified = Boolean(data.is_verified ?? false)
    }

    public static from(value: unknown): IGUser {
        return new IGUser(asRecord(value))
    }
}
