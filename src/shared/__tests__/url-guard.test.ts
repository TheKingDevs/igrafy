import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    assertSafeHttpUrl,
    isAllowedInstagramHost,
    isPrivateHost,
    redactUrl,
    safeMerge
} from '@shared/url-guard.js'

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

    it('blocks IPv4-mapped IPv6 private hosts', () => {
        for (const host of [
            '::ffff:127.0.0.1',
            '::ffff:7f00:1',
            '::ffff:10.0.0.1',
            '::ffff:a00:1',
            '::ffff:169.254.169.254',
            '::ffff:a9fe:a9fe',
            '::ffff:192.168.1.1',
            '::ffff:c0a8:101'
        ]) {
            assert.equal(isPrivateHost(host), true, host)
            assert.throws(() => assertSafeHttpUrl(`http://[${host}]/`), Error, host)
        }
        assert.equal(isPrivateHost('::ffff:8.8.8.8'), false)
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
