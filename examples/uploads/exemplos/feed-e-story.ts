import { createFfmpegCliRenderer, createNodeStoryRenderer, IGClient } from '../../../src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const photo = process.env.IG_PHOTO_PATH
    if (!sessionId || !photo) {
        throw new Error('Defina IG_SESSION_ID e IG_PHOTO_PATH antes de executar')
    }
    await client.loginBySessionId(sessionId)

    // Feed: o arquivo é lido localmente e enviado em partes pelo rupload.
    const feed = await client.mediaUpload.photoUpload(photo, { caption: 'Foto pelo igrafy' })
    console.log('Upload:', feed.status ?? 'concluído')

    // Story: SVG gerado localmente, sem dependências nem chamada a ffmpeg.
    const renderer = createNodeStoryRenderer()
    const story = await renderer.photo?.(photo, {
        caption: 'Story pelo igrafy',
        color: '#ffffff',
        fontSize: 64
    })
    console.log('Story SVG:', story?.path ?? 'renderer indisponível')

    // Quando ffmpeg está disponível, a extração real de quadros passa a ser opcional.
    const ffmpeg = createFfmpegCliRenderer()
    console.log('Renderizador com ffmpeg:', typeof ffmpeg.generateThumbnail === 'function')
}

void main()
