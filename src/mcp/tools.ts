import type { IGClient } from '@client/IGClient.js'
import type { IGRecipient } from '@domain/types/message.js'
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

const idValue = (args: McpJsonObject, key: string): string => {
    const value = args[key]
    // Ids stay strings end to end: a numeric JSON value above 2^53 has
    // already lost precision before it reaches us, and converting a
    // string id through Number would lose it here.
    if (typeof value === 'string') return value.trim()
    if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
    return ''
}

const recipientFrom = (args: McpJsonObject): IGRecipient => {
    const threadId = idValue(args, 'threadId')
    const userId = idValue(args, 'userId')
    if (threadId) return { threadId }
    if (userId) return { userId }
    throw new Error('Provide threadId or userId')
}

/** Build MCP tools that delegate every operation to the typed IGClient API. */
export const createIgrafyMcpTools = (client: IGClient): readonly McpTool[] => [
    /** Send a Direct text message with an optional idempotency key. */
    {
        definition: {
            name: 'igrafy_send_text',
            title: 'Send Direct text',
            description: 'Send a text message to a Direct thread or user.',
            inputSchema: {
                type: 'object',
                properties: {
                    threadId: { type: 'string', description: 'Destination thread ID.' },
                    userId: { type: 'string', description: 'Destination user ID.' },
                    text: { type: 'string', description: 'Message text.' },
                    clientContext: {
                        type: 'string',
                        description: 'Optional idempotency key.'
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
    /** List recent Direct threads with a configurable limit. */
    {
        definition: {
            name: 'igrafy_list_threads',
            title: 'List Direct threads',
            description: 'List the most recent Direct conversations.',
            inputSchema: {
                type: 'object',
                properties: {
                    limit: {
                        type: 'integer',
                        description: 'Maximum number of threads (default 20).'
                    }
                },
                required: []
            }
        },
        execute: async (args) => client.threads.threads(numberValue(args, 'limit') ?? 20)
    },
    /** Look up a profile by username or return the authenticated account. */
    {
        definition: {
            name: 'igrafy_profile',
            title: 'Get profile',
            description: 'Look up a profile by username or return the authenticated account.',
            inputSchema: {
                type: 'object',
                properties: {
                    username: { type: 'string', description: 'Optional username.' }
                },
                required: []
            }
        },
        execute: async (args) => {
            const username = stringValue(args, 'username')
            return username ? client.users.infoByUsername(username) : client.account.info()
        }
    },
    /** Expose only public client state, without cookies, tokens or session IDs. */
    {
        definition: {
            name: 'igrafy_status',
            title: 'Client status',
            description: 'Return public client state without cookies, tokens or session IDs.',
            inputSchema: { type: 'object', properties: {}, required: [] }
        },
        execute: async () => ({
            state: client.state,
            userId: client.userId,
            locale: client.locale,
            appVersion: client.appVersion
        })
    },
    /** Restore authentication from a session ID supplied by the caller. */
    {
        definition: {
            name: 'igrafy_import_session',
            title: 'Import session',
            description: 'Authenticate the client from a session ID supplied by the caller.',
            inputSchema: {
                type: 'object',
                properties: {
                    sessionId: { type: 'string', description: 'Session ID of your own account.' }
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
