import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    errorResponse,
    isMcpRequest,
    isMcpResponse,
    MCP_ERROR_CODES,
    MCP_PROTOCOL_VERSION,
    parseMcpMessage,
    sanitizeMcpText,
    successResponse,
    toMcpErrorResult,
    toMcpTextResult,
    validateMcpArguments
} from '@mcp/json-rpc.js'

describe('MCP JSON-RPC helpers', () => {
    it('negotiates the pinned protocol version through standard error codes', () => {
        assert.equal(MCP_PROTOCOL_VERSION, '2025-06-18')
        assert.equal(MCP_ERROR_CODES.methodNotFound, -32601)
        assert.equal(MCP_ERROR_CODES.resourceNotFound, -32002)
    })

    it('parses requests, responses and notifications without trusting shapes', () => {
        const request = parseMcpMessage('{"jsonrpc":"2.0","id":1,"method":"ping"}')
        assert.ok(request)
        assert.ok(isMcpRequest(request))
        assert.equal(isMcpResponse(request), false)

        const response = parseMcpMessage('{"jsonrpc":"2.0","id":1,"result":{}}')
        assert.ok(response)
        assert.ok(isMcpResponse(response))

        const notification = parseMcpMessage(
            '{"jsonrpc":"2.0","method":"notifications/initialized"}'
        )
        assert.ok(notification)
        assert.equal('id' in notification, false)
        assert.equal(parseMcpMessage('not json'), undefined)
        assert.equal(parseMcpMessage('{"jsonrpc":"1.0","id":1,"method":"ping"}'), undefined)
    })

    it('builds success and error responses with the same request id', () => {
        assert.deepEqual(successResponse(7, { ok: true }), {
            jsonrpc: '2.0',
            id: 7,
            result: { ok: true }
        })
        assert.deepEqual(errorResponse('abc', -32602, 'Invalid params'), {
            jsonrpc: '2.0',
            id: 'abc',
            error: { code: -32602, message: 'Invalid params' }
        })
    })

    it('validates the supported JSON Schema subset', () => {
        const schema = {
            type: 'object' as const,
            properties: {
                text: { type: 'string' as const },
                limit: { type: 'integer' as const },
                mode: { type: 'string' as const, enum: ['rascunho', 'envio'] }
            },
            required: ['text']
        }
        assert.deepEqual(validateMcpArguments(schema, {}), ['Missing required argument: text'])
        assert.deepEqual(validateMcpArguments(schema, { text: 1, limit: 1.5, mode: 'outro' }), [
            'Argument text must be string',
            'Argument limit must be integer',
            'Argument mode must be one of rascunho, envio'
        ])
        assert.deepEqual(validateMcpArguments(schema, { text: 'oi', limit: 2, mode: 'envio' }), [])
    })

    it('redacts long identifiers and control characters from error output', () => {
        const secret = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
        const text = sanitizeMcpText(new Error(`falha ${secret}\ncom quebra`))
        assert.ok(text.includes('[redacted]'))
        assert.ok(!text.includes(secret))
        assert.ok(!text.includes('\n'))
    })

    it('turns tool values into MCP text content without throwing', () => {
        const result = toMcpTextResult({ state: 'logged_out' })
        assert.equal(result.isError, false)
        assert.equal((result.content as Array<{ text: string }>)[0]?.text, '{"state":"logged_out"}')

        const failure = toMcpErrorResult(new Error('falha curta'))
        assert.equal(failure.isError, true)
        assert.equal((failure.content as Array<{ text: string }>)[0]?.text, 'falha curta')
    })
})
