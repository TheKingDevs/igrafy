import type { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'
import { sleep } from '@utils/time.js'

export interface TypingEffectOptions {
    /** Use zero to keep the indicator active until `typingEffectStop` is called. */
    readonly durationMs?: number
    readonly clientContext?: string
}

export interface TypingEffectResult {
    readonly started: Record<string, unknown>
    readonly stopped?: Record<string, unknown>
}

/** Emits `indicate_activity` start and stop commands for a natural typing effect. */
export class TypingEffectUseCase {
    public constructor(private readonly realtime: RealtimeCoordinator) {}

    public async run(
        threadId: string | number,
        options: TypingEffectOptions = {}
    ): Promise<TypingEffectResult> {
        const started = await this.realtime.typing(threadId, true, options.clientContext)
        if (options.durationMs === 0) return { started }
        await sleep(options.durationMs ?? 3000)
        const stopped = await this.realtime.typing(threadId, false, options.clientContext)
        return { started, stopped }
    }

    public stop(
        threadId: string | number,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        return this.realtime.typing(threadId, false, clientContext)
    }
}
