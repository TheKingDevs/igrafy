import { IGClient } from '../../../src/index.js'

// SQLite is feature-detected; JSON is used automatically on older Node runtimes.
const client = new IGClient({
    sessionStore: 'sqlite',
    sessionPath: './sessao.db',
    locale: 'pt_BR',
    country: 'BR',
    countryCode: 55,
    realtime: {
        fbns: true,
        autoReconnect: true,
        maxReconnectAttempts: 5,
        reconnectDelayMs: 1000,
        reconnectBackoff: 2,
        reconnectJitter: 0.2,
        reconnectMaxDelayMs: 30_000
    }
})

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID!)

    client.on('connection', (event) => console.log('conexão', event.status, event.reason))
    client.on('reconnecting', (event) => console.log('reconectando', event.attempt))
    client.on('reconnected', (event) => console.log('reconectado', event.attempt))
    client.on('disconnected', (event) => console.log('desconectado', event.reason))

    await client.connect()

    // Settings can be exported, edited and restored without another login.
    const configuracoes = client.exportSettings()
    await client.importSettings(configuracoes)

    process.once('SIGINT', () => void client.disconnect())
}

void main()
