import type { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'

export interface ReactionEffectOptions {
    readonly clientContext?: string
    readonly reactionType?: string
    readonly reactionStatus?: string
    readonly targetItemType?: string
}

/** Sends the emoji reaction command, the closest Direct effect supported by Instagram. */
export class ReactionEffectUseCase {
    public constructor(private readonly realtime: RealtimeCoordinator) {}

    public run(
        threadId: string | number,
        itemId: string,
        emoji = '❤',
        options: ReactionEffectOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.realtime.sendReaction(threadId, itemId, emoji, options)
    }
}
