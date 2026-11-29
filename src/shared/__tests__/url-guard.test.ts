import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    assertSafeHttpUrl,
    isAllowedInstagramHost,
    isPrivateHost,
    redactUrl,
    safeMerge
} from '../url-guard.js'

describe('url guard', () => {
    it('blocks private hosts, credentials and non-http protocols', () => {
        assert.throws(() => assertSafeHttpUrl('http://127.0.0.1/x'))
        assert.throws(() => assertSafeHttpUrl('file:///etc/passwd'))
        assert.throws(() => assertSafeHttpUrl('https://user:pass@example.com/'))
        assert.throws(() => assertSafeHttpUrl('http://example.com/', { requireHttps: true }))
        assert.equal(isPrivateHost('169.254.169.254'), true)
        assert.equal(isPrivateHost('[::1]'), true)
        assert.equal(isAllowedInstagramHost('EVIL.example.com'), false)
        assert.equal(isAllowedInstagramHost('b.i.instagram.com'), true)
        const url = assertSafeHttpUrl('https://cdn.example.test/media.jpg')
        assert.equal(url.hostname, 'cdn.example.test')
    })

    it('redacts URLs for logs without query strings or userinfo', () => {
        assert.equal(
            redactUrl('https://user:secret@example.com/path?token=abc#fragment'),
            'https://example.com/path'
        )
    })

    it('ignores prototype-polluting keys when merging untrusted data', () => {
        const target: Record<string, unknown> = { safe: 1 }
        const source = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"x":1},"ok":2}')
        safeMerge(target, source)
        assert.deepEqual(Object.keys(target), ['safe', 'ok'])
        assert.equal(({} as Record<string, unknown>).polluted, undefined)
        assert.equal(Object.getPrototypeOf(target), Object.prototype)
    })
})
