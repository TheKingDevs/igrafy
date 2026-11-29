import type { IGClient } from '../client/IGClient.js'
import type { McpResource } from './types.js'

/** Build MCP resources exposing only non-sensitive client state. */
export const createIgrafyMcpResources = (client: IGClient): readonly McpResource[] => [
    /** Recurso somente leitura com estado não sensível do cliente. */
    {
        definition: {
            uri: 'igrafy://cliente/estado',
            name: 'Estado do cliente igrafy',
            description: 'Estado público, locale e versão do app, sem cookies ou tokens.',
            mimeType: 'application/json'
        },
        read: async () =>
            JSON.stringify({
                state: client.state,
                userId: client.userId,
                locale: client.locale,
                appVersion: client.appVersion
            })
    }
]
