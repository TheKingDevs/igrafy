import { writeFile } from 'node:fs/promises'
import { deflateSync, inflateSync } from 'node:zlib'
import { UnsupportedError } from '../../domain/errors.js'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CRC_TABLE = (() => {
    const table = new Uint32Array(256)
    for (let index = 0; index < 256; index += 1) {
        let value = index
        for (let bit = 0; bit < 8; bit += 1) {
            value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
        }
        table[index] = value >>> 0
    }
    return table
})()

/** CRC32 used by PNG chunks. */
export const crc32 = (data: Uint8Array): number => {
    let value = 0xffffffff
    for (const byte of data) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8)
    return (value ^ 0xffffffff) >>> 0
}

const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
}

/** Encode RGBA pixels as a non-interlaced 8-bit PNG using zlib only. */
export const encodePng = (width: number, height: number, rgba: Uint8Array): Buffer => {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new UnsupportedError('PNG dimensions must be positive integers')
    }
    if (rgba.length !== width * height * 4) {
        throw new UnsupportedError('PNG pixel buffer length does not match dimensions')
    }
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(width, 0)
    ihdr.writeUInt32BE(height, 4)
    ihdr[8] = 8
    ihdr[9] = 6
    const scanlines = Buffer.alloc(height * (1 + width * 4))
    for (let row = 0; row < height; row += 1) {
        const offset = row * (1 + width * 4)
        scanlines[offset] = 0
        Buffer.from(rgba.buffer, rgba.byteOffset + row * width * 4, width * 4).copy(
            scanlines,
            offset + 1
        )
    }
    return Buffer.concat([
        PNG_SIGNATURE,
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(scanlines)),
        chunk('IEND', Buffer.alloc(0))
    ])
}

const paeth = (left: number, above: number, upperLeft: number): number => {
    const difference = left + above - upperLeft
    const leftDistance = Math.abs(difference - left)
    const aboveDistance = Math.abs(difference - above)
    const cornerDistance = Math.abs(difference - upperLeft)
    if (leftDistance <= aboveDistance && leftDistance <= cornerDistance) return left
    return aboveDistance <= cornerDistance ? above : upperLeft
}

/** Decode 8-bit non-interlaced PNG data into RGBA pixels. */
export const decodePng = (
    data: Uint8Array
): { readonly width: number; readonly height: number; readonly rgba: Uint8Array } => {
    const buffer = Buffer.from(data)
    if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
        throw new UnsupportedError('Invalid PNG signature')
    }
    let width = 0
    let height = 0
    let colorType = 0
    const compressed: Buffer[] = []
    let offset = 8
    while (offset + 12 <= buffer.length) {
        const length = buffer.readUInt32BE(offset)
        const type = buffer.toString('latin1', offset + 4, offset + 8)
        const start = offset + 8
        if (start + length + 4 > buffer.length) throw new UnsupportedError('Truncated PNG chunk')
        if (type === 'IHDR') {
            width = buffer.readUInt32BE(start)
            height = buffer.readUInt32BE(start + 4)
            if (buffer[start + 8] !== 8 || buffer[start + 12] !== 0) {
                throw new UnsupportedError('Only 8-bit non-interlaced PNG is supported')
            }
            colorType = buffer[start + 9]
            if (![0, 2, 4, 6].includes(colorType)) {
                throw new UnsupportedError(`Unsupported PNG color type: ${colorType}`)
            }
        } else if (type === 'IDAT') {
            compressed.push(buffer.subarray(start, start + length))
        } else if (type === 'IEND') {
            break
        }
        offset = start + length + 4
    }
    if (!width || !height || !compressed.length) throw new UnsupportedError('Incomplete PNG data')
    const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1
    const stride = width * channels
    const raw = inflateSync(Buffer.concat(compressed))
    if (raw.length < height * (stride + 1)) throw new UnsupportedError('Truncated PNG pixel data')
    const rgba = new Uint8Array(width * height * 4)
    let source = 0
    let previous = Buffer.alloc(stride)
    for (let row = 0; row < height; row += 1) {
        const filter = raw[source]
        source += 1
        const line = Buffer.from(raw.subarray(source, source + stride))
        source += stride
        for (let index = 0; index < stride; index += 1) {
            const left = index >= channels ? line[index - channels] : 0
            const above = previous[index]
            const upperLeft = index >= channels ? previous[index - channels] : 0
            if (filter === 1) line[index] = (line[index] + left) & 0xff
            else if (filter === 2) line[index] = (line[index] + above) & 0xff
            else if (filter === 3)
                line[index] = (line[index] + Math.floor((left + above) / 2)) & 0xff
            else if (filter === 4)
                line[index] = (line[index] + paeth(left, above, upperLeft)) & 0xff
            else if (filter !== 0) throw new UnsupportedError(`Unsupported PNG filter: ${filter}`)
        }
        for (let column = 0; column < width; column += 1) {
            const input = column * channels
            const output = (row * width + column) * 4
            if (colorType === 6) {
                rgba[output] = line[input]
                rgba[output + 1] = line[input + 1]
                rgba[output + 2] = line[input + 2]
                rgba[output + 3] = line[input + 3]
            } else if (colorType === 2) {
                rgba[output] = line[input]
                rgba[output + 1] = line[input + 1]
                rgba[output + 2] = line[input + 2]
                rgba[output + 3] = 255
            } else if (colorType === 4) {
                rgba[output] = line[input]
                rgba[output + 1] = line[input]
                rgba[output + 2] = line[input]
                rgba[output + 3] = line[input + 1]
            } else {
                rgba[output] = line[input]
                rgba[output + 1] = line[input]
                rgba[output + 2] = line[input]
                rgba[output + 3] = 255
            }
        }
        previous = line
    }
    return { width, height, rgba }
}

/** Crop a decoded PNG to a rectangle and return cropped PNG bytes. */
export const cropPngBytes = (
    data: Uint8Array,
    rect: {
        readonly x: number
        readonly y: number
        readonly width: number
        readonly height: number
    }
): Buffer => {
    const { width, height, rgba } = decodePng(data)
    const x = Math.max(0, Math.min(width - 1, Math.floor(rect.x)))
    const y = Math.max(0, Math.min(height - 1, Math.floor(rect.y)))
    const cropWidth = Math.max(1, Math.min(width - x, Math.floor(rect.width)))
    const cropHeight = Math.max(1, Math.min(height - y, Math.floor(rect.height)))
    const output = new Uint8Array(cropWidth * cropHeight * 4)
    for (let row = 0; row < cropHeight; row += 1) {
        const start = ((y + row) * width + x) * 4
        output.set(rgba.subarray(start, start + cropWidth * 4), row * cropWidth * 4)
    }
    return encodePng(cropWidth, cropHeight, output)
}

/** Minimal 5x7 bitmap font; no system fonts or native libraries required. */
export const BitmapFont5x7 = Object.freeze({
    A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
    C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
    D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
    E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
    F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
    G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
    H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
    I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
    J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
    K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
    L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
    M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
    N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
    Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
    R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
    V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
    W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
    X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
    Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
    Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
    '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
    '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
    '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
    '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
    '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
    '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
    ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
    '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
    '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
    ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
    '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000']
}) as Readonly<Record<string, readonly string[]>>

const parseHexColor = (value: string): readonly [number, number, number] => {
    const hex = value.replace('#', '')
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return [255, 255, 255]
    return [
        Number.parseInt(hex.slice(0, 2), 16),
        Number.parseInt(hex.slice(2, 4), 16),
        Number.parseInt(hex.slice(4, 6), 16)
    ]
}

/** Render a deterministic gradient poster with optional bitmap text. */
export const renderPngPoster = (
    width: number,
    height: number,
    options: {
        readonly background?: string
        readonly gradient?: readonly [string, string]
        readonly text?: string
        readonly color?: string
    } = {}
): Buffer => {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new UnsupportedError('Poster dimensions must be positive integers')
    }
    const start = parseHexColor(options.gradient?.[0] ?? options.background ?? '#101828')
    const end = parseHexColor(options.gradient?.[1] ?? options.background ?? '#1d4ed8')
    const rgba = new Uint8Array(width * height * 4)
    for (let row = 0; row < height; row += 1) {
        const ratio = height === 1 ? 0 : row / (height - 1)
        for (let column = 0; column < width; column += 1) {
            const offset = (row * width + column) * 4
            for (let channel = 0; channel < 3; channel += 1) {
                rgba[offset + channel] = Math.round(
                    start[channel] * (1 - ratio) + end[channel] * ratio
                )
            }
            rgba[offset + 3] = 255
        }
    }

    const text = (options.text ?? '').toUpperCase()
    if (text) {
        const [red, green, blue] = parseHexColor(options.color ?? '#ffffff')
        const glyphWidth = 5
        const glyphHeight = 7
        const spacing = 1
        const totalWidth = text.length * (glyphWidth + spacing) - spacing
        const originX = Math.max(0, Math.floor((width - totalWidth) / 2))
        const originY = Math.max(0, Math.floor((height - glyphHeight) / 2))
        for (let index = 0; index < text.length; index += 1) {
            const glyph = BitmapFont5x7[text[index]] ?? BitmapFont5x7[' ']
            for (let row = 0; row < glyphHeight; row += 1) {
                const line = glyph[row] ?? ''
                for (let column = 0; column < glyphWidth; column += 1) {
                    if (line[column] !== '1') continue
                    const x = originX + index * (glyphWidth + spacing) + column
                    const y = originY + row
                    if (x >= width || y >= height) continue
                    const offset = (y * width + x) * 4
                    rgba[offset] = red
                    rgba[offset + 1] = green
                    rgba[offset + 2] = blue
                    rgba[offset + 3] = 255
                }
            }
        }
    }
    return encodePng(width, height, rgba)
}

/** Write a poster to disk with restrictive permissions. */
export const writePngPoster = async (
    path: string,
    width: number,
    height: number,
    options: Parameters<typeof renderPngPoster>[2] = {}
): Promise<void> => {
    await writeFile(path, renderPngPoster(width, height, options), { mode: 0o600 })
}
