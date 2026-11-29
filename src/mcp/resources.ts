import type { IGClient } from '../client/IGClient.js'
import type { McpResource } from './types.js'

/** Build MCP resources exposing only non-sensitive client state. */
export const createIgrafyMcpResources = (client: IGClient): readonly McpResource[] => [
    /** Read-only resource with non-sensitive client state. */
    {
        definition: {
            uri: 'igrafy://client/status',
            name: 'igrafy client status',
            description: 'Public state, locale and app version, without cookies or tokens.',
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
