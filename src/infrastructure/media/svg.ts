import { basename } from 'node:path'
import { writeFile } from 'node:fs/promises'
import type { Size } from '../../reference/image.js'
import type { NormalizedRecord } from '../../reference/extractors.js'

/** Escape all XML metacharacters before inserting untrusted text into SVG. */
export const escapeXml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')

/** Build a data URI from bytes so no external file needs to be referenced. */
export const imageDataUri = (data: Uint8Array, mimeType: string): string => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mimeType)) {
        throw new Error(`Unsupported SVG image type: ${mimeType}`)
    }
    return `data:${mimeType};base64,${Buffer.from(data).toString('base64')}`
}

export interface SvgStoryClip {
    readonly path?: string
    readonly size?: Size
    readonly duration?: number
    readonly data?: Uint8Array
    readonly mimeType?: string
}

export interface SvgStoryOptions {
    readonly caption?: string
    readonly mentions?: ReadonlyArray<NormalizedRecord>
    readonly backgroundPath?: string
    readonly font?: string
    readonly fontSize?: number
    readonly color?: string
    readonly link?: string
}

const hrefFor = (clip: SvgStoryClip): string => {
    if (clip.data) return imageDataUri(clip.data, clip.mimeType ?? 'image/jpeg')
    if (!clip.path) throw new Error('Story clip requires bytes or a path')
    return `./${encodeURIComponent(basename(clip.path))}`
}

const fit = (size: Size | undefined, canvas: Size): readonly [number, number, number, number] => {
    if (!size || size[0] <= 0 || size[1] <= 0) return [0, 0, canvas[0], canvas[1]]
    const scale = Math.min(canvas[0] / size[0], canvas[1] / size[1])
    const width = Math.floor(size[0] * scale)
    const height = Math.floor(size[1] * scale)
    return [
        Math.floor((canvas[0] - width) / 2),
        Math.floor((canvas[1] - height) / 2),
        width,
        height
    ]
}

const captionSvg = (options: SvgStoryOptions, canvas: Size): string => {
    if (!options.caption) return ''
    const mentions = (options.mentions ?? [])
        .map((mention) => escapeXml(String(mention.username ?? mention.pk ?? '')))
        .filter(Boolean)
    const suffix = mentions.length ? ` ${mentions.map((value) => `@${value}`).join(' ')}` : ''
    return (
        `<text x="36" y="${canvas[1] - 48}" fill="${escapeXml(options.color ?? '#ffffff')}" ` +
        `font-family="${escapeXml(options.font ?? 'sans-serif')}" ` +
        `font-size="${Number(options.fontSize ?? 100) || 100}px">` +
        `${escapeXml(options.caption)}${escapeXml(suffix)}</text>`
    )
}

/** Build a static story composition as a self-contained SVG document. */
export const buildStorySvg = (
    clip: SvgStoryClip,
    options: SvgStoryOptions = {},
    canvas: Size = [720, 1280]
): string => {
    const [x, y, width, height] = fit(clip.size, canvas)
    const background = options.backgroundPath
        ? `<image href="${escapeXml(hrefFor({ path: options.backgroundPath }))}" width="${canvas[0]}" height="${canvas[1]}" preserveAspectRatio="xMidYMid slice"/>`
        : `<rect width="100%" height="100%" fill="#0f172a"/>`
    const animation =
        clip.duration && clip.duration > 0
            ? `<animate attributeName="opacity" values="1;1;0.85;1" dur="${Number(clip.duration)}s" repeatCount="indefinite"/>`
            : ''
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas[0]}" height="${canvas[1]}" viewBox="0 0 ${canvas[0]} ${canvas[1]}">` +
        background +
        `<image href="${escapeXml(hrefFor(clip))}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet">${animation}</image>` +
        captionSvg(options, canvas) +
        `</svg>`
    )
}

/** Build an SVG story with a timed cross-fade for video-like clips. */
export const buildAnimatedStorySvg = (
    clip: SvgStoryClip,
    options: SvgStoryOptions = {},
    canvas: Size = [720, 1280]
): string => {
    const duration = Math.max(0.1, Number(clip.duration ?? 5))
    return buildStorySvg({ ...clip, duration }, options, canvas).replace(
        '</svg>',
        `<rect width="100%" height="100%" fill="#000000" opacity="0">` +
            `<animate attributeName="opacity" values="0;0;1" keyTimes="0;0.95;1" dur="${duration}s" fill="freeze"/>` +
            `</rect></svg>`
    )
}

/** Persist an SVG document with restrictive permissions. */
export const writeSvgFile = async (path: string, svg: string): Promise<void> => {
    await writeFile(path, svg, { mode: 0o600, encoding: 'utf8' })
}
