import {
    createNodeStoryRenderer,
    createNodeVideoRenderer,
    decodePng,
    encodePng,
    parseMp4CoverArt,
    readVideoCoverArt,
    renderPngPoster,
    resolveThumbnailPath
} from '../../../src/index.js'

async function main(): Promise<void> {
    const poster = renderPngPoster(320, 568, { text: 'IGRAFY', color: '#ffffff' })
    console.log('Pôster PNG:', decodePng(poster).width, 'x', decodePng(poster).height)

    const pixels = new Uint8Array([255, 0, 0, 255])
    console.log('PNG 1x1:', encodePng(1, 1, pixels).length, 'bytes')

    const video = process.env.IG_VIDEO_PATH
    if (video) {
        const cover = await readVideoCoverArt(video)
        console.log('Capa MP4:', cover?.mimeType ?? 'ausente')
        console.log('Thumbnail:', resolveThumbnailPath(`${video}.jpg`, 'image/png'))
        const renderer = createNodeVideoRenderer()
        console.log('Renderer MP4:', typeof renderer.readMetadata === 'function')
    }

    const story = createNodeStoryRenderer()
    console.log('Story renderer:', typeof story.buildMain === 'function')
    console.log('Parser de capa:', typeof parseMp4CoverArt === 'function')
}

void main()
