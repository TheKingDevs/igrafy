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

    await client.connect()
    const resources = await client.listResources()
    const prompts = await client.listPrompts()
    console.log('Recursos:', resources.length, 'prompts:', prompts.length)

    const state = await client.readResource('igrafy://cliente/estado')
    console.log('Estado público:', state)

    await client.close()
    server.close()
}

void main()
