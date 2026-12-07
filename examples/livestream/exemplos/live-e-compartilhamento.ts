import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Consultar uma transmissão existente não exige iniciar nada.
    const broadcastId = process.env.IG_BROADCAST_ID
    if (broadcastId) {
        const info = await client.mediaExtras.livestreamInfo(broadcastId)
        const comentarios = await client.mediaExtras.livestreamComments(broadcastId, 20)
        const espectadores = await client.mediaExtras.livestreamViewers(broadcastId)
        console.log('Live:', info.status ?? 'sem status')
        console.log('Comentários/espectadores:', comentarios.length, espectadores.length)
    }

    // Criar uma live é uma escrita: só faça com IG_LIVE_ACTION=create.
    if (process.env.IG_LIVE_ACTION !== 'create') {
        console.log('Prévia: createLivestream(), startLivestream(), endLivestream()')
        return
    }

    const titulo = process.env.IG_LIVE_TITLE ?? 'Live pelo igrafy'
    const criada = await client.mediaExtras.createLivestream(titulo)
    const novoId = criada.broadcast_id
    if (typeof novoId !== 'string' && typeof novoId !== 'number') {
        console.log('Live criada sem broadcast_id:', Object.keys(criada).length, 'campos')
        return
    }

    console.log('broadcast_id:', novoId)
    console.log('servidor RTMP:', criada.stream_server ?? '(não retornado)')
    // Nunca imprima `stream_key` em logs compartilhados.

    const iniciar = process.env.IG_LIVE_START === '1'
    if (iniciar) {
        console.log('Iniciar:', await client.mediaExtras.startLivestream(novoId))
        const encerrar = process.env.IG_LIVE_END === '1'
        if (encerrar) {
            console.log('Encerrar:', await client.mediaExtras.endLivestream(novoId))
        }
    }
}

void main()
