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
    const mediaPk = client.posts.pkFromCode(shortcode)

    // Comentários de primeiro nível, paginados.
    const comentarios = await client.comments.list(mediaPk, 20)
    console.log('Comentários:', comentarios.length)

    const primeiro = comentarios[0]
    const bruto = primeiro?.pk ?? primeiro?.id
    const commentPk = typeof bruto === 'string' || typeof bruto === 'number' ? bruto : undefined
    if (commentPk !== undefined) {
        // Respostas de um comentário específico.
        const respostas = await client.comments.replies(mediaPk, commentPk, 10)
        console.log('Respostas:', respostas.length)

        // Quem curtiu o comentário.
        const curtidas = await client.comments.likers(commentPk, 10)
        console.log('Curtidas no comentário:', curtidas.length)
    }

    // Metadados de vários comentários de uma vez.
    const ids = comentarios
        .map((item) => item.pk ?? item.id)
        .filter((id): id is string | number => id !== undefined && id !== null)
        .slice(0, 5)
    if (ids.length > 0) {
        const infos = await client.comments.commentInfos(ids)
        console.log('Infos:', Object.keys(infos).length)
    }

    // Filtro local de texto ofensivo antes de publicar (não publica nada).
    const texto = process.env.IG_COMMENT_TEXT
    if (texto) {
        const checagem = await client.comments.checkOffensive(mediaPk, texto)
        console.log('Checagem ofensiva:', checagem.status ?? 'sem status')
    }

    // Escrita: só execute com uma conta de teste e texto próprio.
    const publicar = process.env.IG_COMMENT_TEXT
    if (publicar && process.env.IG_COMMENT_ACTION === 'add') {
        const novo = await client.comments.add(mediaPk, publicar)
        console.log('Comentário criado:', novo.pk ?? novo.id ?? 'ok')
    }
}

void main()
