import { IGClient } from '../../../src/index.js'

// Realtime needs a valid session. FBNS registration is opt-in.
const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false, fbns: true }
})

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID!)

    client.on('message', (event) => console.log('message', event))
    client.on('typing', (event) => console.log('typing', event.thread_id))
    client.on('push', (event) => console.log('push', event.collapse_key, event.payload))

    await client.connect()
    await client.realtime.typing(Number(process.env.IG_THREAD_ID ?? 0), true)

    process.once('SIGINT', () => void client.disconnect())
}

void main()
