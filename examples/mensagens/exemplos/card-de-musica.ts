import { IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID ?? '')
    const threadId = process.env.IG_THREAD_ID ?? ''

    const tracks = await client.notes.directMusicTracks()
    const track = tracks[0]
    if (!track) throw new Error('Nenhuma faixa disponível para o card de música')

    const sent = await client.sendMusicCard({ threadId }, track, {
        startTimeMs: 0,
        durationMs: 30000
    })
    console.log('card de música enviado', sent.status, sent.id)
}

void main()
