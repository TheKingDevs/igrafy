import { FileSessionStore, IGClient, MemorySessionStore } from '../../../src/index.js'

async function main(): Promise<void> {
    const memory = new MemorySessionStore()
    const file = new FileSessionStore('./sessao.json')
    console.log('Stores disponíveis:', memory.constructor.name, file.constructor.name)

    // O cliente escolhe automaticamente o store quando `sessionPath` é informado.
    const client = new IGClient({
        sessionPath: './sessao.json',
        realtime: { autoConnect: false }
    })
    await client.init()
    console.log('Estado inicial:', client.state)
}

void main()
