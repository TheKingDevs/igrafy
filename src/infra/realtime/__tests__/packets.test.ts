import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    connectionToThrift,
    decodePacket,
    tryDecompressPayload,
    writeConnectPacket,
    writePublishPacket,
    writeSubscribePacket,
    type MQTToTConnection
} from '@infra/realtime/packets.js'

const connection: MQTToTConnection = {
    clientIdentifier: 'client-identifier',
    password: 'sessionid=secret',
    clientInfo: {
        userId: 42,
        clientCapabilities: 183,
        subscribeTopics: [88, 135, 149, 150, 133, 146]
    }
}

describe('MQTToT packets', () => {
    it('writes a CONNECT packet with the MQTToT protocol header', () => {
        const packet = writeConnectPacket(connection, 20)
        const decoded = decodePacket(packet)

        assert.equal(packet[0], 0x10)
        assert.equal(decoded.packetType, 'connect')
        assert.equal(decoded.protocolName, 'MQTToT')
        assert.equal(decoded.protocolLevel, 3)
        assert.equal(decoded.connectFlags, 0xc2)
        assert.equal(decoded.keepAlive, 20)
        assert.equal(decoded.payload[0], 0x78)
        assert.match(tryDecompressPayload(decoded.payload).toString('latin1'), /client-identifier/)
    })

    it('serializes connection thrift fields', () => {
        const thrift = connectionToThrift(connection)
        assert.match(thrift.toString('latin1'), /client-identifier/)
        assert.match(thrift.toString('latin1'), /sessionid=secret/)
    })

    it('round-trips QoS 1 publishes', () => {
        const payload = Buffer.from(JSON.stringify({ thread_id: '123', text: 'oi' }))
        const packet = writePublishPacket('132', payload, 1, 7)
        const decoded = decodePacket(packet)

        assert.equal(decoded.packetType, 'publish')
        assert.equal(decoded.topic, '132')
        assert.equal(decoded.qos, 1)
        assert.equal(decoded.packetId, 7)
        assert.deepEqual(decoded.payload, payload)
    })

    it('writes SUBSCRIBE packets only with QoS 1', () => {
        const decoded = decodePacket(writeSubscribePacket('88', 5))
        assert.equal(decoded.packetType, '8')
        assert.equal(decoded.payload.readUInt16BE(0), 5)
    })
})
