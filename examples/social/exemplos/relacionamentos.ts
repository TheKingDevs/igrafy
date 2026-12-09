import { asRecord, IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const username = process.env.IG_USERNAME
    if (!sessionId || !username) {
        throw new Error('Defina IG_SESSION_ID e IG_USERNAME antes de executar')
    }

    await client.loginBySessionId(sessionId)

    const encontrados = await client.users.search(username, 5)
    const alvo = encontrados[0]
    const bruto = alvo?.pk ?? asRecord(alvo?.user).pk
    const userId = typeof bruto === 'string' || typeof bruto === 'number' ? bruto : undefined
    if (userId === undefined) {
        console.log('Nenhum usuário encontrado para o username informado')
        return
    }

    // Perfil e estado atual do relacionamento (seguindo, seguido de volta, bloqueado).
    const info = await client.users.infoByUsername(username)
    const amizade = await client.users.friendship(userId)
    const perfil = asRecord(info.user ?? info)
    console.log('Perfil:', perfil.username, perfil.full_name)
    console.log('Seguindo:', amizade.following, 'Seguidor:', amizade.followed_by)

    // Listas paginadas; `amount` limita quantos itens são coletados.
    const seguidores = await client.users.followers(userId, 20)
    const seguindo = await client.users.following(userId, 20)
    console.log('Seguidores/seguindo:', seguidores.length, seguindo.length)

    // Ações de escrita: execute apenas em conta de teste.
    const acao = process.env.IG_RELATIONSHIP_ACTION
    if (acao === 'follow') console.log('Follow:', await client.users.follow(userId))
    if (acao === 'unfollow') console.log('Unfollow:', await client.users.unfollow(userId))
    if (acao === 'mute-posts') console.log('Mudo posts:', await client.users.mutePosts(userId))
    if (acao === 'mute-stories')
        console.log('Mudo stories:', await client.users.muteStories(userId))
    if (acao === 'close-friend')
        console.log('Amigo próximo:', await client.users.closeFriend(userId, true))
    if (acao === 'block') console.log('Bloqueio:', await client.users.block(userId))
    if (acao === 'unblock') console.log('Desbloqueio:', await client.users.unblock(userId))

    // Pedidos de seguidores pendentes e ações em lote.
    const pedidos = await client.users.followRequests(10)
    console.log('Pedidos pendentes:', pedidos.length)

    // Sugestões e perfis relacionados.
    const sugestoes = await client.users.suggested(userId)
    const relacionados = await client.users.relatedProfiles(userId)
    console.log('Sugestões/relacionados:', sugestoes.length, relacionados.length)

    // Contas vinculadas ao perfil autenticado.
    const familia = await client.relationships.accountFamily()
    const destaques = await client.relationships.featuredAccounts()
    console.log('Família/destaques:', Object.keys(familia).length, Object.keys(destaques).length)
}

void main()
