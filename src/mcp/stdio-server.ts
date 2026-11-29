import { IGClient } from '../client/IGClient.js'
import { IgrafyMcpServer } from './server.js'
import { createStdioMcpTransport } from './transport.js'

const sessionPath = process.env.IG_SESSION_PATH
const client = new IGClient({
    sessionStore: sessionPath ? 'json' : 'memory',
    ...(sessionPath ? { sessionPath } : {}),
    realtime: { autoConnect: false }
})

// stdout is reserved for JSON-RPC frames; never write logs or credentials here.
const server = new IgrafyMcpServer(client, createStdioMcpTransport())

process.once('SIGINT', () => {
    server.close()
    void client.disconnect()
})
