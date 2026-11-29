import type {
    McpErrorResponse,
    McpInputSchema,
    McpJsonObject,
    McpMessage,
    McpRequest,
    McpResponse,
    McpSuccessResponse
} from './types.js'

/** Protocol version negotiated by this dependency-free MCP adapter. */
export const MCP_PROTOCOL_VERSION = '2025-06-18'

/** Standard JSON-RPC error codes used by the adapter. */
export const MCP_ERROR_CODES = Object.freeze({
    invalidRequest: -32600,
    methodNotFound: -32601,
    invalidParams: -32602,
    internalError: -32603,
    resourceNotFound: -32002
})

/** Narrow an unknown value to a JSON object payload. */
export const isMcpJsonObject = (value: unknown): value is McpJsonObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** Narrow an unknown message to a JSON-RPC request. */
export const isMcpRequest = (value: unknown): value is McpRequest =>
    isMcpJsonObject(value) &&
    value.jsonrpc === '2.0' &&
    typeof value.method === 'string' &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    (value.params === undefined || isMcpJsonObject(value.params))

/** Narrow an unknown message to a JSON-RPC response. */
export const isMcpResponse = (value: unknown): value is McpResponse =>
    isMcpJsonObject(value) &&
    value.jsonrpc === '2.0' &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    ('result' in value || 'error' in value)

/** Parse one newline-delimited JSON-RPC message without trusting its shape. */
export const parseMcpMessage = (text: string): McpMessage | undefined => {
    let value: unknown
    try {
        value = JSON.parse(text) as unknown
    } catch {
        return undefined
    }
    if (isMcpRequest(value) || isMcpResponse(value)) return value
    if (isMcpJsonObject(value) && value.jsonrpc === '2.0' && typeof value.method === 'string') {
        const params = value.params
        return {
            jsonrpc: '2.0',
            method: value.method,
            ...(isMcpJsonObject(params) ? { params } : {})
        }
    }
    return undefined
}

/** Build a successful JSON-RPC response. */
export const successResponse = (
    id: McpRequest['id'],
    result: McpJsonObject
): McpSuccessResponse => ({ jsonrpc: '2.0', id, result })

/** Build a failed JSON-RPC response. */
export const errorResponse = (
    id: McpRequest['id'],
    code: number,
    message: string,
    data?: unknown
): McpErrorResponse => ({
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data }
})

/** Remove tokens, long identifiers and control characters from error output. */
export const sanitizeMcpText = (value: unknown): string => {
    const raw = value instanceof Error ? value.message : String(value ?? '')
    const withoutControls = Array.from(raw)
        .map((char) => {
            const code = char.charCodeAt(0)
            return code < 32 || code === 127 ? ' ' : char
        })
        .join('')
    return withoutControls
        .replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 512)
}

const matchesType = (value: unknown, type: string): boolean => {
    switch (type) {
        case 'string':
            return typeof value === 'string'
        case 'number':
            return typeof value === 'number'
        case 'integer':
            return typeof value === 'number' && Number.isInteger(value)
        case 'boolean':
            return typeof value === 'boolean'
        case 'array':
            return Array.isArray(value)
        case 'object':
            return isMcpJsonObject(value)
        default:
            return false
    }
}

/** Validate tool arguments against the small JSON Schema subset used here. */
export const validateMcpArguments = (
    schema: McpInputSchema,
    args: McpJsonObject
): readonly string[] => {
    const errors: string[] = []
    for (const key of schema.required ?? []) {
        if (!(key in args)) errors.push(`Missing required argument: ${key}`)
    }
    for (const [key, property] of Object.entries(schema.properties)) {
        const value = args[key]
        if (value === undefined) continue
        if (!matchesType(value, property.type)) {
            errors.push(`Argument ${key} must be ${property.type}`)
            continue
        }
        if (property.enum && typeof value === 'string' && !property.enum.includes(value)) {
            errors.push(`Argument ${key} must be one of ${property.enum.join(', ')}`)
        }
    }
    return errors
}

/** Convert any JSON-serializable value into MCP text content. */
export const toMcpTextResult = (value: unknown): McpJsonObject => ({
    content: [{ type: 'text', text: JSON.stringify(value) }],
    isError: false
})

/** Convert a failed tool execution into MCP text content without throwing. */
export const toMcpErrorResult = (error: unknown): McpJsonObject => ({
    content: [{ type: 'text', text: sanitizeMcpText(error) }],
    isError: true
})
