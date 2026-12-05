import type { IGSendMessageOptions, IGMessagePublishResult } from '@domain/types/message.js'

/** Application-facing actions a message entity can delegate to. */
export interface IGMessageActions {
    sendReply(
        to: string | number,
        quote: { id: string; clientContext?: string },
        text: string,
        options?: IGSendMessageOptions
    ): Promise<IGMessagePublishResult>
    react(
        threadId: string,
        messageId: string,
        emoji: string,
        action?: 'created' | 'deleted'
    ): Promise<boolean>
    unsend(threadId: string, messageId: string): Promise<boolean>
}
