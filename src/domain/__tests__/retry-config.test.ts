import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { resolveRetryConfig } from '@domain/types/client.js'

describe('resolveRetryConfig', () => {
    it('applies the default retry count when nothing is set', () => {
        const resolved = resolveRetryConfig({})
        assert.equal(resolved.retries, 2)
        assert.equal(resolved.delayRange, undefined)
        assert.equal(resolved.requestTimeout, undefined)
        assert.equal(resolved.proxy, undefined)
        assert.equal(resolved.httpTransport, undefined)
    })

    it('lets retryConfig win over legacy flat options', () => {
        const resolved = resolveRetryConfig({
            retries: 5,
            delayRange: [1, 2],
            requestTimeout: 1000,
            proxy: 'http://legacy:8080',
            retryConfig: {
                timing: { delayRange: [2, 4], requestTimeout: 5000 },
                retry: { retries: 1 },
                transport: { proxy: 'http://novo:8080' }
            }
        })
        assert.equal(resolved.retries, 1)
        assert.deepEqual(resolved.delayRange, [2, 4])
        assert.equal(resolved.requestTimeout, 5000)
        assert.equal(resolved.proxy, 'http://novo:8080')
    })

    it('lets legacy flat options fill slots retryConfig leaves empty', () => {
        const resolved = resolveRetryConfig({
            retries: 3,
            delayRange: [1, 2],
            maxAttempts: 4,
            retryDelayMs: 250,
            loginRequestIntervalMs: 1500,
            loginThrottleRetry: { maxAttempts: 2 },
            httpTransport: 'native-http2',
            retryConfig: { retry: { retries: 1 } }
        })
        assert.equal(resolved.retries, 1)
        assert.deepEqual(resolved.delayRange, [1, 2])
        assert.equal(resolved.maxAttempts, 4)
        assert.equal(resolved.retryDelayMs, 250)
        assert.equal(resolved.loginRequestIntervalMs, 1500)
        assert.deepEqual(resolved.loginThrottleRetry, { maxAttempts: 2 })
        assert.equal(resolved.httpTransport, 'native-http2')
    })

    it('normalizes an inverted delay range', () => {
        const resolved = resolveRetryConfig({
            retryConfig: { timing: { delayRange: [4, 1] } }
        })
        assert.deepEqual(resolved.delayRange, [1, 4])
    })
})

describe('resolveRetryConfig post-login pacing', () => {
    it('falls back to delayRange and lets the explicit range win', () => {
        assert.deepEqual(resolveRetryConfig({ delayRange: [1, 2] }).postLoginDelayRange, [1, 2])
        assert.deepEqual(
            resolveRetryConfig({
                delayRange: [1, 2],
                retryConfig: { timing: { postLoginDelayRange: [0, 0] } }
            }).postLoginDelayRange,
            [0, 0]
        )
    })
})
