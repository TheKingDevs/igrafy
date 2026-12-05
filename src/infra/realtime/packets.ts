import { deflateSync, inflateSync } from 'node:zlib'
import { connectionDescriptors, type ThriftValue, writeThriftObject } from './thrift.js'

export const MQTToTTopics = {
    PUBSUB: '88',
    FOREGROUND_STATE: '102',
    SEND_MESSAGE: '132',
    SEND_MESSAGE_RESPONSE: '133',
    IRIS_SUB: '134',
    IRIS_SUB_RESPONSE: '135',
    MESSAGE_SYNC: '146',
    REALTIME_SUB: '149',
    REGION_HINT: '150'
} as const

export const FBNSTopics = {
    MESSAGE: '76',
    REG_REQUEST: '79',
    REG_RESPONSE: '80',
    EXP_LOGGING: '231',
    PP: '34'
} as const

export interface MQTToTConnection {
    clientIdentifier: string
    clientInfo: Record<string, ThriftValue>
    password: string
    appSpecificInfo?: Record<string, string>
}

export interface DecodedMQTToTPacket {
    packetType: string
    payload: Buffer
    protocolName?: string
    protocolLevel?: number
    connectFlags?: number
    keepAlive?: number
    topic?: string
    qos: number
    packetId?: number
    returnCode?: number
}

export function compressPayload(data: Buffer): Buffer {
    return deflateSync(data, { level: 9 })
}

export function tryDecompressPayload(data: Buffer): Buffer {
    if (!data.length || data[0] !== 0x78) return data
    try {
        return inflateSync(data)
    } catch {
        return data
    }
}

export function parseJsonPayload(payload: Buffer): unknown {
    const raw = tryDecompressPayload(payload).toString('utf8')
    try {
        return JSON.parse(raw)
    } catch {
        return raw
    }
}

export function connectionToThrift(connection: MQTToTConnection): Buffer {
    const data: Record<string, ThriftValue> = {
        clientIdentifier: connection.clientIdentifier,
        clientInfo: connection.clientInfo,
        password: connection.password
    }
    if (connection.appSpecificInfo && Object.keys(connection.appSpecificInfo).length) {
        data.appSpecificInfo = connection.appSpecificInfo
    }
    return writeThriftObject(data, connectionDescriptors)
}

function writeUtf8(value: string): Buffer {
    const raw = Buffer.from(value, 'utf8')
    const header = Buffer.alloc(2)
    header.writeUInt16BE(raw.length)
    return Buffer.concat([header, raw])
}

function readUtf8(data: Buffer, offset: number): [string, number] {
    const size = data.readUInt16BE(offset)
    const start = offset + 2
    return [data.toString('utf8', start, start + size), start + size]
}

function encodeRemainingLength(value: number): Buffer {
    const bytes: number[] = []
    let remaining = value
    for (;;) {
        let byte = remaining % 128
        remaining = Math.floor(remaining / 128)
        if (remaining) byte |= 0x80
        bytes.push(byte)
        if (!remaining) return Buffer.from(bytes)
    }
}

function decodeRemainingLength(data: Buffer, offset: number): [number, number] {
    let multiplier = 1
    let value = 0
    let position = offset
    for (;;) {
        const byte = data[position++]
        value += (byte & 127) * multiplier
        if ((byte & 128) === 0) return [value, position]
        multiplier *= 128
    }
}

export function writeConnectPacket(connection: MQTToTConnection, keepAlive = 20): Buffer {
    const payload = compressPayload(connectionToThrift(connection))
    const header = Buffer.from([3, 0xc2])
    const keepAliveBuffer = Buffer.alloc(2)
    keepAliveBuffer.writeUInt16BE(keepAlive)
    const variableHeader = Buffer.concat([writeUtf8('MQTToT'), header, keepAliveBuffer, payload])
    return Buffer.concat([
        Buffer.from([0x10]),
        encodeRemainingLength(variableHeader.length),
        variableHeader
    ])
}

export function writePublishPacket(topic: string, payload: Buffer, qos = 1, packetId = 1): Buffer {
    if (qos !== 0 && qos !== 1) throw new Error('Only QoS 0 and QoS 1 are supported')
    const parts = [writeUtf8(String(topic))]
    if (qos) {
        const id = Buffer.alloc(2)
        id.writeUInt16BE(packetId)
        parts.push(id)
    }
    parts.push(payload)
    const body = Buffer.concat(parts)
    return Buffer.concat([
        Buffer.from([0x30 | (qos << 1)]),
        encodeRemainingLength(body.length),
        body
    ])
}

export function writeSubscribePacket(topic: string, packetId = 1, qos = 1): Buffer {
    const id = Buffer.alloc(2)
    id.writeUInt16BE(packetId)
    const body = Buffer.concat([id, writeUtf8(String(topic)), Buffer.from([qos])])
    return Buffer.concat([Buffer.from([0x82]), encodeRemainingLength(body.length), body])
}

export const PINGREQ_PACKET = Buffer.from([0xc0, 0x00])
export const DISCONNECT_PACKET = Buffer.from([0xe0, 0x00])
export function pubackPacket(packetId: number): Buffer {
    const id = Buffer.alloc(2)
    id.writeUInt16BE(packetId)
    return Buffer.concat([Buffer.from([0x40, 0x02]), id])
}

export function decodePacket(packet: Buffer): DecodedMQTToTPacket {
    const packetTypeId = packet[0] >> 4
    const flags = packet[0] & 0x0f
    const [remainingLength, offset] = decodeRemainingLength(packet, 1)
    const body = packet.subarray(offset, offset + remainingLength)

    if (packetTypeId === 1) {
        const [protocolName, position] = readUtf8(body, 0)
        return {
            packetType: 'connect',
            protocolName,
            protocolLevel: body[position],
            connectFlags: body[position + 1],
            keepAlive: body.readUInt16BE(position + 2),
            payload: body.subarray(position + 4),
            qos: 0
        }
    }
    if (packetTypeId === 2) {
        return { packetType: 'connack', returnCode: body[1], payload: body.subarray(2), qos: 0 }
    }
    if (packetTypeId === 3) {
        const [topic, position] = readUtf8(body, 0)
        const qos = (flags >> 1) & 0x03
        let cursor = position
        let packetId: number | undefined
        if (qos) {
            packetId = body.readUInt16BE(cursor)
            cursor += 2
        }
        return { packetType: 'publish', topic, qos, packetId, payload: body.subarray(cursor) }
    }
    if (packetTypeId === 12) return { packetType: 'pingreq', payload: body, qos: 0 }
    if (packetTypeId === 13) return { packetType: 'pingresp', payload: body, qos: 0 }
    if (packetTypeId === 14) return { packetType: 'disconnect', payload: body, qos: 0 }
    return { packetType: String(packetTypeId), payload: body, qos: 0 }
}
