import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PresenceCoordinator } from '@application/coordinators/presence-coordinator.js'
import type { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'
import { MarkOnlineUseCase } from '@application/use-cases/mark-online-use-case.js'
import { ReactionEffectUseCase } from '@application/use-cases/reaction-effect-use-case.js'
import { TypingEffectUseCase } from '@application/use-cases/typing-effect-use-case.js'

const realtimeStub = (calls: Array<[string, unknown[]]>) =>
    ({
        markOnline: async (keepAlive: number) => {
            calls.push(['markOnline', [keepAlive]])
            return { inForegroundApp: true, keepAliveTimeout: keepAlive }
        },
        typing: async (threadId: unknown, active: unknown, context?: unknown) => {
            calls.push(['typing', [threadId, active, context]])
            return { thread_id: String(threadId), activity_status: active ? '1' : '0' }
        },
        sendReaction: async (threadId: unknown, itemId: unknown, emoji: unknown) => {
            calls.push(['sendReaction', [threadId, itemId, emoji]])
            return { thread_id: String(threadId), item_id: String(itemId), emoji }
        }
    }) as unknown as RealtimeCoordinator

describe('presence and effect use cases', () => {
    it('marks the device online through foreground state', async () => {
        const calls: Array<[string, unknown[]]> = []
        const presence = {
            activeNow: async () => ({ active: true })
        } as unknown as PresenceCoordinator

        const result = await new MarkOnlineUseCase(realtimeStub(calls), presence).run({
            keepAliveTimeout: 45,
            refreshActiveNow: true
        })

        assert.deepEqual(calls, [['markOnline', [45]]])
        assert.deepEqual(result.activeNow, { active: true })
    })

    it('emits typing start and stop when duration is not zero', async () => {
        const calls: Array<[string, unknown[]]> = []
        await new TypingEffectUseCase(realtimeStub(calls)).run(123, {
            durationMs: 1,
            clientContext: 'ctx'
        })
        assert.deepEqual(
            calls.map(([name]) => name),
            ['typing', 'typing']
        )
        assert.deepEqual(calls[0][1], [123, true, 'ctx'])
        assert.deepEqual(calls[1][1], [123, false, 'ctx'])
    })

    it('keeps typing active when duration is zero', async () => {
        const calls: Array<[string, unknown[]]> = []
        const useCase = new TypingEffectUseCase(realtimeStub(calls))
        await useCase.run(123, { durationMs: 0 })
        await useCase.stop(123)
        assert.equal(calls.length, 2)
        assert.equal(calls[0][1][1], true)
        assert.equal(calls[1][1][1], false)
    })

    it('sends a reaction as the closest Direct effect', async () => {
        const calls: Array<[string, unknown[]]> = []
        await new ReactionEffectUseCase(realtimeStub(calls)).run(123, 'item-1', '🔥')
        assert.deepEqual(calls, [['sendReaction', [123, 'item-1', '🔥']]])
    })
})
