import type { McpPrompt } from './types.js'

const textFrom = (args: Record<string, unknown>, key: string): string => {
    const value = args[key]
    return typeof value === 'string' ? value : ''
}

/** Build user-controlled prompt templates for common Direct workflows. */
export const createIgrafyMcpPrompts = (): readonly McpPrompt[] => [
    /** Prepare a message send that requires explicit human confirmation. */
    {
        definition: {
            name: 'igrafy_compose_message',
            title: 'Compose message with confirmation',
            description: 'Prepare a message and ask for confirmation before using the send tool.',
            arguments: [
                { name: 'threadId', description: 'Destination thread ID.', required: true },
                { name: 'text', description: 'Message text.', required: true }
            ]
        },
        render: async (args) => {
            const threadId = textFrom(args, 'threadId')
            const text = textFrom(args, 'text')
            return [
                {
                    role: 'user',
                    content: {
                        type: 'text',
                        text:
                            `Confirm with the user before sending this message.\n` +
                            `Thread: ${threadId}\nText: ${text}\n` +
                            'If approved, call igrafy_send_text with the same data.'
                    }
                }
            ]
        }
    },
    /** Guide listing and summarizing recent conversations without exposing credentials. */
    {
        definition: {
            name: 'igrafy_summarize_threads',
            title: 'Summarize recent threads',
            description: 'Summarize recent conversations after listing the threads.',
            arguments: [
                {
                    name: 'limit',
                    description: 'Number of threads to inspect.',
                    required: false
                }
            ]
        },
        render: async (args) => {
            const limit = textFrom(args, 'limit') || '20'
            return [
                {
                    role: 'user',
                    content: {
                        type: 'text',
                        text:
                            `Call igrafy_list_threads with limit=${limit} and summarize ` +
                            'topics, participants and pending items without exposing tokens.'
                    }
                }
            ]
        }
    }
]
