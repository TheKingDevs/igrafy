import {
    createInMemoryMcpTransports,
    IGClient,
    IgrafyMcpClient,
    IgrafyMcpServer
} from '../../../src/index.js'

async function main(): Promise<void> {
    const igrafy = new IGClient({
        sessionStore: 'memory',
        realtime: { autoConnect: false }
    })
    const transports = createInMemoryMcpTransports()
    const server = new IgrafyMcpServer(igrafy, transports.server)
    const client = new IgrafyMcpClient(transports.client)

    try {
        await client.connect()
        await client.listTools()

        const result = await client.callTool('igrafy_estado')
        console.log('estado MCP', result)
    } finally {
        client.close()
        server.close()
    }
}

void main()
