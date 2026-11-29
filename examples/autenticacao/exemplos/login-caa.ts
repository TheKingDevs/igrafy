import { IGClient } from '../../../src/index.js'

// The CAA coordinator exposes each step of the reference login flow with TSDoc.
const client = new IGClient({
    sessionStore: 'memory',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const username = process.env.IG_TEST_USER
    const password = process.env.IG_TEST_PASS
    if (!username || !password) {
        throw new Error('Defina IG_TEST_USER e IG_TEST_PASS antes de executar este exemplo')
    }

    // Registers the device, reads the account access context and the attestation nonce.
    const prepared = await client.authFlow.caaLoginPrepare(username)
    if (!prepared) throw new Error('O preflight CAA não retornou um contexto de sessão')

    // Encrypts the password with the server key and submits the CAA login request.
    const result = await client.authFlow.caaLoginSendRequest(username, { password })
    console.log('Chaves do resultado CAA:', Object.keys(result).sort().join(', '))
}

void main()
