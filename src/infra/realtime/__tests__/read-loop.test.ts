import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import { createNoopLogger } from '@application/ports/logger.js'
import type { IGRealtimeOptions } from '@domain/types/client.js'
import { FbnsClient } from '@infra/realtime/fbns-client.js'
import { resolvePingIntervalMs } from '@infra/realtime/reconnect.js'
import { IGRealtimeClient } from '@infra/realtime/realtime-client.js'
import { MemoryMqttTransport } from '@infra/realtime/transport.js'

const CONNACK = Buffer.from([0x20, 0x02, 0x00, 0x00])
const PINGRESP = Buffer.from([0xd0, 0x00])

const createSession = (options?: IGRealtimeOptions): IGRealtimeSession => ({
    sessionId: 'session-1',
    userId: '42',
    userAgent: 'Instagram test',
    phoneId: 'phone-1',
    appVersion: '1.0.0',
    locale: 'pt_BR',
    androidDeviceId: 'android-1',
    uuid: 'uuid-1',
    csrfToken: 'csrf-1',
    realtimeOptions: options,
    logger: createNoopLogger(),
    lastJson: {},
    request: async () => ({}),
    emit: () => undefined,
    getFbnsAuth: () => ({}),
    setFbnsAuth: () => undefined
})

describe('realtime read loop', () => {
    it('starts on connect by default so events can fire', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new IGRealtimeClient(createSession(), transport)
        await client.connect()
        assert.equal(client.readLoopActive, true)
        await client.disconnect()
        assert.equal(client.readLoopActive, false)
        client.dispose()
    })

    it('stays off only with an explicit readLoop false opt-out', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new IGRealtimeClient(createSession({ readLoop: false }), transport)
        await client.connect()
        assert.equal(client.readLoopActive, false)
        await client.disconnect()
        client.dispose()
    })

    it('pings at half the keepalive by default, explicit zero disables', () => {
        assert.equal(resolvePingIntervalMs(undefined, 20), 10_000)
        assert.equal(resolvePingIntervalMs({}, 60), 30_000)
        assert.equal(resolvePingIntervalMs({ pingIntervalMs: 0 }, 20), 0)
        assert.equal(resolvePingIntervalMs({ pingIntervalMs: 5_000 }, 20), 5_000)
    })

    it('starts the FBNS loop after connect without registration', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new FbnsClient(createSession(), transport)
        await client.connect(false)
        assert.equal(client.readLoopActive, true)
        await client.disconnect()
        assert.equal(client.readLoopActive, false)
        client.dispose()
    })

    it('consumes ping responses and stops on disconnect', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        transport.push(PINGRESP)
        const client = new IGRealtimeClient(
            createSession({ readLoop: true, pingIntervalMs: 5 }),
            transport
        )
        await client.connect()
        assert.equal(client.readLoopActive, true)
        await new Promise((resolve) => setTimeout(resolve, 30))
        assert.equal(client.readLoopActive, true)
        await client.disconnect()
        assert.equal(client.readLoopActive, false)
        client.dispose()
    })
})
