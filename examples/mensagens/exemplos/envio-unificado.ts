import { IGClient, validateSendOptions } from '../../../src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const threadId = Number(process.env.IG_THREAD_ID ?? 0)
    if (!sessionId || !threadId) {
        throw new Error('Defina IG_SESSION_ID e IG_THREAD_ID antes de executar')
    }
    await client.loginBySessionId(sessionId)

    // `send()` aceita texto, resposta, reação, mídia e revogação em uma única API.
    validateSendOptions({ maxAttempts: 2, retryDelayMs: 300 })
    const text = await client.send({ threadId }, { type: 'text', text: 'Olá pelo igrafy' })
    const reply = await client.send(
        { threadId },
        { type: 'reply', text: 'Em resposta', quote: text.id }
    )
    console.log('Mensagens:', text.status, reply.status)
}

void main()
