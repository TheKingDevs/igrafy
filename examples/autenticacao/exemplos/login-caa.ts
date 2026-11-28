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
        throw new Error('Set IG_TEST_USER and IG_TEST_PASS before running this example')
    }

    // Registers the device, reads the account access context and the attestation nonce.
    const prepared = await client.authFlow.caaLoginPrepare(username)
    if (!prepared) throw new Error('CAA preflight did not return a session context')

    // Encrypts the password with the server key and submits the CAA login request.
    const result = await client.authFlow.caaLoginSendRequest(username, { password })
    console.log('CAA result keys:', Object.keys(result).sort().join(', '))
}

void main()
