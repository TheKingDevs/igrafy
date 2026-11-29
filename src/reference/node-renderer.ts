import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { UnsupportedError } from '../domain/errors.js'
import { readVideoCoverArt, resolveMedia, type MediaSource } from '../infrastructure/media/media.js'
import { writePngPoster } from '../infrastructure/media/png.js'
import {
    buildAnimatedStorySvg,
    buildStorySvg,
    writeSvgFile,
    type SvgStoryClip
} from '../infrastructure/media/svg.js'
import type { NormalizedRecord } from './extractors.js'
import type {
    ReferenceStoryBuild,
    ReferenceStoryBuildOptions,
    StoryRenderer,
    StoryClip
} from './story.js'
import {
    readVideoMetadata,
    THUMBNAIL_FFMPEG_MESSAGE,
    type VideoMetadata,
    type VideoRenderer
} from './utils.js'

const CANVAS = [720, 1280] as const

const buildResult = async (
    clip: StoryClip,
    options: ReferenceStoryBuildOptions,
    animated: boolean,
    resolvePath: (path: string) => string = (path) => path
): Promise<ReferenceStoryBuild> => {
    const outputName = basename(String(clip.path ?? 'story')).replace(/\.[^.]+$/, '') + '.svg'
    const target = resolvePath(outputName)
    const size = Array.isArray(clip.size) ? (clip.size as readonly [number, number]) : undefined
    const data = clip.data instanceof Uint8Array ? clip.data : undefined
    const source: SvgStoryClip = {
        path: String(clip.path ?? ''),
        size,
        duration: typeof clip.duration === 'number' ? clip.duration : undefined,
        data,
        mimeType: typeof clip.mimeType === 'string' ? clip.mimeType : undefined
    }
    const svgOptions = options as Parameters<typeof buildStorySvg>[1]
    const svg = animated
        ? buildAnimatedStorySvg(source, svgOptions, CANVAS)
        : buildStorySvg(source, svgOptions, CANVAS)
    await writeSvgFile(target, svg)
    return {
        path: target,
        caption: String(options.caption ?? ''),
        mentions: options.mentions ?? [],
        width: CANVAS[0],
        height: CANVAS[1],
        format: 'svg',
        source: data ? 'embedded-image' : 'referenced-image'
    }
}

/** Node-only video renderer: embedded cover art first, deterministic PNG poster second. */
export const createNodeVideoRenderer = (): VideoRenderer => ({
    readMetadata: (path: string): Promise<VideoMetadata> => readVideoMetadata(path),
    generateThumbnail: async (path: string, thumbnail: string): Promise<void> => {
        const cover = await readVideoCoverArt(path)
        if (cover) {
            await writeFile(thumbnail, cover.data, { mode: 0o600 })
            return
        }
        const metadata = await readVideoMetadata(path)
        await writePngPoster(
            thumbnail.replace(/\.[^.]+$/, '') + '.png',
            Math.max(1, Math.round(metadata.width || CANVAS[0])),
            Math.max(1, Math.round(metadata.height || CANVAS[1])),
            { text: 'IGRAFY' }
        )
    }
})

export interface NodeStoryRendererOptions {
    readonly outputDirectory?: string
}

/** SVG story renderer using only Node builtins and escaped inline data. */
export const createNodeStoryRenderer = (options: NodeStoryRendererOptions = {}): StoryRenderer => {
    const resolvePath = (path: string): string =>
        options.outputDirectory ? `${options.outputDirectory.replace(/\/$/, '')}/${path}` : path
    const fromPath = async (
        path: string,
        renderOptions: ReferenceStoryBuildOptions,
        animated: boolean
    ): Promise<ReferenceStoryBuild> => {
        let data: Uint8Array | undefined
        let mimeType: string | undefined
        try {
            const media: { data: Buffer; mimeType: string } = await resolveMedia(
                path as MediaSource
            )
            data = media.data
            mimeType = media.mimeType
        } catch {
            data = undefined
        }
        return buildResult(
            { path, data, mimeType, size: CANVAS },
            renderOptions,
            animated,
            resolvePath
        )
    }
    return {
        buildMain: (clip: StoryClip, renderOptions: ReferenceStoryBuildOptions) =>
            buildResult(clip, renderOptions, false, resolvePath),
        video: (path: string, renderOptions: ReferenceStoryBuildOptions) =>
            fromPath(path, renderOptions, false),
        videoFit: (path: string, renderOptions: ReferenceStoryBuildOptions) =>
            fromPath(path, renderOptions, true),
        photo: (path: string, renderOptions: ReferenceStoryBuildOptions) =>
            fromPath(path, renderOptions, false)
    }
}

const runProcess = (command: string, args: readonly string[]): Promise<void> =>
    new Promise<void>((resolve, reject) => {
        const child = spawn(command, [...args], { shell: false })
        let stderr = ''
        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString().slice(0, 2048)
        })
        child.once('error', (error) => {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                reject(new UnsupportedError(THUMBNAIL_FFMPEG_MESSAGE))
            } else {
                reject(error)
            }
        })
        child.once('close', (code) => {
            if (code === 0) resolve()
            else reject(new UnsupportedError(`${THUMBNAIL_FFMPEG_MESSAGE} ${stderr}`))
        })
    })

export interface FfmpegRendererOptions extends NodeStoryRendererOptions {
    readonly ffmpegPath?: string
    readonly extraArgs?: readonly string[]
}

/** Optional ffmpeg CLI renderer; it never uses a shell and accepts no credentials. */
export const createFfmpegCliRenderer = (
    options: FfmpegRendererOptions = {}
): VideoRenderer & StoryRenderer => {
    const story = createNodeStoryRenderer(options)
    return {
        readMetadata: (path: string) => readVideoMetadata(path),
        generateThumbnail: async (path: string, thumbnail: string, duration: number) => {
            const cover = await readVideoCoverArt(path)
            if (cover) {
                await writeFile(thumbnail, cover.data, { mode: 0o600 })
                return
            }
            const offset = Math.max(0, Math.floor(duration / 2))
            await runProcess(options.ffmpegPath ?? 'ffmpeg', [
                '-y',
                '-ss',
                String(offset),
                '-i',
                path,
                '-frames:v',
                '1',
                ...(options.extraArgs ?? []),
                thumbnail
            ])
        },
        ...story
    }
}

/** Read bytes of a clip when the caller supplies a path instead of bytes. */
export const readStoryClip = async (path: string): Promise<Uint8Array> => readFile(path)

/** Normalize mentions for renderers without mutating caller data. */
export const normalizeStoryMentions = (
    mentions: ReadonlyArray<NormalizedRecord> = []
): ReadonlyArray<NormalizedRecord> => mentions.map((mention) => ({ ...mention }))
