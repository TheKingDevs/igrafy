/** JSON object payload used by MCP messages and tool arguments. */
export type McpJsonObject = Record<string, unknown>

/** JSON-RPC 2.0 request identifier; `null` is intentionally not allowed. */
export type McpRequestId = string | number

/** Minimal JSON Schema shape accepted by MCP tool definitions. */
export interface McpPropertySchema {
    readonly type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
    readonly description?: string
    readonly enum?: readonly string[]
    readonly items?: McpPropertySchema
}

/** JSON Schema for a tool argument object. */
export interface McpInputSchema {
    readonly type: 'object'
    readonly properties: Readonly<Record<string, McpPropertySchema>>
    readonly required?: readonly string[]
}

/** Tool metadata exposed through `tools/list`. */
export interface McpToolDefinition {
    readonly name: string
    readonly title: string
    readonly description: string
    readonly inputSchema: McpInputSchema
}

/** Executable tool registered inside the server. */
export interface McpTool {
    readonly definition: McpToolDefinition
    execute(args: McpJsonObject): Promise<unknown>
}

/** Resource metadata exposed through `resources/list`. */
export interface McpResourceDefinition {
    readonly uri: string
    readonly name: string
    readonly description: string
    readonly mimeType: string
}

/** Resource provider registered inside the server. */
export interface McpResource {
    readonly definition: McpResourceDefinition
    read(): Promise<string>
}

/** Prompt argument metadata exposed through `prompts/list`. */
export interface McpPromptArgument {
    readonly name: string
    readonly description: string
    readonly required: boolean
}

/** Prompt metadata exposed through `prompts/list`. */
export interface McpPromptDefinition {
    readonly name: string
    readonly title: string
    readonly description: string
    readonly arguments: readonly McpPromptArgument[]
}

/** A single text message returned by `prompts/get`. */
export interface McpPromptMessage {
    readonly role: 'user' | 'assistant'
    readonly content: {
        readonly type: 'text'
        readonly text: string
    }
}

/** Executable prompt registered inside the server. */
export interface McpPrompt {
    readonly definition: McpPromptDefinition
    render(args: McpJsonObject): Promise<readonly McpPromptMessage[]>
}

/** JSON-RPC request sent by either side of an MCP connection. */
export interface McpRequest {
    readonly jsonrpc: '2.0'
    readonly id: McpRequestId
    readonly method: string
    readonly params?: McpJsonObject
}

/** JSON-RPC notification sent by either side of an MCP connection. */
export interface McpNotification {
    readonly jsonrpc: '2.0'
    readonly method: string
    readonly params?: McpJsonObject
}

/** Successful JSON-RPC response. */
export interface McpSuccessResponse {
    readonly jsonrpc: '2.0'
    readonly id: McpRequestId
    readonly result: McpJsonObject
}

/** Failed JSON-RPC response. */
export interface McpErrorResponse {
    readonly jsonrpc: '2.0'
    readonly id: McpRequestId
    readonly error: {
        readonly code: number
        readonly message: string
        readonly data?: unknown
    }
}

/** Any JSON-RPC response. */
export type McpResponse = McpSuccessResponse | McpErrorResponse

/** Any message carried by an MCP transport. */
export type McpMessage = McpRequest | McpNotification | McpResponse

/** Transport boundary used by the MCP server and client. */
export interface McpTransport {
    send(message: McpMessage): Promise<void>
    onMessage(handler: (message: McpMessage) => void): () => void
    close?(): void
}

/** Metadata exchanged during `initialize`. */
export interface McpImplementationInfo {
    readonly name: string
    readonly version: string
    readonly title?: string
}
