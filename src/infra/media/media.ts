import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Readable } from 'node:stream'
import type { DnsResolver } from '@shared/dns.js'
import { toStreamBuffer } from '@shared/utils.js'
import { assertSafeHttpUrl, UrlGuardError } from '@shared/url-guard.js'
import { createPinnedFetch, isPinnedFetch, pinnedFetchOptions } from '@infra/http/pinned-fetch.js'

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
    ogg: 'audio/ogg',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain',
    csv: 'text/csv',
    zip: 'application/zip'
}

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = Object.freeze({
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'application/zip': 'zip',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'audio/mp4': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg'
})

export function mimeTypeFor(filename: string): string | undefined {
    const extension = basename(filename).split('.').pop()?.toLowerCase()
    return extension ? MIME_BY_EXTENSION[extension] : undefined
}

/** Return a file extension for a MIME type when it is known. */
export function extensionForMime(mimeType: string): string | undefined {
    return EXTENSION_BY_MIME[mimeType.split(';')[0]?.trim().toLowerCase() ?? '']
}

const WINDOWS_RESERVED_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i

/**
 * Reduce an untrusted name to a single portable path segment.
 *
 * @param value Candidate name, usually derived from a URL path or remote header.
 * @param fallback Name used when the candidate is empty or unsafe.
 * @returns A file name without directory separators, control characters or reserved names.
 */
export function safeFilename(value: string, fallback = 'media.bin'): string {
    const segment = value.split(/[\\/]/).pop() ?? ''
    const withoutControls = Array.from(segment.normalize('NFKC'))
        .filter((char) => {
            const code = char.codePointAt(0) ?? 0
            const bidi =
                (code >= 0x200e && code <= 0x200f) ||
                (code >= 0x202a && code <= 0x202e) ||
                (code >= 0x2066 && code <= 0x2069)
            return code > 0x1f && code !== 0x7f && !bidi
        })
        .join('')
    const cleaned = withoutControls
        .replace(/[<>:"|?*]/g, '_')
        .replace(/^\.+/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120)
    if (!cleaned) return fallback
    return WINDOWS_RESERVED_NAMES.test(cleaned) ? `_${cleaned}` : cleaned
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
    if (bytes.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf'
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

export interface ResolveMediaOptions {
    /** Reject local paths; use this for `...FromURL` helpers. */
    readonly allowLocalPaths?: boolean
    readonly allowPrivateHosts?: boolean
    readonly maxBytes?: number
    readonly maxRedirects?: number
    /**
     * Inactivity deadline in milliseconds: the download is aborted when no
     * response headers or body chunk arrive within this window. It is not a
     * total deadline, so large files on slow links still complete.
     * Defaults to 30000; `0` disables it.
     */
    readonly timeoutMs?: number
    /** Caller cancellation, combined with the inactivity deadline. */
    readonly signal?: AbortSignal
    /** Allow an https URL to redirect to http. Defaults to false. */
    readonly allowHttpDowngrade?: boolean
    /** DNS resolver for the built-in pinned transport, mainly for tests. */
    readonly resolver?: DnsResolver
}

const DEFAULT_MAX_MEDIA_BYTES = 64 * 1024 * 1024
const MEDIA_MIME_PREFIXES = ['image/', 'video/', 'audio/'] as const
const DOCUMENT_MIME_TYPES: ReadonlySet<string> = new Set(
    Object.keys(EXTENSION_BY_MIME).filter(
        (mimeType) => !MEDIA_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix))
    )
)

/** Read a response stream with an explicit size cap to avoid memory exhaustion. */
const readResponseBytes = async (
    response: Response,
    maxBytes: number,
    onActivity?: () => void,
    signal?: AbortSignal
): Promise<Buffer> => {
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error(`Media response exceeded ${maxBytes} bytes`)
    }
    if (!response.body) {
        const data = Buffer.from(await response.arrayBuffer())
        if (data.length > maxBytes) throw new Error(`Media response exceeded ${maxBytes} bytes`)
        return data
    }
    const reader = response.body.getReader()
    const chunks: Buffer[] = []
    let total = 0
    const onAbort = (): void => {
        void reader.cancel(signal?.reason).catch(() => undefined)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (signal?.aborted) {
                throw signal.reason instanceof Error
                    ? signal.reason
                    : new Error('Media download aborted')
            }
            if (done) break
            onActivity?.()
            const part = Buffer.from(value)
            total += part.length
            if (total > maxBytes) {
                await reader.cancel()
                throw new Error(`Media response exceeded ${maxBytes} bytes`)
            }
            chunks.push(part)
        }
    } finally {
        signal?.removeEventListener('abort', onAbort)
        reader.releaseLock()
    }
    return Buffer.concat(chunks, total)
}

/** Read media from a local path, an http(s) URL, or memory. */
export async function resolveMedia(
    source: MediaSource,
    fetchImpl: typeof fetch = fetch,
    options: ResolveMediaOptions = {}
): Promise<ResolvedMedia> {
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_MEDIA_BYTES
    if (isMediaInput(source)) {
        const data = await toStreamBuffer(source.data)
        return {
            data,
            mimeType: source.mimeType ?? sniffMimeType(data) ?? 'application/octet-stream',
            filename: safeFilename(source.filename ?? 'media.bin')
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

    if (/^[a-z][a-z0-9+.-]*:/i.test(source) && !/^https?:\/\//i.test(source)) {
        throw new TypeError(`Unsupported media scheme: ${source.split(':', 1)[0]}`)
    }

    if (/^https?:\/\//i.test(source)) {
        const allowPrivateHosts = options.allowPrivateHosts ?? false
        let current = assertSafeHttpUrl(source, {
            requireHttps: false,
            allowPrivateHosts
        })
        // The built-in transport resolves and validates DNS, then connects
        // only to the validated addresses. An injected custom fetch is a
        // trusted override outside that guarantee; redirect destinations
        // are still validated below either way.
        const transport =
            fetchImpl === fetch || isPinnedFetch(fetchImpl)
                ? createPinnedFetch({
                      allowPrivateHosts,
                      resolver: options.resolver ?? pinnedFetchOptions(fetchImpl)?.resolver,
                      allowHttpDowngrade: options.allowHttpDowngrade,
                      keepAlive: false
                  })
                : fetchImpl
        const timeoutMs = options.timeoutMs ?? 30_000
        const controller = new AbortController()
        let timer: ReturnType<typeof setTimeout> | undefined
        const armIdleTimer = (): void => {
            if (timer) clearTimeout(timer)
            if (timeoutMs > 0) {
                timer = setTimeout(() => {
                    controller.abort(
                        new Error(`Media download timed out after ${timeoutMs}ms without data`)
                    )
                }, timeoutMs)
            }
        }
        const onCallerAbort = (): void => controller.abort(options.signal?.reason)
        if (options.signal?.aborted) onCallerAbort()
        else options.signal?.addEventListener('abort', onCallerAbort, { once: true })
        try {
            let redirects = 0
            let response: Response
            for (;;) {
                armIdleTimer()
                response = await transport(current.toString(), {
                    redirect: 'manual',
                    signal: controller.signal
                })
                armIdleTimer()
                if (
                    response.status >= 300 &&
                    response.status < 400 &&
                    response.headers.has('location')
                ) {
                    if (redirects >= (options.maxRedirects ?? 3)) {
                        await response.body?.cancel().catch(() => undefined)
                        throw new Error(
                            `Media download exceeded ${options.maxRedirects ?? 3} redirects`
                        )
                    }
                    let next: URL
                    try {
                        next = assertSafeHttpUrl(
                            new URL(response.headers.get('location') ?? '', current).toString(),
                            { requireHttps: false, allowPrivateHosts }
                        )
                    } catch (error) {
                        await response.body?.cancel().catch(() => undefined)
                        throw error
                    }
                    if (
                        current.protocol === 'https:' &&
                        next.protocol === 'http:' &&
                        !options.allowHttpDowngrade &&
                        !allowPrivateHosts
                    ) {
                        await response.body?.cancel().catch(() => undefined)
                        throw new UrlGuardError(
                            `HTTPS downgrade redirect is not allowed: ${next.hostname}`
                        )
                    }
                    await response.body?.cancel().catch(() => undefined)
                    current = next
                    redirects += 1
                    continue
                }
                break
            }
            if (!response.ok) {
                await response.body?.cancel().catch(() => undefined)
                throw new Error(`Failed to download media: ${response.status} ${current.host}`)
            }
            const mimeTypeFromHeader = response.headers
                .get('content-type')
                ?.split(';')[0]
                ?.toLowerCase()
            if (
                mimeTypeFromHeader &&
                !MEDIA_MIME_PREFIXES.some((prefix) => mimeTypeFromHeader.startsWith(prefix)) &&
                !DOCUMENT_MIME_TYPES.has(mimeTypeFromHeader) &&
                mimeTypeFromHeader !== 'application/octet-stream'
            ) {
                await response.body?.cancel().catch(() => undefined)
                throw new TypeError(`Unsupported media content type: ${mimeTypeFromHeader}`)
            }
            const data = await readResponseBytes(
                response,
                maxBytes,
                armIdleTimer,
                controller.signal
            )
            const urlFilename = safeFilename(
                decodeURIComponent(current.pathname.split('/').pop() || 'media.bin')
            )
            return {
                data,
                mimeType:
                    mimeTypeFromHeader ??
                    sniffMimeType(data) ??
                    mimeTypeFor(urlFilename) ??
                    'application/octet-stream',
                filename: urlFilename
            }
        } finally {
            if (timer) clearTimeout(timer)
            options.signal?.removeEventListener('abort', onCallerAbort)
        }
    }

    if (options.allowLocalPaths === false) {
        throw new TypeError('Local paths are not allowed for URL-based media helpers')
    }
    const data = await readFile(source)
    return {
        data,
        mimeType: mimeTypeFor(source) ?? sniffMimeType(data) ?? 'application/octet-stream',
        filename: safeFilename(basename(source))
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
                // tkhd v0: width/height at +76 from header; v1: +84.
                const widthOffset = offset + header + (version === 1 ? 84 : 76)
                if (widthOffset + 8 <= offset + size) {
                    const w = buffer.readUInt32BE(widthOffset) / 65536
                    const h = buffer.readUInt32BE(widthOffset + 4) / 65536
                    if (w > 0 && h > 0) {
                        result.width = w
                        result.height = h
                    }
                }
            }
            if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta'].includes(type)) {
                walk(offset + header, offset + size, depth + 1)
            }
            offset += size
        }
    }

    walk(0, buffer.length, 0)
    return result
}

export interface CoverArt {
    readonly mimeType: 'image/jpeg' | 'image/png'
    readonly data: Uint8Array
}

/** Extract embedded `covr` artwork from common MP4 containers. */
export function parseMp4CoverArt(data: Uint8Array): CoverArt | undefined {
    const buffer = Buffer.from(data)
    let result: CoverArt | undefined

    const walk = (start: number, end: number, depth: number): void => {
        if (result || depth > 8) return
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

            if (type === 'data' && size > header + 4) {
                const payload = buffer.subarray(offset + header + 4, offset + size)
                if (payload.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
                    result = { mimeType: 'image/jpeg', data: Uint8Array.from(payload) }
                    return
                }
                if (sniffMimeType(payload) === 'image/png') {
                    result = { mimeType: 'image/png', data: Uint8Array.from(payload) }
                    return
                }
            }
            if (['moov', 'trak', 'udta', 'ilst', 'covr'].includes(type)) {
                walk(offset + header, offset + size, depth + 1)
            } else if (type === 'meta' && size > header + 4) {
                walk(offset + header + 4, offset + size, depth + 1)
            }
            if (result) return
            offset += size
        }
    }

    walk(0, buffer.length, 0)
    return result
}

/** Read cover art from a local MP4 path or from in-memory bytes. */
export async function readVideoCoverArt(
    source: string | Uint8Array
): Promise<CoverArt | undefined> {
    const data = typeof source === 'string' ? await readFile(source) : Buffer.from(source)
    return parseMp4CoverArt(data)
}

/** reference-compatible fallback waveform for voice clips without decoded PCM. */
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
