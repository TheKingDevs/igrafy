import {
    errorResponse,
    isMcpResponse,
    MCP_ERROR_CODES,
    MCP_PROTOCOL_VERSION,
    sanitizeMcpText
} from './json-rpc.js'
import type {
    McpImplementationInfo,
    McpJsonObject,
    McpMessage,
    McpRequest,
    McpResponse,
    McpTransport
} from './types.js'

/** Options for the dependency-free MCP client. */
export interface McpClientOptions {
    readonly clientInfo?: McpImplementationInfo
    readonly protocolVersion?: string
    readonly requestTimeoutMs?: number
}

/** Minimal MCP client that negotiates a session and exposes tool/resource/prompt methods. */
export class IgrafyMcpClient {
    private readonly transport: McpTransport
    private readonly clientInfo: McpImplementationInfo
    private readonly protocolVersion: string
    private readonly requestTimeoutMs: number
    private readonly pending = new Map<
        string | number,
        {
            resolve(response: McpResponse): void
            reject(error: Error): void
            timer?: NodeJS.Timeout
        }
    >()
    private readonly dispose: () => void
    private nextId = 0

    public constructor(transport: McpTransport, options: McpClientOptions = {}) {
        this.transport = transport
        this.clientInfo = options.clientInfo ?? { name: 'igrafy', version: '0.1.0' }
        this.protocolVersion = options.protocolVersion ?? MCP_PROTOCOL_VERSION
        this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000
        this.dispose = transport.onMessage((message) => this.handleMessage(message))
    }

    /** Perform the initialize handshake and emit the initialized notification. */
    public async connect(): Promise<McpJsonObject> {
        const result = await this.request('initialize', {
            protocolVersion: this.protocolVersion,
            capabilities: {},
            clientInfo: this.clientInfo
        })
        await this.notify('notifications/initialized')
        return result
    }

    /** Close the transport and reject all pending requests. */
    public close(): void {
        this.dispose()
        for (const [id, entry] of this.pending) {
            entry.timer?.unref()
            clearTimeout(entry.timer)
            entry.reject(new Error(`MCP request ${id} cancelled`))
        }
        this.pending.clear()
        this.transport.close?.()
    }

    /** Send a JSON-RPC ping request. */
    public async ping(): Promise<McpJsonObject> {
        return this.request('ping')
    }

    /** List tools exposed by the server. */
    public async listTools(): Promise<McpJsonObject> {
        return this.request('tools/list')
    }

    /** Invoke a tool; execution failures are returned as MCP tool results with `isError`. */
    public async callTool(name: string, args: McpJsonObject = {}): Promise<McpJsonObject> {
        return this.request('tools/call', { name, arguments: args })
    }

    /** List resources exposed by the server. */
    public async listResources(): Promise<McpJsonObject> {
        return this.request('resources/list')
    }

    /** Read a resource by URI. */
    public async readResource(uri: string): Promise<McpJsonObject> {
        return this.request('resources/read', { uri })
    }

    /** List prompt templates exposed by the server. */
    public async listPrompts(): Promise<McpJsonObject> {
        return this.request('prompts/list')
    }

    /** Render a prompt template with the supplied arguments. */
    public async getPrompt(name: string, args: McpJsonObject = {}): Promise<McpJsonObject> {
        return this.request('prompts/get', { name, arguments: args })
    }

    private async request(method: string, params?: McpJsonObject): Promise<McpJsonObject> {
        const id = ++this.nextId
        const request: McpRequest = { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }
        const response = await new Promise<McpResponse>((resolve, reject) => {
            const entry: {
                resolve(response: McpResponse): void
                reject(error: Error): void
                timer?: NodeJS.Timeout
            } = { resolve, reject }
            this.pending.set(id, entry)
            if (this.requestTimeoutMs > 0) {
                entry.timer = setTimeout(() => {
                    if (this.pending.delete(id)) {
                        reject(new Error(`MCP request ${id} timed out`))
                    }
                }, this.requestTimeoutMs)
                entry.timer.unref()
            }
            void this.transport.send(request).catch((error: unknown) => {
                if (this.pending.delete(id)) {
                    clearTimeout(entry.timer)
                    reject(new Error(`MCP transport error: ${sanitizeMcpText(error)}`))
                }
            })
        })

        if ('error' in response) {
            throw new Error(`MCP ${response.error.code}: ${response.error.message}`)
        }
        return response.result
    }

    private async notify(method: string, params?: McpJsonObject): Promise<void> {
        const message: McpMessage = {
            jsonrpc: '2.0',
            method,
            ...(params ? { params } : {})
        }
        await this.transport.send(message)
    }

    private handleMessage(message: McpMessage): void {
        if (!isMcpResponse(message)) return
        const entry = this.pending.get(message.id)
        if (!entry) return
        this.pending.delete(message.id)
        clearTimeout(entry.timer)
        entry.resolve(message)
    }
}

/** Build a JSON-RPC error response for tests and custom transports. */
export const mcpClientError = (id: string | number, code: number, message: string): McpResponse =>
    errorResponse(id, code, message)

export { MCP_ERROR_CODES }
