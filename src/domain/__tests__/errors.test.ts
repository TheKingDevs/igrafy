import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { errorFromResponse, NeedsUpgradeError, UnknownError } from '@domain/errors.js'

describe('errorFromResponse', () => {
    it('maps needs_upgrade to its own error type', () => {
        const error = errorFromResponse(400, {
            message: 'Your version of Instagram is out of date.',
            error_type: 'needs_upgrade',
            status: 'fail'
        })

        assert.ok(error instanceof NeedsUpgradeError)
        assert.ok(error instanceof UnknownError)
        assert.equal(error.data.error_type, 'needs_upgrade')
    })

    it('keeps generic HTTP 400 failures as UnknownError', () => {
        const error = errorFromResponse(400, { message: 'random failure', status: 'fail' })

        assert.ok(error instanceof UnknownError)
        assert.ok(!(error instanceof NeedsUpgradeError))
    })
})
