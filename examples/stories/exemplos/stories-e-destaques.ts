import { asArray, asRecord, IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const userId = process.env.IG_USER_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    const perfil = userId ?? client.userId
    if (!perfil) throw new Error('Defina IG_USER_ID ou faça login com uma sessão completa')

    // Stories ativos do perfil.
    const stories = await client.stories.userStories(perfil, 20)
    console.log('Stories ativos:', stories.length)

    // Arquivo de stories: dias e itens.
    const dias = await client.stories.archiveDays(10)
    const arquivados = await client.stories.archiveStories(20)
    console.log('Arquivo:', dias.length, 'dias,', arquivados.length, 'itens')

    // Marcar stories como vistos (escrita).
    const storyPks = stories
        .map((story) => story.pk ?? story.id)
        .filter((pk): pk is string | number => pk !== undefined && pk !== null)
    if (storyPks.length > 0 && process.env.IG_STORY_SEEN === '1') {
        const resposta = await client.stories.seen(storyPks)
        console.log('Marcados como vistos:', resposta.status ?? 'ok')
    }

    // Visualizações e curtidas são úteis apenas para stories próprios.
    const primeiro = storyPks[0]
    if (primeiro !== undefined) {
        const viewers = await client.stories.viewers(primeiro, 20)
        const likers = await client.stories.likers(primeiro, 20)
        console.log('Visualizações/curtidas:', viewers.length, likers.length)
    }

    // Baixar a mídia de um story para uma pasta local.
    const outputDir = process.env.IG_OUTPUT_DIR
    if (outputDir && primeiro !== undefined) {
        const caminho = await client.stories.download(primeiro, outputDir)
        console.log('Story salvo em:', caminho)
    }

    // Destaques (highlights) do perfil.
    const destaques = await client.highlights.userHighlights(perfil, 20)
    console.log('Destaques:', destaques.length)

    const destaque = destaques[0]
    const bruto = destaque?.pk ?? destaque?.id
    const highlightPk = typeof bruto === 'string' || typeof bruto === 'number' ? bruto : undefined
    if (highlightPk !== undefined) {
        const info = await client.highlights.info(highlightPk)
        const itens = asArray(asRecord(info.items))
        console.log('Destaque:', destaque?.title ?? 'sem título', itens.length, 'itens')
    }

    // Criação/edição de destaque: apenas em conta de teste.
    const titulo = process.env.IG_HIGHLIGHT_TITLE
    if (titulo && storyPks.length > 0 && process.env.IG_HIGHLIGHT_ACTION === 'create') {
        const criado = await client.highlights.create(titulo, storyPks.slice(0, 3))
        console.log('Destaque criado:', criado.status ?? 'ok')
    }
}

void main()
