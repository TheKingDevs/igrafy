import type { PresenceCoordinator } from '@application/coordinators/presence-coordinator.js'
import type { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'

export interface MarkOnlineOptions {
    readonly keepAliveTimeout?: number
    readonly refreshActiveNow?: boolean
}

export interface MarkOnlineResult {
    readonly foreground: Record<string, unknown>
    readonly activeNow?: Record<string, unknown>
}

/** Marks the device as available in the foreground using MQTToT presence state. */
export class MarkOnlineUseCase {
    public constructor(
        private readonly realtime: RealtimeCoordinator,
        private readonly presence: PresenceCoordinator
    ) {}

    public async run(options: MarkOnlineOptions = {}): Promise<MarkOnlineResult> {
        const foreground = await this.realtime.markOnline(options.keepAliveTimeout)
        const activeNow = options.refreshActiveNow ? await this.presence.activeNow() : undefined
        return activeNow ? { foreground, activeNow } : { foreground }
    }
}
