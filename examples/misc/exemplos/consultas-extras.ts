import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Typeahead de busca e perfil compacto via GraphQL web.
    const termo = process.env.IG_QUERY ?? 'igrafy'
    const typeahead = await client.misc.typeahead(termo, 10)
    console.log('Typeahead:', typeahead.length)

    const userId = process.env.IG_USER_ID
    if (userId) {
        const perfil = await client.misc.userShortGql(userId)
        console.log('Perfil compacto:', perfil.username ?? '(sem username)')

        const lugar = await client.misc.locationBuild(userId)
        console.log('Localidade:', lugar.name ?? '(não resolvida)')
    }

    // Estado do feed e lembranças.
    console.log('Existe feed novo:', await client.misc.newFeedExist())
    console.log('Lembranças:', Object.keys(await client.misc.memoriesPog()).length, 'chaves')

    // Dica de região do realtime e categorias de áudio em alta.
    const regiao = await client.misc.realtimeRegionHint()
    const categorias = await client.misc.topAudioTrendsEligibleCategories()
    console.log(
        'Região:',
        Object.keys(regiao).length,
        'categorias:',
        Object.keys(categorias).length
    )

    // Link de compartilhamento: extrai tipo e PK sem chamar a API.
    const url = process.env.IG_SHARE_URL
    if (url) {
        const dados = client.posts.shareInfoByUrl(url)
        console.log('Share:', dados.type, dados.pk)
    }

    // Marcar a tray de Direct como vista.
    const tray = await client.misc.updateInboxTrayLastSeen()
    console.log('Tray atualizada:', tray.status ?? 'ok')
}

void main()
