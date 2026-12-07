import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const shortcode = process.env.IG_SHORTCODE
    if (!sessionId || !shortcode) {
        throw new Error('Defina IG_SESSION_ID e IG_SHORTCODE antes de executar')
    }

    await client.loginBySessionId(sessionId)

    // Shortcodes e PKs são conversíveis nos dois sentidos.
    const mediaPk = client.posts.pkFromCode(shortcode)
    console.log('PK do post:', mediaPk)
    console.log('Shortcode de volta:', client.posts.codeFromPk(mediaPk))

    const post = await client.posts.info(mediaPk)
    console.log('Post:', post.code, 'tipo:', post.media_type)

    // oEmbed não exige que o post seja seu.
    const embed = await client.posts.oembed(`https://www.instagram.com/p/${shortcode}/`)
    console.log('oEmbed:', Object.keys(embed).length, 'campos')

    // Curtidas paginadas do post.
    const curtidas = await client.posts.likers(mediaPk, 20)
    console.log('Curtidas:', curtidas.length)

    // Feed de um perfil: posts, vídeos, clipes e marcações.
    const userId = process.env.IG_USER_ID
    if (userId) {
        const [posts, videos, clips, marcacoes] = await Promise.all([
            client.posts.userMedias(userId, 12),
            client.posts.userVideos(userId, 12),
            client.posts.userClips(userId, 12),
            client.posts.usertagMedias(userId, 12)
        ])
        console.log('Perfil:', posts.length, videos.length, clips.length, marcacoes.length)
        console.log('Posts arquivados:', (await client.posts.archiveFeed(10)).length)
    }

    // Abas de Reels do usuário autenticado.
    console.log('Reels timeline:', (await client.posts.timelineReels(10)).length)
    console.log('Reels explorar:', (await client.posts.exploreReels(10)).length)

    // Escritas: execute apenas em conta de teste e com consentimento.
    const acao = process.env.IG_POST_ACTION
    if (acao === 'like') console.log('Curtir:', await client.posts.like(mediaPk))
    if (acao === 'unlike') console.log('Descurtir:', await client.posts.unlike(mediaPk))
    if (acao === 'save') console.log('Salvar:', await client.posts.save(mediaPk))
    if (acao === 'unsave') console.log('Remover dos salvos:', await client.posts.unsave(mediaPk))
    if (acao === 'archive') console.log('Arquivar:', await client.posts.archive(mediaPk))
    if (acao === 'unarchive') console.log('Desarquivar:', await client.posts.unarchive(mediaPk))
    if (acao === 'seen') console.log('Marcar visto:', await client.posts.seen([mediaPk]))
}

void main()
