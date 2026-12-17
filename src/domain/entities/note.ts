import { IGUser } from './user.js'
import { asRecord } from '@shared/utils.js'

/** Domain entity for an Instagram Note (text or music tray item). */
export class IGNote {
    public readonly id: string
    public readonly text: string | null
    public readonly user: IGUser | null
    public readonly audience: number | null
    public readonly createdAt: Date | null
    public readonly createdAtTimestamp: number | null
    public readonly expiresAt: Date | null
    public readonly expiresAtTimestamp: number | null
    public readonly isMusicNote: boolean
    public readonly userId?: string | null
    public readonly isEmojiOnly?: boolean | null
    public readonly hasTranslation?: boolean | null
    public readonly noteStyle?: number | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.id = String(data.note_id ?? data.id ?? '')
        this.text = asString(data.text)
        const user = asRecord(data.user)
        this.user = Object.keys(user).length ? IGUser.from(user) : null
        this.audience = asNumber(data.audience)
        this.createdAtTimestamp = asNumber(data.created_at ?? data.timestamp)
        this.createdAt = fromSeconds(data.created_at ?? data.timestamp)
        this.expiresAtTimestamp = asNumber(data.expires_at)
        this.expiresAt = fromSeconds(data.expires_at)
        this.isMusicNote = asNumber(data.note_style) === 1
        this.userId = asString(data.user_id ?? asRecord(data.user).pk)
        this.isEmojiOnly = typeof data.is_emoji_only === 'boolean' ? data.is_emoji_only : null
        this.hasTranslation =
            typeof data.has_translation === 'boolean' ? data.has_translation : null
        this.noteStyle = asNumber(data.note_style)
    }

    /** Build from a raw note payload, or from a tray item holding one. */
    public static from(value: unknown): IGNote {
        const record = asRecord(value)
        const note = asRecord(record.note_dict)
        return new IGNote(Object.keys(note).length > 0 ? note : record)
    }
}

/** Parse a raw note payload (or a tray item holding one) into an {@link IGNote}. */
export const parseNote = (value: unknown): IGNote => IGNote.from(value)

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

/** Instagram note timestamps arrive as seconds since the Unix epoch. */
const fromSeconds = (value: unknown): Date | null => {
    const seconds = asNumber(value)
    if (seconds === null) return null
    const date = new Date(seconds * 1000)
    return Number.isNaN(date.getTime()) ? null : date
}
