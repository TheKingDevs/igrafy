import { IGClient } from '../../../src/index.js'

const client = new IGClient({
    sessionStore: 'memory',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const username = process.env.IG_TEST_USER
    const password = process.env.IG_TEST_PASS
    const code = process.env.IG_2FA_CODE
    if (!username || !password || !code) {
        throw new Error('Defina IG_TEST_USER, IG_TEST_PASS e IG_2FA_CODE antes de executar')
    }

    // O terceiro argumento é o código TOTP; nunca o registre em logs.
    const result = await client.login(username, password, code)
    console.log('Autenticado:', Boolean(result.userId), client.state)
}

void main()
