import type { NormalizedRecord } from './extractors.js'
import type { Size } from './image.js'

/** Rendering boundary: StoryBuilder never imports native image or video libraries. */
export interface StoryRenderer {
    buildMain?(input: StoryClip, options: ReferenceStoryBuildOptions): Promise<ReferenceStoryBuild>
    video?(path: string, options: ReferenceStoryBuildOptions): Promise<ReferenceStoryBuild>
    videoFit?(path: string, options: ReferenceStoryBuildOptions): Promise<ReferenceStoryBuild>
    photo?(path: string, options: ReferenceStoryBuildOptions): Promise<ReferenceStoryBuild>
}

export interface StoryClip {
    readonly path?: string
    readonly size?: Size
    readonly duration?: number
    readonly [key: string]: unknown
}

export interface ReferenceStoryBuildOptions {
    readonly maxDuration?: number
    readonly font?: string
    readonly fontSize?: number
    readonly color?: string
    readonly link?: string
    readonly caption?: string
    readonly mentions?: ReadonlyArray<NormalizedRecord>
    readonly backgroundPath?: string
    readonly [key: string]: unknown
}

export interface ReferenceStoryBuild {
    readonly path: string
    readonly caption: string
    readonly mentions: ReadonlyArray<NormalizedRecord>
    readonly width: number
    readonly height: number
    readonly [key: string]: unknown
}

export const STORY_BUILDER_VIDEO_EXTRA_MESSAGE =
    'StoryBuilder requires an injected video renderer with ffmpeg bindings.'
export const STORY_BUILDER_PILLOW_MESSAGE =
    'StoryBuilder photo rendering requires an injected image renderer.'

/** Port of reference implementation/story.py; rendering is delegated to an injected adapter. */
export class StoryBuilder {
    public static readonly width = 720
    public static readonly height = 1280

    public readonly path: string
    public readonly caption: string
    public readonly mentions: ReadonlyArray<NormalizedRecord>
    public readonly bgpath?: string

    public constructor(
        path: string,
        caption = '',
        mentions: ReadonlyArray<NormalizedRecord> = [],
        bgpath?: string,
        private readonly renderer?: StoryRenderer
    ) {
        this.path = path
        this.caption = caption
        this.mentions = mentions
        this.bgpath = bgpath
    }

    /** Fit source dimensions inside the story canvas without distorting them. */
    public static fitSize(sourceSize: Size, canvasSize: Size = [720, 1280]): Size {
        const [sourceWidth, sourceHeight] = sourceSize
        const [canvasWidth, canvasHeight] = canvasSize
        const scale = Math.min(canvasWidth / sourceWidth, canvasHeight / sourceHeight)
        return [Math.floor(sourceWidth * scale), Math.floor(sourceHeight * scale)]
    }

    /** Default story canvas width (mirrors the class attribute). */
    public get width(): number {
        return StoryBuilder.width
    }

    /** Default story canvas height (mirrors the class attribute). */
    public get height(): number {
        return StoryBuilder.height
    }

    public async buildMain(
        clip: StoryClip,
        maxDuration = 0,
        font = 'Arial',
        fontSize = 100,
        color = 'white',
        link = ''
    ): Promise<ReferenceStoryBuild> {
        if (!this.renderer?.buildMain) {
            throw new Error(STORY_BUILDER_VIDEO_EXTRA_MESSAGE)
        }
        return this.renderer.buildMain(clip, this.options(maxDuration, font, fontSize, color, link))
    }

    public async video(options: ReferenceStoryBuildOptions = {}): Promise<ReferenceStoryBuild> {
        if (!this.renderer?.video) throw new Error(STORY_BUILDER_VIDEO_EXTRA_MESSAGE)
        return this.renderer.video(
            this.path,
            this.options(0, undefined, undefined, undefined, '', options)
        )
    }

    public async videoFit(options: ReferenceStoryBuildOptions = {}): Promise<ReferenceStoryBuild> {
        if (!this.renderer?.videoFit) throw new Error(STORY_BUILDER_VIDEO_EXTRA_MESSAGE)
        return this.renderer.videoFit(
            this.path,
            this.options(0, undefined, undefined, undefined, '', options)
        )
    }

    public async photo(options: ReferenceStoryBuildOptions = {}): Promise<ReferenceStoryBuild> {
        if (!this.renderer?.photo) throw new Error(STORY_BUILDER_PILLOW_MESSAGE)
        return this.renderer.photo(
            this.path,
            this.options(0, undefined, undefined, undefined, '', options)
        )
    }

    private options(
        maxDuration: number,
        font?: string,
        fontSize?: number,
        color?: string,
        link?: string,
        extra: ReferenceStoryBuildOptions = {}
    ): ReferenceStoryBuildOptions {
        return {
            caption: this.caption,
            mentions: this.mentions,
            backgroundPath: this.bgpath,
            ...(maxDuration ? { maxDuration } : {}),
            ...(font ? { font } : {}),
            ...(fontSize ? { fontSize } : {}),
            ...(color ? { color } : {}),
            ...(link ? { link } : {}),
            ...extra
        }
    }
}
