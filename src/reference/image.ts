import { resolveMedia, type MediaSource, sniffMimeType } from '../infrastructure/media/media.js'
import { analyzeVideoForUpload, type AnalyzedVideo, type VideoRenderer } from './utils.js'
import { createNodeVideoRenderer } from './node-renderer.js'

/** Geometry and media-preparation helpers ported from the reference image_util.py. */
export type Size = readonly [width: number, height: number]
export type AspectRatio = number | readonly [min: number, max: number]

export interface CropRect {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

export interface PreparedImage {
    readonly data: Uint8Array
    readonly mimeType: string
    readonly filename: string
    readonly size: Size
    readonly crop?: CropRect
    readonly targetSize?: Size
}

/** Compute resize dimensions, preserving the original size when it already fits. */
export const calcResize = (
    maxSize: Size | null | undefined,
    currentSize: Size,
    minSize: Size = [0, 0]
): Size => {
    const [maxWidth, maxHeight] = maxSize ?? [0, 0]
    const [minWidth, minHeight] = minSize
    if ((maxWidth && minWidth > maxWidth) || (maxHeight && minHeight > maxHeight)) {
        throw new Error('Invalid min / max sizes.')
    }
    const [width, height] = currentSize
    if (maxWidth && maxHeight && (width > maxWidth || height > maxHeight)) {
        const factor = Math.min(maxWidth / width, maxHeight / height)
        return [Math.floor(factor * width), Math.floor(factor * height)]
    }
    if (minWidth && minHeight && (width < minWidth || height < minHeight)) {
        const factor = Math.max(minWidth / width, minHeight / height)
        return [Math.floor(factor * width), Math.floor(factor * height)]
    }
    return currentSize
}

/** Largest centered crop that satisfies the requested aspect ratio(s). */
export const calcCrop = (aspectRatios: AspectRatio, currentSize: Size): CropRect => {
    const [width, height] = currentSize
    const ratios = Array.isArray(aspectRatios)
        ? [aspectRatios[0], aspectRatios[1] ?? aspectRatios[0]]
        : [aspectRatios, aspectRatios]
    const [minRatio, maxRatio] = ratios
    const ratio = Math.min(Math.max(width / height, minRatio), maxRatio)
    let cropWidth = width
    let cropHeight = Math.floor(width / ratio)
    if (cropHeight > height) {
        cropHeight = height
        cropWidth = Math.floor(height * ratio)
    }
    return {
        x: Math.floor((width - cropWidth) / 2),
        y: Math.floor((height - cropHeight) / 2),
        width: cropWidth,
        height: cropHeight
    }
}

/** Read image dimensions from container headers without an image codec. */
export const readImageSize = (data: Uint8Array): Size => {
    const bytes = Buffer.from(data)
    if (bytes.subarray(1, 4).toString('ascii') === 'PNG') {
        return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
    }
    if (bytes.subarray(0, 3).toString('ascii') === 'GIF') {
        return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)]
    }
    if (bytes.subarray(0, 3).toString('ascii') === 'WEBP') {
        const format = bytes.subarray(12, 16).toString('ascii')
        if (format === 'VP8X') {
            return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
        }
        if (format === 'VP8 ') {
            return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]
        }
        if (format === 'VP8L') {
            const bits = bytes.readUInt32LE(21)
            return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
        }
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        let offset = 2
        while (offset + 9 < bytes.length) {
            if (bytes[offset] !== 0xff) {
                offset += 1
                continue
            }
            const marker = bytes[offset + 1]
            if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
                offset += 2
                continue
            }
            const length = bytes.readUInt16BE(offset + 2)
            if (
                marker === 0xc0 ||
                marker === 0xc1 ||
                marker === 0xc2 ||
                marker === 0xc3 ||
                marker === 0xc5 ||
                marker === 0xc6 ||
                marker === 0xc7 ||
                marker === 0xc9 ||
                marker === 0xca ||
                marker === 0xcb ||
                marker === 0xcd ||
                marker === 0xce ||
                marker === 0xcf
            ) {
                return [bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5)]
            }
            offset += 2 + length
        }
    }
    throw new Error('Could not determine image dimensions')
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

/** True for http(s) URLs, matching the reference `is_remote` helper. */
export const isRemote = (media: MediaSource): boolean =>
    typeof media === 'string' && /^https?:\/\//i.test(media)

/** Download and validate an image without decoding it; resizing needs an injected codec. */
export const prepareImage = async (
    media: MediaSource,
    maxSize?: Size,
    minSize: Size = [0, 0],
    fetchImpl: typeof fetch = fetch
): Promise<PreparedImage> => {
    const resolved = await resolveMedia(media, fetchImpl)
    if (!resolved.mimeType.startsWith('image/') || !ALLOWED_IMAGE_MIME.has(resolved.mimeType)) {
        throw new Error(`Unsupported image format: ${resolved.mimeType}`)
    }
    if (sniffMimeType(resolved.data) === 'video/mp4') {
        throw new Error('Expected an image but received an MP4 video')
    }
    const size = readImageSize(resolved.data)
    return {
        data: resolved.data,
        mimeType: resolved.mimeType,
        filename: resolved.filename,
        size,
        ...(maxSize ? { targetSize: calcResize(maxSize, size, minSize) } : {})
    }
}

/** Compute the centered "fit" dimensions for a story canvas. */
export const prepareStoryImageFit = (sourceSize: Size, canvasSize: Size = [720, 1280]): Size => {
    const [sourceWidth, sourceHeight] = sourceSize
    const [canvasWidth, canvasHeight] = canvasSize
    const scale = Math.min(canvasWidth / sourceWidth, canvasHeight / sourceHeight)
    return [Math.floor(sourceWidth * scale), Math.floor(sourceHeight * scale)]
}

/** Analyze a video for upload; rendering remains injectable and optional. */
export const prepareVideo = async (
    path: string,
    thumbnail?: string,
    renderer?: VideoRenderer,
    crop?: (path: string) => Promise<void> | void
): Promise<AnalyzedVideo> =>
    analyzeVideoForUpload(path, thumbnail, 'video', renderer ?? createNodeVideoRenderer(), crop)
