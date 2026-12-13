import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    assertSafeHttpUrl,
    isAllowedInstagramHost,
    isPrivateHost,
    isPrivateIpAddress,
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

    it('blocks reserved IPv4 and IPv6 ranges', () => {
        for (const host of [
            '0.0.0.0',
            '0.1.2.3',
            '100.64.0.1',
            '100.100.100.200',
            '192.0.0.170',
            '192.0.2.1',
            '192.88.99.1',
            '198.18.0.1',
            '198.51.100.1',
            '203.0.113.1',
            '224.0.0.1',
            '240.0.0.1',
            '255.255.255.255',
            '::',
            '::1',
            '::127.0.0.1',
            '64:ff9b::a9fe:a9fe',
            '64:ff9b:1::1',
            '100::1',
            '2001::1',
            '2001:2::1',
            '2001:20::1',
            '2001:db8::1',
            '2002:7f00:1::1',
            '3fff::1',
            '5f00::1',
            'fc00::1',
            'fd00:ec2::254',
            'fe80::1',
            'fe90::1',
            'febf::1',
            'fec0::1',
            'ff02::1'
        ]) {
            assert.equal(isPrivateIpAddress(host), true, host)
            assert.equal(isPrivateHost(host), true, host)
        }
        for (const host of [
            '93.184.216.34',
            '8.8.8.8',
            '192.0.1.1',
            '2606:2800:220:1:248:1893:25c8:1946',
            '64:ff9b::5db8:d822',
            '::ffff:8.8.8.8'
        ]) {
            assert.equal(isPrivateIpAddress(host), false, host)
        }
    })

    it('blocks alternate IP spellings, trailing dots and userinfo tricks', () => {
        for (const url of [
            'http://2130706433/',
            'http://0x7f000001/',
            'http://017700000001/',
            'http://0x7f.1/',
            'http://127.1/',
            'http://127.0.1/',
            'http://0177.0.0.1/',
            'http://127.0.0.1./',
            'https://expected.example@127.0.0.1/',
            'http://[::ffff:7f00:1]/',
            'http://[fe90::1]/',
            'http://localhost./',
            'http://service.localhost/'
        ]) {
            assert.throws(() => assertSafeHttpUrl(url), Error, url)
        }
        assert.equal(isPrivateHost('0x7f.1'), true)
        assert.equal(isPrivateHost('2130706433'), true)
        assert.equal(isPrivateHost('0177.0.0.1'), true)
        const url = assertSafeHttpUrl('https://cdn.example.test./media.jpg')
        assert.equal(url.hostname, 'cdn.example.test.')
        // An empty configured domain must not turn the allowlist fail-open.
        assert.throws(
            () =>
                assertSafeHttpUrl('https://evil.example./', {
                    allowedHosts: [''],
                    requireHttps: true
                }),
            /Host is not allowed/
        )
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
