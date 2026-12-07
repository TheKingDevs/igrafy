import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const foto = process.env.IG_PHOTO_PATH
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Buscar uma faixa no catálogo de músicas.
    const consulta = process.env.IG_MUSIC_QUERY ?? 'lofi'
    const faixas = await client.discovery.musicSearch(consulta)
    console.log('Faixas encontradas:', faixas.length)

    // Explorar o catálogo sem publicar nada.
    const trend = await client.discovery.musicTrending()
    const browser = await client.discovery.musicInFeedAudioBrowser()
    console.log('Trending/browser:', Object.keys(trend).length, Object.keys(browser).length)

    const faixa = faixas[0]
    if (faixa) {
        const id = faixa.id ?? faixa.audio_asset_id
        if (id !== undefined && id !== null) {
            const info = await client.discovery.trackInfo(String(id))
            console.log('Faixa:', info.title ?? info.track_name ?? '(sem título)')
        }
    }

    // Upload com música: exige foto e faixa. Só publica com IG_MUSIC_ACTION=feed.
    if (!foto || !faixa) {
        console.log('Defina IG_PHOTO_PATH e uma faixa para testar upload com música')
        return
    }

    const acao = process.env.IG_MUSIC_ACTION
    if (acao === 'feed') {
        // A faixa vem de musicSearch(); não é preciso montar o metadata manualmente.
        const resultado = await client.musicUpload.photoUploadWithMusic(foto, faixa, {
            caption: process.env.IG_CAPTION ?? 'Foto com música pelo igrafy',
            musicVolume: 0.8
        })
        console.log('Upload com música:', resultado.status ?? 'concluído')
    } else if (acao === 'story') {
        const resultado = await client.musicUpload.photoUploadToStoryWithMusic(foto, faixa, {
            musicVolume: 0.8
        })
        console.log('Story com música:', resultado.status ?? 'concluído')
    } else {
        console.log('Prévia: photoUploadWithMusic() e photoUploadToStoryWithMusic()')
    }
}

void main()
