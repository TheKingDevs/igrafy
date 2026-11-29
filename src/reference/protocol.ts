/** Small MQTT/Thrift primitives used by the reference realtime transports. */
export interface CompactThriftDescriptor {
    readonly id: number
    readonly name: string
    readonly type: 'string' | 'i32' | 'i64' | 'bool' | 'binary'
}

export const writeVarint = (value: number | bigint): Uint8Array => {
    let current = BigInt(value)
    if (current < 0n) throw new Error('Varint values must not be negative')
    const bytes: number[] = []
    while (current >= 0x80n) {
        bytes.push(Number((current & 0x7fn) | 0x80n))
        current >>= 7n
    }
    bytes.push(Number(current))
    return Uint8Array.from(bytes)
}

export const readVarint = (
    data: Uint8Array,
    offset = 0
): { readonly value: bigint; readonly next: number } => {
    let value = 0n
    let shift = 0n
    let position = offset
    while (position < data.length) {
        const byte = data[position] ?? 0
        value |= BigInt(byte & 0x7f) << shift
        position += 1
        if ((byte & 0x80) === 0) return { value, next: position }
        shift += 7n
    }
    throw new Error('Incomplete varint')
}

export const readByte = (data: Uint8Array, offset = 0): number => {
    const value = data[offset]
    if (value === undefined) throw new Error('Incomplete byte')
    return value
}

export const readBytes = (data: Uint8Array, offset = 0, length = 1): Uint8Array =>
    data.subarray(offset, offset + length)

export const writeString = (field: number, value: string): Buffer => {
    const data = Buffer.from(value, 'utf8')
    return Buffer.concat([
        Buffer.from([(field << 4) | 0x0b]),
        Buffer.from(writeVarint(data.length)),
        data
    ])
}

export const readString = (
    data: Uint8Array,
    offset = 0
): { readonly value: string; readonly next: number } => {
    const length = readVarint(data, offset)
    const start = length.next
    return {
        value: Buffer.from(data.subarray(start, start + Number(length.value))).toString('utf8'),
        next: start + Number(length.value)
    }
}

export const readField = (
    data: Uint8Array,
    offset = 0
): { readonly id: number; readonly type: number; readonly next: number } => {
    const header = readByte(data, offset)
    const id = header >> 4
    const type = header & 0x0f
    if (id === 0) throw new Error('Invalid Thrift field id')
    return { id, type, next: offset + 1 }
}

const readValueAt = (
    data: Uint8Array,
    offset: number,
    type: number
): { readonly value: unknown; readonly next: number } => {
    if (type === 0x0b) return readString(data, offset)
    if (type === 0x08 || type === 0x0a) {
        const result = readVarint(data, offset)
        return { value: result.value, next: result.next }
    }
    if (type === 0x01) return { value: readByte(data, offset) === 1, next: offset + 1 }
    if (type === 0x0c) {
        const header = readByte(data, offset)
        const size = header >> 4
        const elementType = header & 0x0f
        let position = offset + 1
        const items: unknown[] = []
        for (let index = 0; index < size; index += 1) {
            const item = readValueAt(data, position, elementType)
            items.push(item.value)
            position = item.next
        }
        return { value: items, next: position }
    }
    if (type === 0x0d) {
        const header = readByte(data, offset)
        const size = header >> 4
        let position = offset + 1
        const map: Record<string, unknown> = {}
        for (let index = 0; index < size; index += 1) {
            const key = readString(data, position)
            const value = readValueAt(data, key.next, 0x0b)
            map[key.value] = value.value
            position = value.next
        }
        return { value: map, next: position }
    }
    throw new Error(`Unsupported Thrift compact type: ${type}`)
}

export const readValue = (
    data: Uint8Array,
    offset = 0,
    type: number
): { readonly value: unknown; readonly next: number } => readValueAt(data, offset, type)

export const readList = (
    data: Uint8Array,
    offset = 0
): { readonly value: unknown[]; readonly next: number } => {
    const result = readValueAt(data, offset, 0x0c)
    return { value: result.value as unknown[], next: result.next }
}

export const readMap = (
    data: Uint8Array,
    offset = 0
): { readonly value: Record<string, unknown>; readonly next: number } => {
    const result = readValueAt(data, offset, 0x0d)
    return { value: result.value as Record<string, unknown>, next: result.next }
}

export const thriftDescriptors = (value: Record<string, unknown>): CompactThriftDescriptor[] =>
    Object.keys(value).map((name, index) => ({
        id: index + 1,
        name,
        type: typeof value[name] === 'number' ? 'i64' : 'string'
    }))

/** Encode a flat record with the Thrift compact protocol. */
export const toThrift = (
    value: Record<string, unknown>,
    descriptors: ReadonlyArray<CompactThriftDescriptor> = thriftDescriptors(value)
): Uint8Array => {
    const chunks: Buffer[] = []
    for (const descriptor of descriptors) {
        const item = value[descriptor.name]
        if (item === undefined || item === null) continue
        if (descriptor.type === 'string') {
            chunks.push(writeString(descriptor.id, String(item)))
            continue
        }
        if (descriptor.type === 'binary' && item instanceof Uint8Array) {
            chunks.push(Buffer.from([(descriptor.id << 4) | 0x0c]))
            chunks.push(Buffer.from(writeVarint(item.length)))
            chunks.push(Buffer.from(item))
            continue
        }
        if (descriptor.type === 'bool') {
            chunks.push(Buffer.from([(descriptor.id << 4) | 0x01, item ? 1 : 0]))
            continue
        }
        chunks.push(Buffer.from([(descriptor.id << 4) | 0x0a]))
        chunks.push(Buffer.from(writeVarint(BigInt(Number(item)))))
    }
    chunks.push(Buffer.from([0x00]))
    return Buffer.concat(chunks)
}

export const parsePacketPayload = (
    data: Uint8Array,
    type = 0x0b
): { readonly value: unknown; readonly next: number } => readValueAt(data, 0, type)

/** BigInt-friendly alias used by the reference realtime packet writer. */
export const writeVarbigint = writeVarint

export const writePingreqPacket = (): Uint8Array => Uint8Array.from([0xc0, 0x00])

export const writeDisconnectPacket = (): Uint8Array => Uint8Array.from([0xe0, 0x00])

export const threadIdFromMessageSyncPath = (path: string): string | null =>
    path.match(/\/direct\/v2\/inbox\/(\d+)/)?.[1] ?? null
