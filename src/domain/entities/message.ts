import type { IGMessageActions } from '../ports/message-actions.js'
import type { IGSendMessageOptions, IGMessagePublishResult } from '../types/message.js'
import { asRecord, fromMicroseconds, idList } from '../../shared/utils.js'

export interface IGMessageReaction {
    readonly senderId: string
    readonly emoji: string
    readonly timestamp: Date | null
    readonly clientContext?: string
}

export interface IGMessageReactions {
    readonly likes: ReadonlyArray<Record<string, unknown>>
    readonly likesCount: number
    readonly emojis: readonly IGMessageReaction[]
}

/** Domain entity for a Direct message, normalized from Instagram's `item` payload. */
export class IGMessage {
    public readonly id: string
    public readonly threadId: string | null
    public readonly userId: string | null
    public readonly timestamp: Date | null
    public readonly itemType: string | null
    public readonly text: string | null
    public readonly clientContext: string
    public readonly reply: IGMessage | null
    public readonly reactions: IGMessageReactions | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(
        data: Record<string, unknown>,
        private readonly actions?: IGMessageActions
    ) {
        this.raw = data
        this.id = String(data.id ?? data.item_id ?? data.message_id ?? '')
        this.threadId = data.thread_id === undefined ? null : String(data.thread_id)
        this.userId =
            data.user_id === undefined || data.user_id === null ? null : String(data.user_id)
        this.timestamp = fromMicroseconds(data.timestamp)
        this.itemType = (data.item_type as string | undefined) ?? null
        this.text = (data.text as string | undefined) ?? null
        this.clientContext = String(data.client_context ?? '')

        const quoted = asRecord(data.replied_to_message ?? data.reply)
        this.reply = Object.keys(quoted).length ? new IGMessage(quoted) : null

        const reactions = asRecord(data.reactions)
        this.reactions = Object.keys(reactions).length
            ? {
                  likes: Array.isArray(reactions.likes) ? reactions.likes : [],
                  likesCount: Number(reactions.likes_count ?? 0),
                  emojis: (Array.isArray(reactions.emojis) ? reactions.emojis : []).map((entry) => {
                      const emoji = asRecord(entry)
                      return {
                          senderId: String(emoji.sender_id ?? ''),
                          emoji: String(emoji.emoji ?? ''),
                          timestamp: fromMicroseconds(emoji.timestamp),
                          clientContext: emoji.client_context as string | undefined
                      }
                  })
              }
            : null
    }

    public get isReaction(): boolean {
        return this.itemType === 'reaction'
    }

    public get hasMedia(): boolean {
        return Boolean(
            this.raw.media_share ||
            this.raw.media ||
            this.raw.visual_media ||
            this.raw.clip ||
            this.raw.xma_share
        )
    }

    public replyWith(
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        if (!this.actions || !this.threadId) throw new Error('Message is not bound to a client')
        return this.actions.sendReply(this.threadId, this, text, options)
    }

    public react(emoji: string, action: 'created' | 'deleted' = 'created'): Promise<boolean> {
        if (!this.actions || !this.threadId) throw new Error('Message is not bound to a client')
        return this.actions.react(this.threadId, this.id, emoji, action)
    }

    public unsend(): Promise<boolean> {
        if (!this.actions || !this.threadId) throw new Error('Message is not bound to a client')
        return this.actions.unsend(this.threadId, this.id)
    }

    /** Message ids accepted by the API must be strings. */
    public static normalizeId(id: string | number | bigint | IGMessage): string {
        return id instanceof IGMessage ? id.id : idList(id)[0]
    }
}
