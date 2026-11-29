import { createStdioMcpTransport, IGClient, IgrafyMcpServer } from '../../../src/index.js'

// A sessão vem do ambiente; nenhum sessionid ou token fica no código.
const sessionId = process.env.IG_SESSION_ID
if (!sessionId) {
    throw new Error('Defina IG_SESSION_ID antes de iniciar o servidor MCP')
}

const client = new IGClient({
    sessionStore: 'json',
    sessionPath: process.env.IG_SESSION_PATH ?? './sessao.json',
    realtime: { autoConnect: false }
})

async function main(authSessionId: string): Promise<void> {
    await client.loginBySessionId(authSessionId)

    const transport = createStdioMcpTransport()
    const server = new IgrafyMcpServer(client, transport)

    process.once('SIGINT', () => {
        server.close()
        void client.disconnect()
    })
}

void main(sessionId)
