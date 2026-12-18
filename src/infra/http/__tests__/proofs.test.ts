import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fetchWithValidatedRedirects } from '@infra/http/pinned-fetch.js'
import { assertSafeHttpUrl, redactUrl } from '@shared/url-guard.js'
import { sanitizeMcpText } from '@mcp/json-rpc.js'
import { createHttpMcpTransport } from '@mcp/transport.js'

describe('transport proofs', () => {
    it('blocks a redirect hop to a private address', async () => {
        const fetchImpl = (async () =>
            new Response(null, {
                status: 302,
                headers: { location: 'https://169.254.169.254/latest/meta-data/' }
            })) as unknown as typeof fetch
        await assert.rejects(
            fetchWithValidatedRedirects(
                fetchImpl,
                'https://www.instagram.com/start',
                {},
                {
                    validateUrl: (next) => {
                        assertSafeHttpUrl(next.toString(), { requireHttps: true })
                    }
                }
            ),
            /private|reserved|not allowed/i
        )
    })

    it('redacts credentials from URLs', () => {
        const redacted = redactUrl(
            'https://www.instagram.com/path?sessionid=secret-value&next=/home'
        )
        assert.doesNotMatch(redacted, /secret-value/)
    })

    it('requires HTTPS for MCP HTTP transports by default', () => {
        assert.throws(() => createHttpMcpTransport('http://example.com/mcp'), /https/i)
        assert.throws(() => createHttpMcpTransport('https://127.0.0.1/mcp'), /private|reserved/i)
    })

    it('redacts long tokens from MCP parse errors', () => {
        const token = 'a'.repeat(48)
        assert.doesNotMatch(sanitizeMcpText(`failed with ${token}`), new RegExp(token))
    })
})
