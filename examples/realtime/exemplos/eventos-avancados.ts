import { IGClient } from '../../../src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: {
        autoConnect: false,
        fbns: true,
        autoReconnect: true,
        maxReconnectAttempts: 5,
        reconnectDelayMs: 1000,
        reconnectBackoff: 2,
        reconnectMaxDelayMs: 30000
    }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const threadId = Number(process.env.IG_THREAD_ID ?? 0)
    if (!sessionId || !threadId) {
        throw new Error('Defina IG_SESSION_ID e IG_THREAD_ID antes de executar')
    }
    await client.loginBySessionId(sessionId)

    // Registre apenas metadados; nunca registre corpos de mensagem ou payloads de push.
    client.on('message', () => console.log('mensagem recebida'))
    client.on('reconnecting', () => console.log('reconectando MQTT'))
    client.on('reconnected', () => console.log('MQTT restabelecido'))

    await client.connect()
    console.log('MQTT ativo:', client.realtime.connected)
    await client.markOnline()
    await client.realtime.typing(threadId, true)

    process.once('SIGINT', () => void client.disconnect())
}

void main()
