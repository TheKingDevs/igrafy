import { IGClient } from '../../../src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')
    await client.loginBySessionId(sessionId)

    // Consulta web com LSD automaticamente reaproveitado dos cookies da sessão.
    const result = await client.graphql.wwwRequest('ProfileHoverCardQuery', {
        user_id: process.env.IG_USER_ID ?? client.userId
    })
    console.log('Chaves da resposta:', Object.keys(result).sort().join(', '))
}

void main()
