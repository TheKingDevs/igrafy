import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Coleções do usuário autenticado (salvos, auto-coleções e coleções manuais).
    const colecoes = await client.collections.list()
    console.log('Coleções:', colecoes.length)
    for (const colecao of colecoes) {
        const nome = colecao.name ?? colecao.collection_name ?? '(sem nome)'
        const pk = colecao.collection_id ?? colecao.pk ?? colecao.id
        console.log('-', nome, pk ?? '')
    }

    // Resolver uma coleção pelo nome e listar suas mídias.
    const nome = process.env.IG_COLLECTION_NAME
    if (nome) {
        const pk = await client.collections.pkByName(nome)
        if (pk) {
            const midias = await client.collections.medias(pk, 20)
            console.log('Mídias da coleção:', midias.length)
        } else {
            console.log('Coleção não encontrada:', nome)
        }
    }

    // Atalho para a coleção especial "liked".
    const curtidas = await client.collections.liked(20)
    console.log('Posts curtidos:', curtidas.length)

    // Alternativa: buscar mídias pelo nome sem resolver o PK manualmente.
    const porNome = process.env.IG_COLLECTION_NAME
    if (porNome) {
        const viaMisc = await client.misc.collectionMediasByName(porNome, 20)
        console.log('Mídias (misc):', viaMisc.length)
    }
}

void main()
