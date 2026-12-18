import { createWriteStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Readable, Writable } from 'node:stream'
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
    gif: 'image/gif',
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
    'image/gif': 'gif',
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
    if (bytes.toString('ascii', 0, 6) === 'GIF87a' || bytes.toString('ascii', 0, 6) === 'GIF89a') {
        return 'image/gif'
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

interface OpenMediaUrl {
    readonly response: Response
    readonly current: URL
    readonly mimeTypeFromHeader?: string
    readonly armIdleTimer: () => void
    readonly signal: AbortSignal
    readonly dispose: () => void
}

/** Open a media URL with guard, redirect and idle-timeout policy applied. */
const openMediaUrl = async (
    source: string,
    fetchImpl: typeof fetch,
    options: ResolveMediaOptions
): Promise<OpenMediaUrl> => {
    const allowPrivateHosts = options.allowPrivateHosts ?? false
    let current = assertSafeHttpUrl(source, {
        requireHttps: false,
        allowPrivateHosts
    })
    // The built-in transport resolves and validates DNS, then connects
    // only to the validated addresses. An injected custom fetch is a
    // trusted override outside that guarantee; redirect destinations
    // are still validated below either way.
    const ownedTransport =
        fetchImpl === fetch || isPinnedFetch(fetchImpl)
            ? createPinnedFetch({
                  allowPrivateHosts,
                  resolver: options.resolver ?? pinnedFetchOptions(fetchImpl)?.resolver,
                  allowHttpDowngrade: options.allowHttpDowngrade,
                  keepAlive: false
              })
            : undefined
    const transport = ownedTransport ?? fetchImpl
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
    const dispose = (): void => {
        if (timer) clearTimeout(timer)
        options.signal?.removeEventListener('abort', onCallerAbort)
        // The per-download pinned transport is ours: release its sockets
        // (proxy tunnels included) instead of leaving them to the caller,
        // who never sees this transport.
        ownedTransport?.close()
    }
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
        return {
            response,
            current,
            mimeTypeFromHeader,
            armIdleTimer,
            signal: controller.signal,
            dispose
        }
    } catch (error) {
        dispose()
        throw error
    }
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
        const opened = await openMediaUrl(source, fetchImpl, options)
        try {
            const data = await readResponseBytes(
                opened.response,
                maxBytes,
                opened.armIdleTimer,
                opened.signal
            )
            const urlFilename = safeFilename(
                decodeURIComponent(opened.current.pathname.split('/').pop() || 'media.bin')
            )
            return {
                data,
                mimeType:
                    opened.mimeTypeFromHeader ??
                    sniffMimeType(data) ??
                    mimeTypeFor(urlFilename) ??
                    'application/octet-stream',
                filename: urlFilename
            }
        } finally {
            opened.dispose()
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

/** Result of a streaming media download. */
export interface DownloadedMedia {
    readonly bytes: number
    readonly mimeType: string
    readonly filename: string
}

/**
 * Stream a media URL into a writable sink with backpressure, without
 * buffering the body in memory. Unlike {@link resolveMedia} (which
 * materializes a Buffer and therefore caps at 64 MiB by default), the
 * streaming path has no size cap unless `options.maxBytes` is set.
 * The sink is ended on success and destroyed on failure.
 */
export async function downloadMediaToSink(
    source: string,
    sink: Writable,
    fetchImpl: typeof fetch = fetch,
    options: ResolveMediaOptions = {}
): Promise<DownloadedMedia> {
    if (!/^https?:\/\//i.test(source)) {
        throw new TypeError('downloadMediaToSink requires an http(s) URL')
    }
    const opened = await openMediaUrl(source, fetchImpl, options)
    const maxBytes = options.maxBytes
    let total = 0
    try {
        const declared = Number(opened.response.headers.get('content-length') ?? 0)
        if (maxBytes !== undefined && Number.isFinite(declared) && declared > maxBytes) {
            await opened.response.body?.cancel().catch(() => undefined)
            throw new Error(`Media response exceeded ${maxBytes} bytes`)
        }
        if (!opened.response.body) {
            const data = Buffer.from(await opened.response.arrayBuffer())
            total = data.length
            if (maxBytes !== undefined && total > maxBytes) {
                throw new Error(`Media response exceeded ${maxBytes} bytes`)
            }
            await writeToSink(sink, data)
        } else {
            const reader = opened.response.body.getReader()
            try {
                for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    opened.armIdleTimer()
                    total += value.byteLength
                    if (maxBytes !== undefined && total > maxBytes) {
                        await reader.cancel().catch(() => undefined)
                        throw new Error(`Media response exceeded ${maxBytes} bytes`)
                    }
                    await writeToSink(sink, Buffer.from(value))
                }
            } finally {
                reader.releaseLock()
            }
        }
        await endSink(sink)
        const filename = safeFilename(
            decodeURIComponent(opened.current.pathname.split('/').pop() || 'media.bin')
        )
        return {
            bytes: total,
            mimeType:
                opened.mimeTypeFromHeader ?? mimeTypeFor(filename) ?? 'application/octet-stream',
            filename
        }
    } catch (error) {
        // Destroy without an error: the caller already receives it as
        // the rejection, and an unlistened sink 'error' would crash.
        sink.destroy()
        throw error
    } finally {
        opened.dispose()
    }
}

/** Stream a media URL to a file; see {@link downloadMediaToSink}. */
export async function downloadMediaToFile(
    source: string,
    path: string,
    fetchImpl: typeof fetch = fetch,
    options: ResolveMediaOptions = {}
): Promise<DownloadedMedia> {
    return downloadMediaToSink(source, createWriteStream(path), fetchImpl, options)
}

const writeToSink = (sink: Writable, chunk: Buffer): Promise<void> =>
    new Promise((resolve, reject) => {
        const onError = (error: Error): void => reject(error)
        sink.once('error', onError)
        const flushed = sink.write(chunk, (error) => {
            sink.removeListener('error', onError)
            if (error) reject(error)
            else if (flushed) resolve()
        })
        if (!flushed) {
            sink.once('drain', () => {
                sink.removeListener('error', onError)
                resolve()
            })
        }
    })

const endSink = (sink: Writable): Promise<void> =>
    new Promise((resolve, reject) => {
        sink.once('error', reject)
        sink.end(() => resolve())
    })

export interface MediaMetadata {
    width?: number
    height?: number
    durationMs?: number
}

/** Real pixel dimensions read from an image header, when the format is known. */
export interface ImageDimensions {
    readonly width: number
    readonly height: number
    readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'
}

const positiveSize = (
    width: number,
    height: number,
    mimeType: ImageDimensions['mimeType']
): ImageDimensions | undefined =>
    width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)
        ? { width, height, mimeType }
        : undefined

/**
 * Read the real dimensions of a JPEG, PNG, WebP or GIF image from its
 * header bytes. Returns `undefined` for any other or truncated payload;
 * no decoding (and no dependency) is involved.
 */
export function parseImageDimensions(data: Uint8Array): ImageDimensions | undefined {
    const buffer = Buffer.from(data)
    const mimeType = sniffMimeType(buffer)
    if (mimeType === 'image/png') {
        // IHDR is the first chunk: width/height are big-endian at 16/20.
        if (buffer.length < 24 || buffer.toString('ascii', 12, 16) !== 'IHDR') return undefined
        return positiveSize(buffer.readUInt32BE(16), buffer.readUInt32BE(20), mimeType)
    }
    if (mimeType === 'image/gif') {
        // Logical screen descriptor: little-endian width/height at 6/8.
        if (buffer.length < 10) return undefined
        return positiveSize(buffer.readUInt16LE(6), buffer.readUInt16LE(8), mimeType)
    }
    if (mimeType === 'image/webp') {
        if (buffer.length < 21) return undefined
        const chunk = buffer.toString('ascii', 12, 16)
        if (chunk === 'VP8X' && buffer.length >= 30) {
            const width = 1 + buffer.readUIntLE(24, 3)
            const height = 1 + buffer.readUIntLE(27, 3)
            return positiveSize(width, height, mimeType)
        }
        if (chunk === 'VP8L' && buffer.length >= 25 && buffer[20] === 0x2f) {
            const bits = buffer.readUInt32LE(21)
            return positiveSize(1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff), mimeType)
        }
        if (chunk === 'VP8 ' && buffer.length >= 30) {
            // Lossy key frame: 14-bit dimensions after the frame tag/scale.
            const width = buffer.readUInt16LE(26) & 0x3fff
            const height = buffer.readUInt16LE(28) & 0x3fff
            return positiveSize(width, height, mimeType)
        }
        return undefined
    }
    if (mimeType === 'image/jpeg') {
        // Walk marker segments until a start-of-frame carries the size.
        let offset = 2
        while (offset + 4 <= buffer.length) {
            if (buffer[offset] !== 0xff) return undefined
            let marker = buffer[offset + 1] ?? 0
            while (marker === 0xff && offset + 2 < buffer.length) {
                offset += 1
                marker = buffer[offset + 1] ?? 0
            }
            // Standalone markers (SOI, EOI, RSTn, TEM) have no length.
            if (
                marker === 0xd8 ||
                marker === 0xd9 ||
                marker === 0x01 ||
                (marker >= 0xd0 && marker <= 0xd7)
            ) {
                offset += 2
                continue
            }
            const length = buffer.readUInt16BE(offset + 2)
            if (length < 2 || offset + 2 + length > buffer.length) return undefined
            const isSof =
                marker >= 0xc0 &&
                marker <= 0xcf &&
                marker !== 0xc4 &&
                marker !== 0xc8 &&
                marker !== 0xcc
            if (isSof && length >= 7) {
                const height = buffer.readUInt16BE(offset + 5)
                const width = buffer.readUInt16BE(offset + 7)
                return positiveSize(width, height, mimeType)
            }
            if (marker === 0xda) return undefined // start of scan: no SOF seen
            offset += 2 + length
        }
        return undefined
    }
    return undefined
}

/**
 * Validate cover/thumbnail bytes by header: only JPEG, PNG, WebP and GIF
 * with readable real dimensions are accepted. Returns the dimensions and
 * detected mime type, or `undefined` when the payload is not such an image.
 */
export function validateCoverImage(data: Uint8Array): ImageDimensions | undefined {
    return parseImageDimensions(data)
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
                    // mvhd v1: version/flags, creation(8), modification(8),
                    // timescale(4) at +20, duration(8) at +24.
                    const timescale = buffer.readUInt32BE(offset + header + 20)
                    const duration = Number(buffer.readBigUInt64BE(offset + header + 24))
                    result.durationMs = timescale > 0 ? (duration / timescale) * 1000 : undefined
                } else if (version === 0) {
                    // mvhd v0: version/flags, creation(4), modification(4),
                    // timescale(4) at +12, duration(4) at +16.
                    const timescale = buffer.readUInt32BE(offset + header + 12)
                    result.durationMs =
                        timescale > 0
                            ? (buffer.readUInt32BE(offset + header + 16) / timescale) * 1000
                            : undefined
                }
            }
            if (type === 'tkhd' && size >= header + 60) {
                const version = buffer[offset + header]
                // tkhd v0: width/height at +76; v1 widens creation,
                // modification and duration to 8 bytes each, so +88.
                const widthOffset = offset + header + (version === 1 ? 88 : 76)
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
    readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'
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
                const cover = validateCoverImage(payload)
                if (cover) {
                    result = { mimeType: cover.mimeType, data: Uint8Array.from(payload) }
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
