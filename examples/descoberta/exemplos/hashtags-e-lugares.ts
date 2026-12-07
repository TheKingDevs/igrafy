import { asRecord, IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const termo = process.env.IG_QUERY ?? 'igrafy'
    const hashtag = process.env.IG_HASHTAG ?? 'typescript'
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Busca ampla: usuários, hashtags, músicas e o topsearch público.
    const usuarios = await client.discovery.searchUsers(termo)
    const hashtags = await client.discovery.searchHashtags(termo)
    const musicas = await client.discovery.searchMusic(termo)
    const topo = await client.discovery.topSearch(termo)
    console.log(
        'Busca:',
        usuarios.length,
        hashtags.length,
        musicas.length,
        Object.keys(topo).length
    )

    // Hashtags: metadados, abas e feed paginado.
    const info = await client.discovery.hashtagInfo(hashtag)
    const recentes = await client.discovery.hashtagMediasRecent(hashtag, 12)
    const populares = await client.discovery.hashtagMediasTop(hashtag, 12)
    const reels = await client.discovery.hashtagMediasReels(hashtag, 12)
    console.log('Hashtag:', info.name, recentes.length, populares.length, reels.length)

    // Seguir/parar de seguir hashtag (escrita).
    if (process.env.IG_HASHTAG_FOLLOW === '1') {
        console.log('Seguindo hashtag:', await client.discovery.hashtagFollow(hashtag))
    }
    const seguidas = await client.discovery.hashtagFollowing(10)
    console.log('Hashtags seguidas:', seguidas.length)

    // Lugares: busca por nome, metadados e mídias.
    const lugares = await client.discovery.locationSearchName('São Paulo')
    const lugar = lugares[0]
    const bruto = lugar?.pk ?? asRecord(lugar?.location).pk
    const locationPk = typeof bruto === 'string' || typeof bruto === 'number' ? bruto : undefined
    if (locationPk !== undefined) {
        const detalhes = await client.discovery.locationInfo(locationPk)
        const midias = await client.discovery.locationMediasTop(locationPk, 12)
        console.log('Lugar:', detalhes.name, midias.length)
    }

    // Busca por coordenadas e exploração.
    const proximos = await client.discovery.locationSearch(-23.55, -46.63)
    const explorar = await client.discovery.explore()
    console.log('Próximos/explorar:', proximos.length, Object.keys(explorar).length)

    // Catálogo de músicas para cards do Direct e uploads com áudio.
    const trend = await client.discovery.musicTrending()
    const faixas = await client.discovery.musicSearch(termo)
    console.log('Música:', Object.keys(trend).length, faixas.length)
}

void main()
