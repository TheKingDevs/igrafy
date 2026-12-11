import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { PresenceCoordinator } from '@application/coordinators/presence-coordinator.js'
import { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'
import { ThreadCoordinator } from '@application/coordinators/thread-coordinator.js'
import { MemoryMqttTransport } from '@infra/realtime/index.js'
import { makeApi, makeRealtimeSession, makeSession } from '../../../__tests__/factories.js'

const makeCoordinators = () => {
    const { api, calls } = makeApi(async ({ endpoint }) => {
        if (endpoint === 'direct_v2/get_presence_active_now/') {
            return { user_presence: { '42': { is_active: true } } }
        }
        return { status: 'ok' }
    })
    const threads = new ThreadCoordinator({
        api,
        session: makeSession(),
        logger: createNoopLogger()
    })
    const transports = new Map<string, MemoryMqttTransport>()
    const { session } = makeRealtimeSession()
    const realtime = new RealtimeCoordinator({
        session,
        logger: createNoopLogger(),
        createTransport: (kind) => {
            const transport = new MemoryMqttTransport()
            transports.set(kind, transport)
            return transport
        }
    })
    const coordinator = new PresenceCoordinator(threads, realtime)
    return { coordinator, calls, transports }
}

describe('PresenceCoordinator', () => {
    it('fetch delegates to the thread presence endpoint', async () => {
        const { coordinator, calls } = makeCoordinators()

        await coordinator.fetch([42, 43])

        assert.equal(calls[0]?.endpoint, 'direct_v2/fetch_and_subscribe_presence/')
        assert.equal(
            (calls[0]?.options.data as Record<string, unknown>).request_data,
            '["42","43"]'
        )
    })

    it('activeNow returns the active-now presence map', async () => {
        const { coordinator, calls } = makeCoordinators()

        const presence = await coordinator.activeNow()

        assert.deepEqual(presence, { '42': { is_active: true } })
        assert.equal(calls[0]?.endpoint, 'direct_v2/get_presence_active_now/')
    })

    it('typing publishes an activity indicator through realtime', async () => {
        const { coordinator, transports } = makeCoordinators()

        const result = await coordinator.typing(123)

        assert.equal(result.thread_id, '123')
        assert.equal(result.action, 'indicate_activity')
        assert.equal(typeof result.client_context, 'string')
        assert.equal(transports.get('realtime')?.sent.length, 1)
    })

    it('typing with isActive false still publishes the indicator', async () => {
        const { coordinator, transports } = makeCoordinators()

        const result = await coordinator.typing(123, false)

        assert.equal(result.thread_id, '123')
        assert.equal(result.action, 'indicate_activity')
        assert.equal(transports.get('realtime')?.sent.length, 1)
    })

    it('seen marks an item seen through realtime', async () => {
        const { coordinator, transports } = makeCoordinators()

        const result = await coordinator.seen(123, 'm-1')

        assert.deepEqual(result, { thread_id: '123', action: 'mark_seen' })
        assert.equal(transports.get('realtime')?.sent.length, 1)
    })
})
