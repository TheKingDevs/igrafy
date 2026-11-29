import { IGClient } from '../../../src/index.js'

// Restore a session from disk and avoid opening a realtime socket in this example.
const client = new IGClient({
    sessionPath: './sessao.json',
    locale: 'pt_BR',
    country: 'BR',
    countryCode: 55,
    realtime: { autoConnect: false }
})

const sessionId = process.env.IG_SESSION_ID
const threadId = Number(process.env.IG_THREAD_ID ?? 0)

async function main(): Promise<void> {
    if (!sessionId || !threadId) {
        throw new Error('Defina IG_SESSION_ID e IG_THREAD_ID antes de executar este exemplo')
    }

    await client.loginBySessionId(sessionId)
    const result = await client.sendText({ threadId }, 'Mensagem enviada pelo igrafy')
    console.log(result.id, result.threadId, result.status)
}

void main()
