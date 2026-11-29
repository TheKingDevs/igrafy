import type { McpPrompt } from './types.js'

const textFrom = (args: Record<string, unknown>, key: string): string => {
    const value = args[key]
    return typeof value === 'string' ? value : ''
}

/** Build user-controlled prompt templates for common Direct workflows. */
export const createIgrafyMcpPrompts = (): readonly McpPrompt[] => [
    /** Prepara um envio de mensagem exigindo confirmação humana explícita. */
    {
        definition: {
            name: 'igrafy_enviar_mensagem',
            title: 'Enviar mensagem com confirmação',
            description:
                'Prepara uma mensagem e pede confirmação antes de usar a ferramenta de envio.',
            arguments: [
                { name: 'threadId', description: 'ID da thread de destino.', required: true },
                { name: 'text', description: 'Texto da mensagem.', required: true }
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
                            `Confirme com o usuário antes de enviar esta mensagem.\n` +
                            `Thread: ${threadId}\nTexto: ${text}\n` +
                            'Se aprovado, chame igrafy_enviar_texto com os mesmos dados.'
                    }
                }
            ]
        }
    },
    /** Orienta a listagem e o resumo de conversas recentes sem expor credenciais. */
    {
        definition: {
            name: 'igrafy_resumir_threads',
            title: 'Resumir conversas recentes',
            description: 'Solicita um resumo das conversas recentes após listar as threads.',
            arguments: [
                {
                    name: 'limit',
                    description: 'Quantidade de threads a consultar.',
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
                            `Chame igrafy_listar_threads com limit=${limit} e resuma ` +
                            'os assuntos, participantes e pendências sem expor tokens.'
                    }
                }
            ]
        }
    }
]
