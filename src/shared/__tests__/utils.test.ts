import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    buildAuthorizationHeader,
    compactJson,
    decodeShortcode,
    encodeShortcode,
    parseAuthorizationHeader,
    signedBody,
    validateSendOptions
} from '../utils.js'

describe('shared utils', () => {
    it('round-trips Instagram shortcodes', () => {
        for (const id of [0n, 1n, 42n, 123456789012345n]) {
            assert.equal(decodeShortcode(encodeShortcode(id)), id)
        }
    })

    it('builds compact signed bodies', () => {
        const data = { b: 2, a: 1 }
        assert.equal(compactJson(data), '{"b":2,"a":1}')
        assert.equal(
            signedBody(data),
            `signed_body=SIGNATURE.${encodeURIComponent('{"b":2,"a":1}')}`
        )
    })

    it('encodes and decodes IGT authorization headers', () => {
        const data = { ds_user_id: '42', sessionid: 'session' }
        const header = buildAuthorizationHeader(data)
        assert.match(header, /^Bearer IGT:2:/)
        assert.deepEqual(parseAuthorizationHeader(header), data)
        assert.equal(parseAuthorizationHeader(null), null)
    })

    it('validates zapo-style send options', () => {
        assert.doesNotThrow(() => validateSendOptions({ maxAttempts: 1, ackTimeoutMs: 100 }))
        assert.throws(() => validateSendOptions({ maxAttempts: 0 }), /maxAttempts/)
        assert.throws(() => validateSendOptions({ ackTimeoutMs: 0 }), /ackTimeoutMs/)
        assert.throws(() => validateSendOptions({ retryDelayMs: -1 }), /retryDelayMs/)
    })
})
