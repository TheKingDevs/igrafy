import type { IGClient } from '../client/IGClient.js'
import type { IGRecipient } from '../domain/types/message.js'
import type { McpJsonObject, McpTool } from './types.js'

const stringValue = (args: McpJsonObject, key: string): string => {
    const value = args[key]
    return typeof value === 'string' ? value : ''
}

const numberValue = (args: McpJsonObject, key: string): number | undefined => {
    const value = args[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
        return Number(value)
    }
    return undefined
}

const recipientFrom = (args: McpJsonObject): IGRecipient => {
    const threadId = numberValue(args, 'threadId') ?? stringValue(args, 'threadId')
    const userId = numberValue(args, 'userId') ?? stringValue(args, 'userId')
    if (threadId !== undefined && threadId !== '') return { threadId }
    if (userId !== undefined && userId !== '') return { userId }
    throw new Error('Provide threadId or userId')
}

/** Build MCP tools that delegate every operation to the typed IGClient API. */
export const createIgrafyMcpTools = (client: IGClient): readonly McpTool[] => [
    /** Envia texto para uma thread ou usuário, com chave de idempotência opcional. */
    {
        definition: {
            name: 'igrafy_enviar_texto',
            title: 'Enviar texto no Direct',
            description: 'Envia uma mensagem de texto para uma thread ou usuário.',
            inputSchema: {
                type: 'object',
                properties: {
                    threadId: { type: 'string', description: 'ID da thread de destino.' },
                    userId: { type: 'string', description: 'ID do usuário de destino.' },
                    text: { type: 'string', description: 'Texto da mensagem.' },
                    clientContext: {
                        type: 'string',
                        description: 'Chave de idempotência opcional.'
                    }
                },
                required: ['text']
            }
        },
        execute: async (args) => {
            const text = stringValue(args, 'text')
            const options = stringValue(args, 'clientContext')
                ? { clientContext: stringValue(args, 'clientContext') }
                : {}
            return client.sendText(recipientFrom(args), text, options)
        }
    },
    /** Lista as conversas recentes do Direct com limite configurável. */
    {
        definition: {
            name: 'igrafy_listar_threads',
            title: 'Listar threads',
            description: 'Lista as conversas mais recentes do Direct.',
            inputSchema: {
                type: 'object',
                properties: {
                    limit: { type: 'integer', description: 'Quantidade máxima (padrão 20).' }
                },
                required: []
            }
        },
        execute: async (args) => client.threads.threads(numberValue(args, 'limit') ?? 20)
    },
    /** Consulta um perfil por username ou retorna os dados da conta autenticada. */
    {
        definition: {
            name: 'igrafy_perfil',
            title: 'Consultar perfil',
            description: 'Consulta um perfil por username ou a conta autenticada.',
            inputSchema: {
                type: 'object',
                properties: {
                    username: { type: 'string', description: 'Username opcional.' }
                },
                required: []
            }
        },
        execute: async (args) => {
            const username = stringValue(args, 'username')
            return username ? client.users.infoByUsername(username) : client.account.info()
        }
    },
    /** Expõe apenas estado público do cliente, sem cookies, tokens ou sessionid. */
    {
        definition: {
            name: 'igrafy_estado',
            title: 'Estado do cliente',
            description: 'Retorna estado público do cliente sem cookies, tokens ou sessionid.',
            inputSchema: { type: 'object', properties: {}, required: [] }
        },
        execute: async () => ({
            state: client.state,
            userId: client.userId,
            locale: client.locale,
            appVersion: client.appVersion
        })
    },
    /** Restaura a autenticação a partir de um sessionid fornecido pelo chamador. */
    {
        definition: {
            name: 'igrafy_entrar_com_sessao',
            title: 'Restaurar sessão',
            description: 'Autentica o cliente a partir de um sessionid informado pelo chamador.',
            inputSchema: {
                type: 'object',
                properties: {
                    sessionId: { type: 'string', description: 'Sessionid da conta própria.' }
                },
                required: ['sessionId']
            }
        },
        execute: async (args) => {
            const sessionId = stringValue(args, 'sessionId')
            if (!sessionId) throw new Error('sessionId is required')
            // Never echo the credential back into the MCP result.
            const result = await client.loginBySessionId(sessionId)
            return {
                ok: true,
                userId: result?.userId ?? client.userId,
                username: result?.username ?? null
            }
        }
    }
]
