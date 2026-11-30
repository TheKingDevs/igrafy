import { IGClient, instantMediaId } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID ?? '')
    const photo = process.env.IG_PHOTO_PATH ?? './snap.png'

    const history = await client.instants.history(10)
    const total = Array.isArray(history.edges) ? history.edges.length : 0
    console.log('instants existentes', total)

    const published = await client.instants.send(photo, { audience: 'mutual_followers' })
    const mediaId = instantMediaId(published)
    console.log('instant publicado', published.status, mediaId ?? 'sem id')

    // O Instant permanece visível. Para remover, descomente:
    // if (mediaId) console.log('excluido', await client.instants.delete(mediaId))
}

void main()
