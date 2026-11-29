import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IGClient } from '../../client/IGClient.js'
import { IgrafyMcpClient } from '../client.js'
import { IgrafyMcpServer } from '../server.js'
import { createIgrafyMcpTools } from '../tools.js'
import { createInMemoryMcpTransports } from '../transport.js'
import type { McpMessage, McpTool } from '../types.js'

const makeIgClient = (): IGClient =>
    new IGClient({
        sessionStore: 'memory',
        fetchImpl: async () => new Response('{}'),
        realtime: { autoConnect: false }
    })

const failingTool: McpTool = {
    definition: {
        name: 'igrafy_falha',
        title: 'Falha controlada',
        description: 'Lança um erro com identificador longo para validar redação.',
        inputSchema: { type: 'object', properties: {}, required: [] }
    },
    execute: async () => {
        throw new Error('falha abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')
    }
}

const makeHarness = (tools?: readonly McpTool[]) => {
    const transports = createInMemoryMcpTransports()
    const igrafy = makeIgClient()
    const server = new IgrafyMcpServer(igrafy, transports.server, { tools })
    const client = new IgrafyMcpClient(transports.client)
    return {
        igrafy,
        server,
        client,
        clientTransport: transports.client,
        close: () => {
            client.close()
            server.close()
        }
    }
}

const contentText = (result: unknown): { text: string; isError: boolean } => {
    assert.ok(result && typeof result === 'object')
    const record = result as {
        readonly content?: unknown
        readonly isError?: unknown
    }
    assert.ok(Array.isArray(record.content))
    const first = record.content[0] as { readonly text?: unknown } | undefined
    assert.equal(typeof first?.text, 'string')
    return { text: String(first?.text), isError: record.isError === true }
}

describe('IgrafyMcpServer', () => {
    it('negotiates initialize and exposes non-sensitive client state', async () => {
        const { client, server, close } = makeHarness()
        try {
            const info = await client.connect()
            assert.equal(info.protocolVersion, '2025-06-18')
            assert.ok(info.serverInfo && typeof info.serverInfo === 'object')
            assert.equal(server.isInitialized, true)

            const result = await client.callTool('igrafy_estado')
            const parsed = contentText(result)
            assert.equal(parsed.isError, false)
            const state = JSON.parse(parsed.text) as Record<string, unknown>
            assert.equal(state.state, 'logged_out')
            assert.ok(!('sessionId' in state))
            assert.ok(!('csrfToken' in state))
        } finally {
            close()
        }
    })

    it('lists tools, resources and prompts built on existing IGClient coordinators', async () => {
        const { client, close } = makeHarness()
        try {
            await client.connect()

            const tools = await client.listTools()
            assert.ok(Array.isArray(tools.tools))
            const names = (tools.tools as Array<{ name: string }>).map((tool) => tool.name)
            assert.deepEqual(names, [
                'igrafy_enviar_texto',
                'igrafy_listar_threads',
                'igrafy_perfil',
                'igrafy_estado',
                'igrafy_entrar_com_sessao'
            ])

            const resources = await client.listResources()
            assert.ok(Array.isArray(resources.resources))
            const resource = (resources.resources as Array<{ uri: string }>)[0]
            assert.equal(resource?.uri, 'igrafy://cliente/estado')

            const read = await client.readResource('igrafy://cliente/estado')
            assert.ok(Array.isArray(read.contents))
            const contents = read.contents as Array<{ text: string; mimeType: string }>
            assert.equal(contents[0]?.mimeType, 'application/json')
            assert.equal(
                (JSON.parse(contents[0]?.text ?? '{}') as Record<string, unknown>).state,
                'logged_out'
            )

            const prompts = await client.listPrompts()
            assert.ok(Array.isArray(prompts.prompts))
            const rendered = await client.getPrompt('igrafy_enviar_mensagem', {
                threadId: '123',
                text: 'ola'
            })
            assert.ok(Array.isArray(rendered.messages))
            const message = (rendered.messages as Array<{ content: { text: string } }>)[0]
            assert.match(message?.content.text ?? '', /123/)
        } finally {
            close()
        }
    })

    it('rejects invalid arguments and unknown methods with JSON-RPC errors', async () => {
        const { client, clientTransport, close } = makeHarness()
        try {
            await client.connect()
            await assert.rejects(
                () => client.callTool('igrafy_enviar_texto', {}),
                /MCP -32602: Missing required argument: text/
            )

            const response = new Promise<McpMessage>((resolve) => {
                clientTransport.onMessage(resolve)
            })
            await clientTransport.send({ jsonrpc: '2.0', id: 99, method: 'igrafy/desconhecido' })
            const message = await response
            assert.ok('error' in message)
            assert.equal(message.error.code, -32601)
        } finally {
            close()
        }
    })

    it('returns tool execution failures as sanitized MCP tool results', async () => {
        const { client, close } = makeHarness([
            ...createIgrafyMcpTools(makeIgClient()),
            failingTool
        ])
        try {
            await client.connect()
            const result = await client.callTool('igrafy_falha')
            const parsed = contentText(result)
            assert.equal(parsed.isError, true)
            assert.ok(parsed.text.includes('[redacted]'))
            assert.ok(!parsed.text.includes('abcdefghijklmnopqrstuvwxyz'))
        } finally {
            close()
        }
    })
})
