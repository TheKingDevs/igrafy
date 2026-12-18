import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import { createNoopLogger } from '@application/ports/logger.js'
import type { IGRealtimeOptions } from '@domain/types/client.js'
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
    it('does not start on connect without opt-in', async () => {
        const transport = new MemoryMqttTransport()
        transport.push(CONNACK)
        const client = new IGRealtimeClient(createSession(), transport)
        await client.connect()
        assert.equal(client.readLoopActive, false)
        await client.disconnect()
        client.dispose()
    })

    it('starts with opt-in, consumes ping responses and stops on disconnect', async () => {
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
