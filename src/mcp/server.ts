import type { IGClient } from '../client/IGClient.js'
import {
    errorResponse,
    isMcpJsonObject,
    isMcpRequest,
    MCP_ERROR_CODES,
    MCP_PROTOCOL_VERSION,
    successResponse,
    toMcpErrorResult,
    toMcpTextResult,
    validateMcpArguments
} from './json-rpc.js'
import { createIgrafyMcpPrompts } from './prompts.js'
import { createIgrafyMcpResources } from './resources.js'
import { createIgrafyMcpTools } from './tools.js'
import type {
    McpJsonObject,
    McpMessage,
    McpPrompt,
    McpRequest,
    McpResource,
    McpTool,
    McpTransport
} from './types.js'

/** Server options; all registries are optional and default to the IGClient facade. */
export interface McpServerOptions {
    readonly tools?: readonly McpTool[]
    readonly resources?: readonly McpResource[]
    readonly prompts?: readonly McpPrompt[]
}

interface RpcFailure extends Error {
    readonly code: number
    readonly reason: string
}

const isRpcFailure = (value: unknown): value is RpcFailure =>
    value instanceof Error && 'code' in value && 'reason' in value

/** Dependency-free MCP server exposing IGClient operations over an injected transport. */
export class IgrafyMcpServer {
    private readonly tools: readonly McpTool[]
    private readonly resources: readonly McpResource[]
    private readonly prompts: readonly McpPrompt[]
    private readonly dispose: () => void
    private hasInitialized = false

    public constructor(
        client: IGClient,
        private readonly transport: McpTransport,
        options: McpServerOptions = {}
    ) {
        this.tools = options.tools ?? createIgrafyMcpTools(client)
        this.resources = options.resources ?? createIgrafyMcpResources(client)
        this.prompts = options.prompts ?? createIgrafyMcpPrompts()
        this.dispose = transport.onMessage((message) => {
            void this.handleMessage(message)
        })
    }

    /** Whether the client completed the initialization handshake. */
    public get isInitialized(): boolean {
        return this.hasInitialized
    }

    /** Stop listening for transport messages. */
    public close(): void {
        this.dispose()
    }

    private async handleMessage(message: McpMessage): Promise<void> {
        if (!isMcpRequest(message)) {
            if (
                'method' in message &&
                (message.method === 'notifications/initialized' || message.method === 'initialized')
            ) {
                this.hasInitialized = true
            }
            return
        }

        try {
            const result = await this.dispatch(message)
            await this.transport.send(successResponse(message.id, result))
        } catch (error) {
            const code = isRpcFailure(error) ? error.code : MCP_ERROR_CODES.internalError
            const reason = isRpcFailure(error) ? error.reason : 'Internal error'
            await this.transport.send(errorResponse(message.id, code, reason))
        }
    }

    private async dispatch(request: McpRequest): Promise<McpJsonObject> {
        const params = request.params ?? {}
        switch (request.method) {
            case 'initialize': {
                this.hasInitialized = true
                const protocolVersion =
                    typeof params.protocolVersion === 'string'
                        ? params.protocolVersion
                        : MCP_PROTOCOL_VERSION
                return {
                    protocolVersion,
                    capabilities: {
                        tools: { listChanged: false },
                        resources: { subscribe: false, listChanged: false },
                        prompts: { listChanged: false },
                        logging: {}
                    },
                    serverInfo: { name: 'igrafy', version: '0.1.0', title: 'igrafy MCP' },
                    instructions:
                        'Use igrafy_status before acting. Ask for confirmation before sending messages, importing sessions or exposing account data.'
                }
            }
            case 'ping':
                return {}
            case 'tools/list':
                return { tools: this.tools.map((tool) => tool.definition) }
            case 'tools/call': {
                const name = params.name
                if (typeof name !== 'string') {
                    throw this.rpcError(MCP_ERROR_CODES.invalidParams, 'Missing tool name')
                }
                const tool = this.tools.find((entry) => entry.definition.name === name)
                if (!tool) {
                    throw this.rpcError(MCP_ERROR_CODES.methodNotFound, `Unknown tool: ${name}`)
                }
                const args = params.arguments ?? {}
                if (!isMcpJsonObject(args)) {
                    throw this.rpcError(MCP_ERROR_CODES.invalidParams, 'Invalid tool arguments')
                }
                const errors = validateMcpArguments(tool.definition.inputSchema, args)
                if (errors.length > 0) {
                    throw this.rpcError(MCP_ERROR_CODES.invalidParams, errors.join('; '))
                }
                try {
                    return toMcpTextResult(await tool.execute(args))
                } catch (error) {
                    return toMcpErrorResult(error)
                }
            }
            case 'resources/list':
                return { resources: this.resources.map((resource) => resource.definition) }
            case 'resources/read': {
                const uri = params.uri
                if (typeof uri !== 'string') {
                    throw this.rpcError(MCP_ERROR_CODES.invalidParams, 'Missing resource URI')
                }
                const resource = this.resources.find((entry) => entry.definition.uri === uri)
                if (!resource) {
                    throw this.rpcError(
                        MCP_ERROR_CODES.resourceNotFound,
                        `Unknown resource: ${uri}`
                    )
                }
                return {
                    contents: [
                        {
                            uri,
                            mimeType: resource.definition.mimeType,
                            text: await resource.read()
                        }
                    ]
                }
            }
            case 'prompts/list':
                return { prompts: this.prompts.map((prompt) => prompt.definition) }
            case 'prompts/get': {
                const name = params.name
                if (typeof name !== 'string') {
                    throw this.rpcError(MCP_ERROR_CODES.invalidParams, 'Missing prompt name')
                }
                const prompt = this.prompts.find((entry) => entry.definition.name === name)
                if (!prompt) {
                    throw this.rpcError(MCP_ERROR_CODES.methodNotFound, `Unknown prompt: ${name}`)
                }
                const args = params.arguments ?? {}
                if (!isMcpJsonObject(args)) {
                    throw this.rpcError(MCP_ERROR_CODES.invalidParams, 'Invalid prompt arguments')
                }
                return {
                    description: prompt.definition.description,
                    messages: await prompt.render(args)
                }
            }
            case 'logging/setLevel':
                return {}
            default:
                throw this.rpcError(
                    MCP_ERROR_CODES.methodNotFound,
                    `Unsupported method: ${request.method}`
                )
        }
    }

    private rpcError(code: number, reason: string): RpcFailure {
        return Object.assign(new Error(reason), { code, reason })
    }
}
