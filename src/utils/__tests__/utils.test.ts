import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    buildAuthorizationHeader,
    decodeShortcode,
    encodeShortcode,
    generateAndroidDeviceId,
    generateToken,
    jsonIds,
    parseAuthorizationHeader
} from '@utils/index.js'

describe('public utilities', () => {
    it('round-trips media ids and shortcodes', () => {
        const id = '17895501382073904'
        assert.equal(decodeShortcode(encodeShortcode(id)).toString(), id)
    })

    it('serializes Direct recipient ids as JSON numbers', () => {
        assert.equal(jsonIds(['123', 456n]), '[123,456]')
    })

    it('generates bounded random tokens', () => {
        assert.equal(generateToken(12).length, 12)
        assert.notEqual(generateToken(12), generateToken(12))
    })

    it('generates unpredictable android device ids', () => {
        const first = generateAndroidDeviceId()
        const second = generateAndroidDeviceId()
        assert.match(first, /^android-[0-9a-f]{16}$/)
        assert.notEqual(first, second)
    })

    it('builds and parses IGT authorization headers', () => {
        const header = buildAuthorizationHeader({ a: 1, b: 'two' })
        assert.deepEqual(parseAuthorizationHeader(header), { a: 1, b: 'two' })
        assert.equal(parseAuthorizationHeader(null), null)
    })
})
