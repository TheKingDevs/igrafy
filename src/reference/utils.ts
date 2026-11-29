import { readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { ValidationError } from '../domain/errors.js'
import { decodeShortcode, encodeShortcode } from '../utils/id.js'
import { compactJson, isPlainObject } from '../utils/json.js'
import {
    parseMp4Metadata,
    readVideoCoverArt,
    type MediaMetadata
} from '../infrastructure/media/media.js'
import { writePngPoster } from '../infrastructure/media/png.js'

/** Direct ports of reference implementation/utils/*.py helpers. */
export const generateSignature = (data: string | Record<string, unknown>): string =>
    `signed_body=SIGNATURE.${encodeURIComponent(typeof data === 'string' ? data : compactJson(data))}`

export const genToken = (size = 10, symbols = false): string => {
    const alphabet =
        'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' +
        (symbols ? `!"#$%&'()*+,-./:;<=>?@[\\]^_\`{|}~` : '')
    return Array.from(
        randomBytes(Math.max(0, size)),
        (byte) => alphabet[byte % alphabet.length]
    ).join('')
}

export const genPassword = (size = 10): string => genToken(size)

export const referenceGenerateJazoest = (symbols: string): string => {
    let amount = 0
    for (const char of symbols) amount += char.charCodeAt(0)
    return `2${amount}`
}

export const InstagramIdCodec = Object.freeze({
    encode: (value: string | number | bigint): string => encodeShortcode(value),
    decode: (shortcode: string): string => String(decodeShortcode(shortcode))
})

export const jsonValue = (
    data: unknown,
    path: ReadonlyArray<string | number>,
    fallback: unknown = null
): unknown => {
    let current: unknown = data
    for (const key of path) {
        if (current === null || current === undefined) return fallback
        if (Array.isArray(current)) current = typeof key === 'number' ? current[key] : undefined
        else if (isPlainObject(current)) current = current[String(key)]
        else return fallback
    }
    return current === undefined ? fallback : current
}

export const dumps = (data: unknown): string => compactJson(data)

export const instagrapiJsonReplacer = (_key: string, value: unknown): unknown => {
    if (value instanceof Date) return Math.floor(value.getTime() / 1000)
    if (value instanceof Set) return [...value]
    return value
}

export const dateTimeOriginal = (localtime: Date = new Date()): string => {
    const pad = (value: number): string => String(value).padStart(2, '0')
    return (
        `${localtime.getFullYear()}${pad(localtime.getMonth() + 1)}${pad(localtime.getDate())}T` +
        `${pad(localtime.getHours())}${pad(localtime.getMinutes())}${pad(localtime.getSeconds())}.000Z`
    )
}

export const truncateLogText = (value: unknown, limit = 512): string => {
    const raw = value === undefined || value === null ? '' : String(value)
    if (raw.length <= limit) return raw
    const omitted = raw.length - limit
    return `${raw.slice(0, limit)}... [truncated ${omitted} chars; total ${raw.length}]`
}

export const vassert = (predicate: unknown, message: string): void => {
    if (!predicate) throw new ValidationError(message)
}

const COAUTHOR_EXTRA_DATA_KEYS = ['invite_coauthor_user_ids', 'invite_coauthor_user_id'] as const

export const withCoauthorUserIds = (
    extraData: Record<string, unknown>,
    coauthorUserIds: ReadonlyArray<string | number> | null | undefined
): Record<string, unknown> => {
    const data = { ...extraData }
    if (coauthorUserIds === undefined || coauthorUserIds === null) return data
    if (!Array.isArray(coauthorUserIds)) {
        throw new TypeError('coauthor_user_ids must be a list of user IDs.')
    }
    for (const key of COAUTHOR_EXTRA_DATA_KEYS) {
        if (key in data) {
            throw new TypeError(`Use either coauthor_user_ids or extra_data['${key}'], not both.`)
        }
    }
    data.invite_coauthor_user_ids = coauthorUserIds.map((id) => String(id))
    return data
}

export interface PaginatedPage<T> {
    readonly items: ReadonlyArray<T>
    readonly nextCursor: string | null
}

export type PageFetcher<T> = (cursor: string | null, amount: number) => Promise<PaginatedPage<T>>

/** Lazy async iterator with deduplication, matching the reference implementation's iter_paginated. */
export async function* iterPaginated<T>(
    fetchPage: PageFetcher<T>,
    amount = 0,
    pageSize = 0,
    initialCursor: string | null = null,
    itemKey?: (item: T) => unknown
): AsyncGenerator<T> {
    let cursor = initialCursor
    let yielded = 0
    const seen = new Set<unknown>()

    while (true) {
        let pageAmount = pageSize
        if (amount) {
            const remaining = amount - yielded
            if (remaining <= 0) return
            pageAmount = pageSize ? Math.min(pageSize, remaining) : remaining
        }
        const page = await fetchPage(cursor, pageAmount)
        if (page.items.length === 0) return
        for (const item of page.items) {
            if (amount && yielded >= amount) return
            if (itemKey) {
                const key = itemKey(item)
                if (seen.has(key)) continue
                seen.add(key)
            }
            yield item
            yielded += 1
        }
        if (!page.nextCursor || page.nextCursor === cursor) return
        cursor = page.nextCursor
    }
}

export const MOVIEPY_2_INSTALL_MESSAGE =
    'Install video dependencies and then install MoviePy 2.2.1 with --no-deps.'
export const MOVIEPY_2_FFMPEG_MESSAGE = `${MOVIEPY_2_INSTALL_MESSAGE} Make sure ffmpeg is executable or set IMAGEIO_FFMPEG_EXE.`
export const THUMBNAIL_FFMPEG_MESSAGE = `Could not generate video thumbnail. ${MOVIEPY_2_FFMPEG_MESSAGE}`
export const METADATA_FFMPEG_MESSAGE = `Could not read video metadata with the MP4 parser. ${MOVIEPY_2_FFMPEG_MESSAGE}`

export interface VideoMetadata {
    readonly width: number
    readonly height: number
    readonly duration: number
}

export interface VideoRenderer {
    readMetadata(path: string): Promise<VideoMetadata>
    generateThumbnail?(path: string, thumbnail: string, duration: number): Promise<void>
}

/** Parse standard MP4 files without ffmpeg or any runtime dependency. */
export const readVideoMetadata = async (source: string | Uint8Array): Promise<VideoMetadata> => {
    const data = typeof source === 'string' ? await readFile(source) : Buffer.from(source)
    const metadata: MediaMetadata = parseMp4Metadata(data)
    if (!metadata.width || !metadata.height || metadata.durationMs === undefined) {
        throw new Error('MP4 video metadata was not found')
    }
    return {
        width: Math.round(metadata.width),
        height: Math.round(metadata.height),
        duration: metadata.durationMs / 1000
    }
}

/** Compatibility name for MoviePy-based metadata; requires an injected renderer. */
export const readVideoMetadataWithMoviepy = async (
    path: string,
    renderer?: VideoRenderer
): Promise<VideoMetadata> => {
    if (!renderer) throw new Error(METADATA_FFMPEG_MESSAGE)
    return renderer.readMetadata(path)
}

export const readVideoMetadataWithFallback = async (
    source: string | Uint8Array,
    renderer?: VideoRenderer
): Promise<VideoMetadata> => {
    try {
        return await readVideoMetadata(source)
    } catch {
        if (typeof source !== 'string' || !renderer) throw new Error(METADATA_FFMPEG_MESSAGE)
        return renderer.readMetadata(source)
    }
}

/** Avoid writing PNG bytes to a misleading `.jpg` path. */
export const resolveThumbnailPath = (path: string, mimeType: 'image/jpeg' | 'image/png'): string =>
    mimeType === 'image/png' ? path.replace(/\.[^.]+$/, '') + '.png' : path

/** Generate a thumbnail with an injected renderer, embedded cover art or a PNG poster. */
export const generateVideoThumbnail = async (
    path: string,
    thumbnail: string,
    duration: number | undefined,
    renderer: VideoRenderer | undefined,
    cropThumbnail?: (path: string) => Promise<void> | void,
    metadata?: VideoMetadata
): Promise<string> => {
    const info = metadata ?? (await readVideoMetadataWithFallback(path, renderer))
    const resolvedDuration = duration ?? info.duration
    if (renderer?.generateThumbnail) {
        await renderer.generateThumbnail(path, thumbnail, resolvedDuration)
        await cropThumbnail?.(thumbnail)
        return thumbnail
    }
    const cover = await readVideoCoverArt(path)
    if (cover) {
        const target = resolveThumbnailPath(thumbnail, cover.mimeType)
        await writeFile(target, cover.data, { mode: 0o600 })
        await cropThumbnail?.(target)
        return target
    }
    const target = resolveThumbnailPath(thumbnail, 'image/png')
    await writePngPoster(
        target,
        Math.max(1, Math.round(info.width || 720)),
        Math.max(1, Math.round(info.height || 1280)),
        { text: 'IGRAFY' }
    )
    await cropThumbnail?.(target)
    return target
}

export interface AnalyzedVideo {
    readonly thumbnail: string
    readonly width: number
    readonly height: number
    readonly duration: number
    readonly thumbnailSource?: 'renderer' | 'cover-art' | 'poster' | 'provided'
}

export const analyzeVideoForUpload = async (
    path: string,
    thumbnail: string | undefined,
    _label = 'video',
    renderer?: VideoRenderer,
    cropThumbnail?: (path: string) => Promise<void> | void
): Promise<AnalyzedVideo> => {
    const metadata = await readVideoMetadataWithFallback(path, renderer)
    if (thumbnail) {
        return {
            thumbnail,
            width: metadata.width,
            height: metadata.height,
            duration: metadata.duration,
            thumbnailSource: 'provided'
        }
    }
    const target = await generateVideoThumbnail(
        path,
        `${path}.jpg`,
        metadata.duration,
        renderer,
        cropThumbnail,
        metadata
    )
    const source = renderer?.generateThumbnail
        ? 'renderer'
        : (await readVideoCoverArt(path))
          ? 'cover-art'
          : 'poster'
    return {
        thumbnail: target,
        width: metadata.width,
        height: metadata.height,
        duration: metadata.duration,
        thumbnailSource: source
    }
}

/** Compatibility alias for the Python `analyze_video` helper. */
export const analyzeVideo = analyzeVideoForUpload

export const cropThumbnail = async (
    path: string,
    crop: (path: string) => Promise<void> | void
): Promise<void> => {
    await crop(path)
}

/** Diagnostics go to stderr so stdio MCP frames are never corrupted. */
export const printVidInfo = (label: string, path: string): void => {
    process.stderr.write(`Analyzing ${label} file "${path}"\n`)
}
