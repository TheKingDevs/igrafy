import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'
import type { MqttTransport } from '@infra/realtime/index.js'
import { MemoryMqttTransport } from '@infra/realtime/index.js'
import { makeRealtimeSession } from '../../../__tests__/factories.js'

const makeCoordinator = () => {
    const { session, events } = makeRealtimeSession()
    const transports = new Map<string, MemoryMqttTransport>()
    const coordinator = new RealtimeCoordinator({
        session,
        logger: createNoopLogger(),
        createTransport: (kind) => {
            const transport = new MemoryMqttTransport()
            transports.set(kind, transport)
            return transport
        }
    })
    return { coordinator, transports, events }
}

describe('RealtimeCoordinator', () => {
    it('starts disconnected with no clients', () => {
        const { coordinator } = makeCoordinator()

        assert.equal(coordinator.realtime, null)
        assert.equal(coordinator.fbns, null)
        assert.equal(coordinator.connected, false)
        assert.equal(coordinator.reconnecting, false)
    })

    it('disconnect is a no-op before any client exists', async () => {
        const { coordinator } = makeCoordinator()

        await coordinator.disconnect()

        assert.equal(coordinator.realtime, null)
    })

    it('readOnce and ping reject while not connected', async () => {
        const { coordinator } = makeCoordinator()

        await assert.rejects(() => coordinator.readOnce(), /Realtime client is not connected/)
        // ping() throws synchronously (not async), so await it inside an async fn.
        await assert.rejects(async () => coordinator.ping(), /Realtime client is not connected/)
    })

    it('client and push memoize one instance per kind', () => {
        const { coordinator, transports } = makeCoordinator()

        assert.equal(coordinator.client(), coordinator.client())
        assert.equal(coordinator.push(), coordinator.push())
        assert.notEqual(coordinator.client(), coordinator.push())
        assert.equal(transports.size, 2)
        assert.ok(transports.has('realtime'))
        assert.ok(transports.has('fbns'))
    })

    it('on registers the listener on both clients and returns this', () => {
        const { coordinator } = makeCoordinator()
        const seen: unknown[] = []

        const returned = coordinator.on('connection', (payload) => {
            seen.push(payload)
        })

        assert.equal(returned, coordinator)
        coordinator.realtime?.emit('connection', { reason: 'realtime_connected' })
        coordinator.fbns?.emit('connection', { reason: 'fbns_connected' })
        assert.deepEqual(seen, [{ reason: 'realtime_connected' }, { reason: 'fbns_connected' }])
    })

    it('subscribe and skywalkerSubscribe publish through the realtime transport', async () => {
        const { coordinator, transports } = makeCoordinator()

        await coordinator.subscribe('graphql-topic')
        await coordinator.subscribe(['a', 'b'])
        await coordinator.skywalkerSubscribe('skywalker-topic')

        assert.equal(transports.get('realtime')?.sent.length, 3)
        assert.equal(transports.get('fbns')?.sent.length ?? 0, 0)
    })

    it('irisSubscribe publishes the iris subscription', async () => {
        const { coordinator, transports } = makeCoordinator()

        await coordinator.irisSubscribe(40065, 1700000000000, '1.0.0')

        assert.equal(transports.get('realtime')?.sent.length, 1)
    })

    it('sendText publishes a send_item command and returns its state', async () => {
        const { coordinator, transports } = makeCoordinator()

        const result = await coordinator.sendText(123, 'hello')

        assert.equal(result.thread_id, '123')
        assert.equal(result.action, 'send_item')
        assert.equal(typeof result.client_context, 'string')
        assert.equal(transports.get('realtime')?.sent.length, 1)
    })

    it('sendReaction, markSeen and typing publish direct commands', async () => {
        const { coordinator, transports } = makeCoordinator()

        const reaction = await coordinator.sendReaction(123, 'm-1', '❤')
        assert.equal(reaction.thread_id, '123')
        assert.equal(reaction.action, 'send_item')

        const seen = await coordinator.markSeen(123, 'm-1')
        assert.deepEqual(seen, { thread_id: '123', action: 'mark_seen' })

        const typing = await coordinator.typing(123, false)
        assert.equal(typing.action, 'indicate_activity')
        assert.equal(typeof typing.client_context, 'string')

        assert.equal(transports.get('realtime')?.sent.length, 3)
    })

    it('markOnline and markOffline publish foreground state', async () => {
        const { coordinator, transports } = makeCoordinator()

        const online = await coordinator.markOnline(30)
        assert.equal(online.inForegroundApp, true)
        assert.equal(online.inForegroundDevice, true)
        assert.equal(online.keepAliveTimeout, 30)

        const offline = await coordinator.markOffline()
        assert.equal(offline.inForegroundApp, false)
        assert.equal(offline.inForegroundDevice, false)

        assert.equal(transports.get('realtime')?.sent.length, 2)
    })

    it('connect rejects when the transport cannot connect', async () => {
        const { session } = makeRealtimeSession()
        const failingTransport: MqttTransport = {
            connected: false,
            connect: async () => {
                throw new Error('transport down')
            },
            send: async () => undefined,
            recvPacket: async () => Buffer.alloc(0),
            disconnect: async () => undefined
        }
        const coordinator = new RealtimeCoordinator({
            session,
            logger: createNoopLogger(),
            createTransport: () => failingTransport
        })

        await assert.rejects(() => coordinator.connect(), /transport down/)
    })

    it('disconnect resolves after clients were created but never connected', async () => {
        const { coordinator } = makeCoordinator()

        coordinator.client()
        coordinator.push()

        await coordinator.disconnect()
        assert.equal(coordinator.connected, false)
    })
})
