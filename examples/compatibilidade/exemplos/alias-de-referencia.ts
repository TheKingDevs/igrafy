import { IGClient, ReferenceClient } from '../../../src/index.js'

// The facade keeps reference-style camelCase names over the typed client.
const client = new IGClient({
    sessionStore: 'memory',
    realtime: { autoConnect: false }
})
const ref = new ReferenceClient(client)

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const username = process.env.IG_TARGET_USER
    if (!sessionId || !username) {
        throw new Error('Defina IG_SESSION_ID e IG_TARGET_USER antes de executar este exemplo')
    }

    await client.loginBySessionId(sessionId)

    // Equivalent to `user_info_by_username` in the reference client.
    const profile = await ref.userInfoByUsername(username)

    // Notification kinds are injected by the facade; only the value is passed.
    await ref.notificationLikes('off')

    console.log(profile)
}

void main()
