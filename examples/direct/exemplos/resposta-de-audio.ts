import { IGClient, type IGMessage } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID!)

    const threadId = Number(process.env.IG_THREAD_ID ?? 0)
    const [message] = await client.threads.messages(threadId, 5)

    // Reuse a real IGMessage so client_context is preserved in the swipe reply.
    if (message) {
        await client.sendReply({ threadId }, message as IGMessage, 'Resposta encadeada')
    }

    await client.sendAudioFromFile({ threadId }, './voz.m4a', {
        fileName: 'voz.m4a',
        mimetype: 'audio/mp4'
    })

    await client.sendAudioFromURL({ threadId }, 'https://example.com/voz.mp3')
}

void main()
