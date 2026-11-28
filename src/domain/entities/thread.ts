import { IGMessage } from './message.js'
import { IGUser } from './user.js'
import { asArray, asRecord, fromMicroseconds } from '../../shared/utils.js'

/** Domain entity for a Direct conversation. */
export class IGThread {
    public readonly pk: string
    public readonly id: string
    public readonly title: string
    public readonly isGroup: boolean
    public readonly isMuted: boolean
    public readonly isPending: boolean
    public readonly lastActivityAt: Date | null
    public readonly users: readonly IGUser[]
    public readonly messages: readonly IGMessage[]
    public readonly oldestCursor: string | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.pk = String(data.pk ?? data.thread_v2_id ?? '')
        this.id = String(data.id ?? data.thread_id ?? data.pk ?? '')
        this.title = String(data.thread_title ?? '')
        this.isGroup = Boolean(data.is_group ?? false)
        this.isMuted = Boolean(data.muted ?? false)
        this.isPending = Boolean(data.pending ?? false)
        this.lastActivityAt = fromMicroseconds(data.last_activity_at)
        this.users = asArray(data.users).map((user) => IGUser.from(user))
        this.messages = asArray(data.items ?? data.messages).map(
            (item) => new IGMessage(asRecord(item))
        )
        this.oldestCursor = (data.oldest_cursor as string | undefined) ?? null
    }

    public get lastMessage(): IGMessage | null {
        return this.messages[0] ?? null
    }
}
