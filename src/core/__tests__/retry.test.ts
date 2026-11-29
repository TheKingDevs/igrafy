import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ClientThrottledError } from '../../domain/errors.js'
import {
    isThrottledError,
    parseRetryAfterMs,
    redactThrottleContext,
    retryOnThrottle,
    throttleDelayMs
} from '../retry.js'

describe('throttle retry helpers', () => {
    it('parses numeric and date Retry-After values', () => {
        const now = Date.parse('2026-01-01T00:00:00Z')
        assert.equal(parseRetryAfterMs('2', now), 2000)
        assert.equal(parseRetryAfterMs('Thu, 01 Jan 2026 00:00:59 GMT', now), 59000)
        assert.equal(parseRetryAfterMs('invalid', now), undefined)
    })

    it('computes bounded delays with a fixed random source', () => {
        assert.equal(throttleDelayMs(1, { random: () => 0, jitter: 0 }, null), 1500)
        assert.equal(throttleDelayMs(1, { random: () => 1, jitter: 0 }, null), 1500)
        assert.equal(
            throttleDelayMs(1, { random: () => 0, jitter: 0, respectRetryAfter: false }, '5'),
            1500
        )
        assert.equal(throttleDelayMs(1, { random: () => 0, jitter: 0 }, '3'), 3000)
    })

    it('retries only throttled errors and redacts diagnostics', async () => {
        const delays: number[] = []
        let calls = 0
        const error = new ClientThrottledError('Too many requests')
        const result = await retryOnThrottle(
            async () => {
                calls += 1
                if (calls === 1) throw error
                return 'ok'
            },
            {
                maxAttempts: 2,
                delay: async (ms) => {
                    delays.push(ms)
                },
                random: () => 0.5
            }
        )
        assert.equal(result, 'ok')
        assert.equal(delays.length, 1)
        assert.equal(isThrottledError(error), true)
        assert.deepEqual(
            redactThrottleContext({
                status: 429,
                endpoint: 'send_login_request',
                password: 'secret'
            }),
            { status: 429, endpoint: 'send_login_request' }
        )
        await assert.rejects(
            retryOnThrottle(
                async () => {
                    throw new Error('other')
                },
                { maxAttempts: 3, delay: async () => undefined }
            ),
            /other/
        )
    })
})
