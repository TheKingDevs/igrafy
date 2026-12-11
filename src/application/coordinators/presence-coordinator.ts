import type { ThreadCoordinator } from './thread-coordinator.js'
import type { RealtimeCoordinator } from './realtime-coordinator.js'

/**
 * Application service for Direct presence and typing indicators.
 *
 * Kept as a dedicated coordinator on purpose: presence is the single surface
 * that aggregates two sources (thread presence from `ThreadCoordinator` and
 * typing/seen from `RealtimeCoordinator`). Folding it into either side would
 * scatter `client.presence.*` across two homes and force callers to know
 * which source owns each method.
 */
export class PresenceCoordinator {
    public constructor(
        private readonly threads: ThreadCoordinator,
        private readonly realtime: RealtimeCoordinator
    ) {}

    public fetch(userIds: ReadonlyArray<string | number>): Promise<Record<string, unknown>> {
        return this.threads.presence(userIds)
    }

    public activeNow(): Promise<Record<string, unknown>> {
        return this.threads.activePresence()
    }

    public typing(threadId: string | number, isActive = true): Promise<Record<string, unknown>> {
        return this.realtime.typing(threadId, isActive)
    }

    public seen(threadId: string | number, itemId: string): Promise<Record<string, unknown>> {
        return this.realtime.markSeen(threadId, itemId)
    }
}
