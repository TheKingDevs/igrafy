import { IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID ?? '')
    const threadId = process.env.IG_THREAD_ID ?? ''

    const tracks = await client.notes.directMusicTracks()
    const track = tracks[0]
    if (!track) throw new Error('Nenhuma faixa disponível para o card de música')

    // Card solicitado: Stickers → Música (generic_xma / music_sticker)
    const sticker = await client.sendMusicSticker({ threadId }, track)
    console.log('sticker de música enviado', sticker.status, sticker.id)

    // Card nativo do Reels (mantido; sendMusicCard é alias compatível)
    const reelsCard = await client.sendReelsAudioCard({ threadId }, track)
    console.log('card de áudio do reels enviado', reelsCard.status, reelsCard.id)
}

void main()
