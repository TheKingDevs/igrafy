import { IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID ?? '')

    const text = await client.notes.create('[igrafy] nota de texto', 0)
    console.log('nota de texto', text.status ?? 'ok', String(text.id ?? ''))

    const closeFriends = await client.notes.create('[igrafy] nota para amigos proximos', 1)
    console.log(
        'nota para amigos proximos',
        closeFriends.status ?? 'ok',
        String(closeFriends.id ?? '')
    )

    const tracks = await client.notes.musicTracks()
    if (tracks.length > 0) {
        const music = await client.notes.createMusic(tracks[0], {
            text: '[igrafy] nota com musica',
            audience: 0
        })
        console.log('nota musical', String(music.id ?? ''))
    }

    const notes = await client.notes.list()
    console.log('notas listadas', notes.length)
}

void main()
