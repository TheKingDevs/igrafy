import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { retryOperation } from '../retry.js'

describe('retryOperation', () => {
    it('retries transient failures with linear backoff', async () => {
        let attempts = 0
        const delays: number[] = []
        const onRetry: number[] = []

        const value = await retryOperation(
            async () => {
                attempts += 1
                if (attempts < 3) throw new Error('socket closed')
                return 'ok'
            },
            {
                maxAttempts: 4,
                retryDelayMs: 25,
                isRetryable: (error) => String(error).includes('socket'),
                onRetry: (_error, attempt) => {
                    onRetry.push(attempt)
                },
                delay: async (ms) => {
                    delays.push(ms)
                }
            }
        )

        assert.equal(value, 'ok')
        assert.equal(attempts, 3)
        assert.deepEqual(onRetry, [1, 2])
        assert.deepEqual(delays, [25, 50])
    })

    it('stops immediately on a non-retryable error', async () => {
        await assert.rejects(
            retryOperation(
                async () => {
                    throw new Error('invalid payload')
                },
                { maxAttempts: 3 }
            ),
            /invalid payload/
        )
    })
})
