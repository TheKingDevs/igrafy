import { IGClient } from '../../../src/index.js'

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
}

void main()
