import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Readable } from 'node:stream'
import { toStreamBuffer } from '../../shared/utils.js'

export interface ResolvedMedia {
    data: Buffer
    mimeType: string
    filename: string
}

export interface MediaInput {
    data: Buffer | Uint8Array | ArrayBuffer
    mimeType?: string
    filename?: string
}

/** A path, URL, raw bytes, stream, or pre-described media input. */
export type MediaSource = string | ArrayBuffer | Uint8Array | Readable | MediaInput

const MIME_BY_EXTENSION: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg'
}

export function mimeTypeFor(filename: string): string | undefined {
    const extension = basename(filename).split('.').pop()?.toLowerCase()
    return extension ? MIME_BY_EXTENSION[extension] : undefined
}

/** Detect common media formats by magic bytes when no filename is available. */
export function sniffMimeType(data: Uint8Array): string | undefined {
    const bytes = Buffer.from(data.subarray(0, 16))
    if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
    if (
        bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
        return 'image/png'
    }
    if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
        return 'image/webp'
    }
    if (bytes.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4'
    if (
        bytes.toString('ascii', 0, 3) === 'ID3' ||
        (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    ) {
        return 'audio/mpeg'
    }
    return undefined
}

export function isMediaInput(value: unknown): value is MediaInput {
    return (
        typeof value === 'object' &&
        value !== null &&
        !Buffer.isBuffer(value) &&
        !(value instanceof Uint8Array) &&
        !(value instanceof ArrayBuffer) &&
        'data' in value
    )
}

/** Read media from a local path, an http(s) URL, or memory. */
export async function resolveMedia(
    source: MediaSource,
    fetchImpl: typeof fetch = fetch
): Promise<ResolvedMedia> {
    if (isMediaInput(source)) {
        const data = await toStreamBuffer(source.data)
        return {
            data,
            mimeType: source.mimeType ?? sniffMimeType(data) ?? 'application/octet-stream',
            filename: source.filename ?? 'media.bin'
        }
    }

    if (typeof source !== 'string') {
        const data = await toStreamBuffer(source)
        return {
            data,
            mimeType: sniffMimeType(data) ?? 'application/octet-stream',
            filename: 'media.bin'
        }
    }

    if (/^https?:\/\//i.test(source)) {
        const response = await fetchImpl(source)
        if (!response.ok) throw new Error(`Failed to download media: ${response.status} ${source}`)
        const data = Buffer.from(await response.arrayBuffer())
        const urlFilename = decodeURIComponent(
            new URL(source).pathname.split('/').pop() || 'media.bin'
        )
        return {
            data,
            mimeType:
                response.headers.get('content-type')?.split(';')[0] ??
                sniffMimeType(data) ??
                mimeTypeFor(urlFilename) ??
                'application/octet-stream',
            filename: urlFilename
        }
    }

    const data = await readFile(source)
    return {
        data,
        mimeType: mimeTypeFor(source) ?? sniffMimeType(data) ?? 'application/octet-stream',
        filename: basename(source)
    }
}

export interface MediaMetadata {
    width?: number
    height?: number
    durationMs?: number
}

/**
 * Minimal MP4/M4A metadata reader (no ffmpeg required).
 * Walks top-level boxes and reads `tkhd`/`mvhd` fields.
 */
export function parseMp4Metadata(data: Uint8Array): MediaMetadata {
    const buffer = Buffer.from(data)
    const result: MediaMetadata = {}

    const walk = (start: number, end: number, depth: number): void => {
        if (depth > 6) return
        let offset = start
        while (offset + 8 <= end) {
            let size = buffer.readUInt32BE(offset)
            let header = 8
            const type = buffer.toString('latin1', offset + 4, offset + 8)
            if (size === 1) {
                if (offset + 16 > end) return
                size = Number(buffer.readBigUInt64BE(offset + 8))
                header = 16
            } else if (size === 0) {
                size = end - offset
            }
            if (size < header || offset + size > end) return

            if (type === 'mvhd' && size >= header + 20) {
                const version = buffer[offset + header]
                if (version === 1 && size >= header + 32) {
                    result.durationMs = Number(buffer.readBigUInt64BE(offset + header + 20)) / 1000
                } else {
                    const timescale = buffer.readUInt32BE(offset + header + 16)
                    result.durationMs =
                        timescale > 0
                            ? (buffer.readUInt32BE(offset + header + 12) / timescale) * 1000
                            : undefined
                }
            }
            if (type === 'tkhd' && size >= header + 60) {
                const version = buffer[offset + header]
                const widthOffset = version === 1 ? offset + header + 84 : offset + header + 60
                if (widthOffset + 8 <= offset + size) {
                    result.width = buffer.readUInt32BE(widthOffset) / 65536
                    result.height = buffer.readUInt32BE(widthOffset + 4) / 65536
                }
            }
            if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta'].includes(type)) {
                walk(offset + header, offset + size, depth + 1)
            }
            offset += size
        }
    }

    walk(0, buffer.length, 0)
    if (result.width && result.height && result.width > result.height) {
        ;[result.width, result.height] = [result.height, result.width]
    }
    return result
}

/** aiograpi-compatible fallback waveform for voice clips without decoded PCM. */
export function defaultWaveform(size = 70): number[] {
    return Array.from({ length: size }, () => Number((0.2 + Math.random() * 0.75).toFixed(3)))
}

/**
 * Approximate a 10 Hz waveform (values 0..1) from PCM/WAV bytes.
 * Compressed audio needs decoding first, so pass decoded PCM via `MediaInput`
 * when accuracy matters.
 */
export function computeWaveform(data: Uint8Array, sampleRate = 10): number[] {
    const bytes = Buffer.from(data)
    const windowSize = Math.max(64, Math.floor(bytes.length / Math.max(1, sampleRate)))
    const samples: number[] = []
    for (let offset = 44; offset + windowSize <= bytes.length; offset += windowSize) {
        let sum = 0
        const count = Math.min(windowSize, bytes.length - offset)
        for (let index = 0; index < count; index += 2) {
            const sample = (bytes[offset + index] - 128) / 128
            sum += sample * sample
        }
        samples.push(Math.min(1, Math.sqrt(sum / Math.max(1, count / 2))))
    }
    return samples.slice(0, 100).map((value) => Number(value.toFixed(3)))
}
