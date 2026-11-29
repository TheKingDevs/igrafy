/**
 * Minimal port of the reference implementation's compact-Thrift dialect used by MQTToT.
 *
 * This is *not* the Apache compact protocol: booleans use the 0x01/0x02 field
 * types, containers encode their item type in the high byte of the descriptor,
 * and integers are zig-zag varints. Wire compatibility matters here.
 */

export const ThriftTypes = {
    STOP: 0x00,
    TRUE: 0x01,
    FALSE: 0x02,
    BYTE: 0x03,
    INT_16: 0x04,
    INT_32: 0x05,
    INT_64: 0x06,
    BINARY: 0x08,
    LIST: 0x09,
    MAP: 0x0b,
    STRUCT: 0x0c,
    BOOLEAN: 0xa1,
    LIST_INT_32: (0x05 << 8) | 0x09,
    LIST_BINARY: (0x08 << 8) | 0x09,
    MAP_BINARY_BINARY: (0x88 << 8) | 0x0b
} as const

export interface ThriftDescriptor {
    name: string
    field: number
    type: number
    children?: ThriftDescriptor[]
}

export interface ThriftValueMap {
    [key: string]: ThriftValue
}

export type ThriftValue = string | number | bigint | boolean | ThriftValue[] | ThriftValueMap

class ThriftWriter {
    readonly buffer: number[] = []
    private fieldStack: number[] = []
    private field = 0

    writeStop(): void {
        this.buffer.push(ThriftTypes.STOP)
        if (this.fieldStack.length) this.field = this.fieldStack.pop() as number
    }

    writeField(field: number, fieldType: number): void {
        const delta = field - this.field
        const type = fieldType & 0x0f
        if (delta > 0 && delta <= 15) {
            this.buffer.push((delta << 4) | type)
        } else {
            this.buffer.push(type)
            this.writeVarint(zigzag(BigInt(field), 16))
        }
        this.field = field
    }

    writeVarint(value: bigint | number): void {
        let current = BigInt(value)
        for (;;) {
            if (current & ~0x7fn) {
                this.buffer.push(Number((current & 0x7fn) | 0x80n))
                current >>= 7n
            } else {
                this.buffer.push(Number(current))
                return
            }
        }
    }

    writeStringDirect(value: string): void {
        const raw = Buffer.from(String(value), 'utf8')
        this.writeVarint(raw.length)
        this.buffer.push(...raw)
    }

    writeBool(field: number, value: boolean): void {
        this.writeField(field, value ? ThriftTypes.TRUE : ThriftTypes.FALSE)
    }

    writeInt(field: number, value: number | bigint, bits: 8 | 16 | 32 | 64): void {
        const type = {
            8: ThriftTypes.BYTE,
            16: ThriftTypes.INT_16,
            32: ThriftTypes.INT_32,
            64: ThriftTypes.INT_64
        }[bits]
        this.writeField(field, type)
        if (bits === 8) {
            this.buffer.push(Number(BigInt.asIntN(8, BigInt(value))) & 0xff)
        } else {
            this.writeVarint(zigzag(BigInt(value), bits))
        }
    }

    pushStruct(field: number): void {
        this.writeField(field, ThriftTypes.STRUCT)
        this.fieldStack.push(this.field)
        this.field = 0
    }
}

function zigzag(value: bigint, bits: number): bigint {
    return (value << 1n) ^ (value >> BigInt(bits - 1))
}

function unzigzag(value: bigint): bigint {
    return (value >> 1n) ^ -(value & 1n)
}

function writeStruct(
    writer: ThriftWriter,
    data: Record<string, ThriftValue>,
    descriptors: ThriftDescriptor[]
): void {
    const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]))
    for (const [name, value] of Object.entries(data)) {
        if (value === undefined || value === null) continue
        const descriptor = byName.get(name)
        if (!descriptor) continue
        const type = descriptor.type & 0xff
        if (type === ThriftTypes.BOOLEAN) {
            writer.writeBool(descriptor.field, Boolean(value))
        } else if (type === ThriftTypes.BYTE) {
            writer.writeInt(descriptor.field, value as number, 8)
        } else if (
            type === ThriftTypes.INT_16 ||
            type === ThriftTypes.INT_32 ||
            type === ThriftTypes.INT_64
        ) {
            writer.writeInt(
                descriptor.field,
                value as number,
                type === ThriftTypes.INT_16 ? 16 : type === ThriftTypes.INT_32 ? 32 : 64
            )
        } else if (type === ThriftTypes.BINARY) {
            writer.writeField(descriptor.field, ThriftTypes.BINARY)
            writer.writeStringDirect(String(value))
        } else if (type === ThriftTypes.STRUCT) {
            writer.pushStruct(descriptor.field)
            writeStruct(writer, value as Record<string, ThriftValue>, descriptor.children ?? [])
            writer.writeStop()
        } else if (type === ThriftTypes.LIST) {
            writer.writeField(descriptor.field, ThriftTypes.LIST)
            writeList(writer, descriptor.type >> 8, value as ThriftValue[])
        } else if (type === ThriftTypes.MAP) {
            writeMap(writer, descriptor.field, value as Record<string, ThriftValue>)
        } else {
            throw new Error(`Unsupported thrift type: ${descriptor.type}`)
        }
    }
}

function writeList(writer: ThriftWriter, itemType: number, values: ThriftValue[]): void {
    const size = values.length
    if (size < 0x0f) {
        writer.buffer.push((size << 4) | itemType)
    } else {
        writer.buffer.push(0xf0 | itemType)
        writer.writeVarint(size)
    }
    for (const value of values) {
        if (itemType === ThriftTypes.INT_32) {
            writer.writeVarint(zigzag(BigInt(value as number), 32))
        } else if (itemType === ThriftTypes.BINARY) {
            writer.writeStringDirect(String(value))
        } else {
            throw new Error(`Unsupported thrift list type: ${itemType}`)
        }
    }
}

function writeMap(writer: ThriftWriter, field: number, values: Record<string, ThriftValue>): void {
    writer.writeField(field, ThriftTypes.MAP)
    writer.writeVarint(Object.keys(values).length)
    if (!Object.keys(values).length) return
    writer.buffer.push((ThriftTypes.BINARY << 4) | ThriftTypes.BINARY)
    for (const [key, value] of Object.entries(values)) {
        writer.writeStringDirect(key)
        writer.writeStringDirect(String(value))
    }
}

export function writeThriftObject(
    data: Record<string, ThriftValue>,
    descriptors: ThriftDescriptor[]
): Buffer {
    const writer = new ThriftWriter()
    writeStruct(writer, data, descriptors)
    writer.writeStop()
    return Buffer.from(writer.buffer)
}

export const connectionDescriptors: ThriftDescriptor[] = [
    { name: 'clientIdentifier', field: 1, type: ThriftTypes.BINARY },
    { name: 'willTopic', field: 2, type: ThriftTypes.BINARY },
    { name: 'willMessage', field: 3, type: ThriftTypes.BINARY },
    {
        name: 'clientInfo',
        field: 4,
        type: ThriftTypes.STRUCT,
        children: [
            { name: 'userId', field: 1, type: ThriftTypes.INT_64 },
            { name: 'userAgent', field: 2, type: ThriftTypes.BINARY },
            { name: 'clientCapabilities', field: 3, type: ThriftTypes.INT_64 },
            { name: 'endpointCapabilities', field: 4, type: ThriftTypes.INT_64 },
            { name: 'publishFormat', field: 5, type: ThriftTypes.INT_32 },
            { name: 'noAutomaticForeground', field: 6, type: ThriftTypes.BOOLEAN },
            { name: 'makeUserAvailableInForeground', field: 7, type: ThriftTypes.BOOLEAN },
            { name: 'deviceId', field: 8, type: ThriftTypes.BINARY },
            { name: 'isInitiallyForeground', field: 9, type: ThriftTypes.BOOLEAN },
            { name: 'networkType', field: 10, type: ThriftTypes.INT_32 },
            { name: 'networkSubtype', field: 11, type: ThriftTypes.INT_32 },
            { name: 'clientMqttSessionId', field: 12, type: ThriftTypes.INT_64 },
            { name: 'clientIpAddress', field: 13, type: ThriftTypes.BINARY },
            { name: 'subscribeTopics', field: 14, type: ThriftTypes.LIST_INT_32 },
            { name: 'clientType', field: 15, type: ThriftTypes.BINARY },
            { name: 'appId', field: 16, type: ThriftTypes.INT_64 },
            { name: 'overrideNectarLogging', field: 17, type: ThriftTypes.BOOLEAN },
            { name: 'connectTokenHash', field: 18, type: ThriftTypes.BINARY },
            { name: 'regionPreference', field: 19, type: ThriftTypes.BINARY },
            { name: 'deviceSecret', field: 20, type: ThriftTypes.BINARY },
            { name: 'clientStack', field: 21, type: ThriftTypes.BYTE },
            { name: 'fbnsConnectionKey', field: 22, type: ThriftTypes.INT_64 },
            { name: 'fbnsConnectionSecret', field: 23, type: ThriftTypes.BINARY },
            { name: 'fbnsDeviceId', field: 24, type: ThriftTypes.BINARY },
            { name: 'fbnsDeviceSecret', field: 25, type: ThriftTypes.BINARY },
            { name: 'anotherUnknown', field: 26, type: ThriftTypes.INT_64 }
        ]
    },
    { name: 'password', field: 5, type: ThriftTypes.BINARY },
    { name: 'getDiffsRequests', field: 6, type: ThriftTypes.LIST_BINARY },
    { name: 'zeroRatingTokenHash', field: 9, type: ThriftTypes.BINARY },
    { name: 'appSpecificInfo', field: 10, type: ThriftTypes.MAP_BINARY_BINARY }
]

export const foregroundStateDescriptors: ThriftDescriptor[] = [
    { name: 'inForegroundApp', field: 1, type: ThriftTypes.BOOLEAN },
    { name: 'inForegroundDevice', field: 2, type: ThriftTypes.BOOLEAN },
    { name: 'keepAliveTimeout', field: 3, type: ThriftTypes.INT_32 },
    { name: 'subscribeTopics', field: 4, type: ThriftTypes.LIST_BINARY },
    { name: 'subscribeGenericTopics', field: 5, type: ThriftTypes.LIST_BINARY },
    { name: 'unsubscribeTopics', field: 6, type: ThriftTypes.LIST_BINARY },
    { name: 'unsubscribeGenericTopics', field: 7, type: ThriftTypes.LIST_BINARY },
    { name: 'requestId', field: 8, type: ThriftTypes.INT_64 }
]

class ThriftReader {
    private pos = 0
    private field = 0
    private fieldStack: number[] = []

    constructor(private readonly data: Buffer) {}

    readStruct(descriptors: ThriftDescriptor[]): Record<string, unknown> {
        const result: Record<string, unknown> = {}
        while (this.pos < this.data.length) {
            const fieldType = this.readField()
            if (fieldType === ThriftTypes.STOP) {
                if (this.fieldStack.length) this.field = this.fieldStack.pop() as number
                break
            }
            const descriptor = descriptors.find((item) => {
                const type = item.type & 0x0f
                return (
                    item.field === this.field &&
                    (type === fieldType ||
                        (item.type === ThriftTypes.BOOLEAN &&
                            (fieldType === ThriftTypes.TRUE || fieldType === ThriftTypes.FALSE)))
                )
            })
            result[descriptor?.name ?? `field_${this.field}`] = this.readValue(
                fieldType,
                descriptor
            )
        }
        return result
    }

    private readField(): number {
        const byte = this.readByte()
        if (byte === ThriftTypes.STOP) return ThriftTypes.STOP
        const delta = (byte & 0xf0) >> 4
        if (delta) this.field += delta
        else this.field = Number(unzigzag(this.readVarint()))
        return byte & 0x0f
    }

    private readValue(fieldType: number, descriptor?: ThriftDescriptor): unknown {
        switch (fieldType) {
            case ThriftTypes.TRUE:
                return true
            case ThriftTypes.FALSE:
                return false
            case ThriftTypes.BYTE:
                return this.data.readInt8(this.pos++)
            case ThriftTypes.INT_16:
            case ThriftTypes.INT_32:
            case ThriftTypes.INT_64:
                return Number(unzigzag(this.readVarint()))
            case ThriftTypes.BINARY:
                return this.readBytes(Number(this.readVarint())).toString('utf8')
            case ThriftTypes.LIST:
                return this.readList()
            case ThriftTypes.MAP:
                return this.readMap()
            case ThriftTypes.STRUCT: {
                this.fieldStack.push(this.field)
                this.field = 0
                return this.readStruct(descriptor?.children ?? [])
            }
            default:
                throw new Error(`Unsupported thrift type: ${fieldType}`)
        }
    }

    private readList(): unknown[] {
        const header = this.readByte()
        const size = header >> 4 === 0x0f ? Number(this.readVarint()) : header >> 4
        const itemType = header & 0x0f
        const items: unknown[] = []
        for (let i = 0; i < size; i++) items.push(this.readValue(itemType))
        return items
    }

    private readMap(): Record<string, unknown> {
        const size = Number(this.readVarint())
        const result: Record<string, unknown> = {}
        if (!size) return result
        const types = this.readByte()
        const keyType = (types & 0xf0) >> 4
        const valueType = types & 0x0f
        for (let i = 0; i < size; i++) {
            const key = this.readValue(keyType) as string
            result[key] = this.readValue(valueType)
        }
        return result
    }

    private readByte(): number {
        return this.data[this.pos++]
    }

    private readBytes(size: number): Buffer {
        const value = this.data.subarray(this.pos, this.pos + size)
        this.pos += size
        return value
    }

    private readVarint(): bigint {
        let shift = 0n
        let result = 0n
        while (this.pos < this.data.length) {
            const byte = this.readByte()
            result |= BigInt(byte & 0x7f) << shift
            if ((byte & 0x80) === 0) break
            shift += 7n
        }
        return result
    }
}

export function readThriftObject(
    data: Buffer,
    descriptors: ThriftDescriptor[]
): Record<string, unknown> {
    return new ThriftReader(data).readStruct(descriptors)
}
