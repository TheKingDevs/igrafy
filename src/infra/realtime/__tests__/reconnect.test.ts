import assert from 'node:assert/strict'
import type { EventEmitter } from 'node:events'
import { describe, it } from 'node:test'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import { createNoopLogger } from '@application/ports/logger.js'
import { RealtimeCoordinator } from '@application/coordinators/realtime-coordinator.js'
import type { IGRealtimeOptions } from '@domain/types/client.js'
import type { IGConnectionEvent } from '@domain/types/events.js'
import { FbnsClient } from '@infra/realtime/fbns-client.js'
import { ReconnectPolicy, resolveReconnectOptions } from '@infra/realtime/reconnect.js'
import { IGRealtimeClient } from '@infra/realtime/realtime-client.js'
import { MemoryMqttTransport } from '@infra/realtime/transport.js'

const CONNACK = Buffer.from([0x20, 0x02, 0x00, 0x00])

const createSession = (reconnect?: IGRealtimeOptions): IGRealtimeSession => ({
    sessionId: 'session-1',
    userId: '42',
    userAgent: 'Instagram test',
    phoneId: 'phone-1',
    appVersion: '1.0.0',
    locale: 'pt_BR',
    androidDeviceId: 'android-1',
    uuid: 'uuid-1',
    csrfToken: 'csrf-1',
    realtimeOptions: reconnect,
    logger: createNoopLogger(),
    lastJson: {},
    request: async () => ({}),
    emit: () => undefined,
    getFbnsAuth: () => ({}),
    setFbnsAuth: () => undefined
})

const fastReconnect: IGRealtimeOptions = {
    autoReconnect: true,
    reconnectDelayMs: 10,
    reconnectJitter: 0,
    maxReconnectAttempts: 2
}

const waitForEvent = <T>(emitter: EventEmitter, event: string): Promise<T> =>
    new Promise((resolve) => emitter.once(event, resolve))

describe('realtime reconnection', () => {
    it('computes capped exponential delays without jitter', () => {
        const policy = new ReconnectPolicy(
            resolveReconnectOptions({
                reconnectDelayMs: 100,
                reconnectBackoff: 2,
                reconnectJitter: 0,
                reconnectMaxDelayMs: 250
            })
        )
        assert.equal(policy.delayForNext(), 100)
        policy.advance()
        assert.equal(policy.delayForNext(), 200)
        policy.advance()
        assert.equal(policy.delayForNext(), 250)
        policy.reset()
        assert.equal(policy.attemptCount, 0)
    })

    it('keeps attempts across a short-lived connection, a stable one clears', () => {
        const policy = new ReconnectPolicy(
            resolveReconnectOptions({ reconnectDelayMs: 100, reconnectJitter: 0 })
        )
        policy.advance()
        policy.noteConnected(0)
        policy.noteFailure(30_000)
        assert.equal(policy.attemptCount, 1)
        policy.noteConnected(31_000)
        policy.noteFailure(31_000 + 60_000)
        assert.equal(policy.attemptCount, 0)
    })

    it('stops reconnecting a flapping socket at maxAttempts', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new IGRealtimeClient(createSession(fastReconnect), transport)
        await client.connect()

        // Each reconnect succeeds at CONNACK, then the socket drops inside
        // the stability window. Neither drop may reset the counter.
        for (let flap = 0; flap < 2; flap += 1) {
            const reconnected = waitForEvent<IGConnectionEvent>(client, 'reconnected')
            transport.fail(new Error('socket closed at keepalive'))
            transport.push(CONNACK)
            const event = await reconnected
            assert.equal(event.attempt, flap + 1)
            assert.equal(client.connected, true)
        }

        const terminal = new Promise<IGConnectionEvent>((resolve) => {
            client.on('disconnected', (event: IGConnectionEvent) => {
                if (event.reason === 'reconnect_failed') resolve(event)
            })
        })
        transport.fail(new Error('socket closed at keepalive again'))
        const event = await terminal
        assert.equal(event.attempt, 2)
        await new Promise((resolve) => setTimeout(resolve, 0))
        assert.equal(client.isReconnecting, false)
        assert.equal(client.connected, false)
        client.dispose()
    })

    it('reconnects MQTToT and restores subscriptions through the callback', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        let restored = 0
        const client = new IGRealtimeClient(createSession(fastReconnect), transport, {
            onReconnected: () => {
                restored += 1
            }
        })
        const events: IGConnectionEvent[] = []
        client.on('reconnecting', (event) => events.push(event))

        await client.connect()
        assert.equal(client.connected, true)

        const reconnected = waitForEvent<IGConnectionEvent>(client, 'reconnected')
        transport.fail(new Error('socket dropped'))
        transport.push(CONNACK)
        const event = await reconnected

        assert.equal(event.status, 'reconnected')
        assert.equal(event.attempt, 1)
        assert.equal(restored, 1)
        assert.equal(events.length, 1)
        assert.equal(events[0].status, 'reconnecting')
        assert.equal(client.connected, true)
        client.dispose()
    })

    it('reconnects FBNS without repeating registration when disabled', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new FbnsClient(createSession(fastReconnect), transport)
        await client.connect(false)

        const reconnected = waitForEvent<IGConnectionEvent>(client, 'reconnected')
        transport.fail(new Error('push socket dropped'))
        transport.push(CONNACK)
        const event = await reconnected

        assert.equal(event.status, 'reconnected')
        assert.equal(event.reason, 'reconnect_succeeded')
        assert.equal(client.connected, true)
        client.dispose()
    })

    it('does not reconnect after an intentional disconnect', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new IGRealtimeClient(createSession(fastReconnect), transport)
        await client.connect()
        await client.disconnect()

        transport.fail(new Error('late socket error'))
        assert.equal(client.isReconnecting, false)
        assert.equal(transport.sent.length, 2)
        client.dispose()
    })

    it('disconnect during reconnect backoff cancels it without waiting', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const lastJson: Record<string, unknown> = {}
        const coordinator = new RealtimeCoordinator({
            session: {
                ...createSession({
                    autoReconnect: true,
                    reconnectDelayMs: 60_000,
                    reconnectJitter: 0,
                    maxReconnectAttempts: 5
                }),
                lastJson,
                request: async () => {
                    lastJson.seq_id = 1
                    lastJson.snapshot_at_ms = 2
                    return {}
                }
            },
            logger: createNoopLogger(),
            createTransport: () => transport
        })
        await coordinator.connect()
        assert.equal(coordinator.connected, true)

        const reconnecting = waitForEvent<IGConnectionEvent>(
            coordinator.realtime as EventEmitter,
            'reconnecting'
        )
        transport.fail(new Error('socket dropped'))
        await reconnecting
        assert.equal(coordinator.reconnecting, true)
        assert.equal(coordinator.connected, false)

        // Shutdown must not wait out the 60s backoff, and the cancelled
        // reconnect must not resurrect the connection afterwards.
        const started = Date.now()
        await coordinator.disconnect()
        assert.ok(Date.now() - started < 5_000)
        assert.equal(coordinator.reconnecting, false)
        assert.equal(coordinator.connected, false)
        coordinator.realtime?.dispose()
    })

    it('emits a terminal event when automatic reconnect is disabled', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new IGRealtimeClient(
            createSession({ ...fastReconnect, autoReconnect: false }),
            transport
        )
        await client.connect()

        const disconnected = waitForEvent<IGConnectionEvent>(client, 'disconnected')
        transport.fail(new Error('socket closed'))
        const event = await disconnected

        assert.equal(event.status, 'close')
        assert.equal(event.reason, 'connection_lost')
        assert.equal(client.isReconnecting, false)
        client.dispose()
    })

    it('restores GraphQL, Skywalker and Direct sync subscriptions', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const lastJson: Record<string, unknown> = {}
        const session: IGRealtimeSession = {
            ...createSession(fastReconnect),
            lastJson,
            request: async () => {
                lastJson.seq_id = 1
                lastJson.snapshot_at_ms = 2
                return {}
            }
        }
        const coordinator = new RealtimeCoordinator({
            session,
            logger: createNoopLogger(),
            createTransport: () => transport
        })

        await coordinator.connect()
        await coordinator.subscribe('graphql-subscription')
        await coordinator.skywalkerSubscribe('skywalker-subscription')
        await coordinator.irisSubscribe(3, 4)
        const before = transport.sent.length

        const reconnected = waitForEvent<IGConnectionEvent>(
            coordinator.realtime as EventEmitter,
            'reconnected'
        )
        transport.fail(new Error('socket closed'))
        transport.push(CONNACK)
        await reconnected

        assert.ok(transport.sent.length > before + 1)
        coordinator.realtime?.dispose()
    })
})
