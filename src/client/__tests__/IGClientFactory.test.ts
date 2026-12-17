import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { createIGClientDependencies } from '@client/IGClientFactory.js'
import { DEFAULT_LOGIN_REQUEST_INTERVAL_MS } from '@infra/http/private-api.js'
import { isPinnedFetch } from '@infra/http/pinned-fetch.js'

describe('createIGClientDependencies', () => {
    it('defaults login pacing to about one second', () => {
        const { env } = createIGClientDependencies({}, createNoopLogger())
        assert.equal(env.context.loginRequestIntervalMs, DEFAULT_LOGIN_REQUEST_INTERVAL_MS)
        assert.equal(env.context.loginRequestIntervalMs, 1000)
    })

    it('honours an explicit login interval', () => {
        const { env } = createIGClientDependencies(
            { loginRequestIntervalMs: 250 },
            createNoopLogger()
        )
        assert.equal(env.context.loginRequestIntervalMs, 250)
    })

    it('uses the pinned transport by default', () => {
        const { env } = createIGClientDependencies({}, createNoopLogger())
        assert.notEqual(env.context.fetchImpl, fetch)
        assert.equal(isPinnedFetch(env.context.fetchImpl as typeof fetch), true)
    })

    it('keeps an injected fetch as a trusted override', () => {
        const fetchImpl: typeof fetch = async () => new Response('{}')
        const { env } = createIGClientDependencies({ fetchImpl }, createNoopLogger())
        assert.equal(env.context.fetchImpl, fetchImpl)
    })

    it('wires the native HTTP/2 adapter when opted in', () => {
        const { env } = createIGClientDependencies(
            { httpTransport: 'native-http2' },
            createNoopLogger()
        )
        assert.equal(typeof env.context.fetchImpl, 'function')
        assert.notEqual(env.context.fetchImpl, fetch)
    })

    it('resolves the unified retry config over the flat options', () => {
        const { env } = createIGClientDependencies(
            {
                retries: 5,
                loginRequestIntervalMs: 250,
                retryConfig: { timing: { loginRequestIntervalMs: 1500 }, retry: { retries: 1 } }
            },
            createNoopLogger()
        )
        assert.equal(env.context.loginRequestIntervalMs, 1500)
        assert.equal(env.context.retries, 1)
    })

    it('falls back to the flat options when retryConfig leaves a slot empty', () => {
        const { env } = createIGClientDependencies(
            { retries: 4, retryConfig: { timing: { loginRequestIntervalMs: 700 } } },
            createNoopLogger()
        )
        assert.equal(env.context.loginRequestIntervalMs, 700)
        assert.equal(env.context.retries, 4)
    })

    it('generates a complete device identity per client', () => {
        const { env } = createIGClientDependencies({}, createNoopLogger())
        const uuids = env.session.uuids
        assert.match(uuids.androidDeviceId, /^android-[0-9a-f]{16}$/)
        assert.match(uuids.uuid, /^[0-9a-f-]{36}$/)
        assert.match(uuids.phoneId, /^[0-9a-f-]{36}$/)
        assert.notEqual(uuids.uuid, uuids.phoneId)
    })
})

describe('createIGClientDependencies profile coherence', () => {
    it('defaults to en_US, US and the -14400 timezone offset', () => {
        const { env } = createIGClientDependencies({}, createNoopLogger())
        assert.equal(env.locale, 'en_US')
        assert.equal(env.country, 'US')
        assert.equal(env.countryCode, 1)
        assert.equal(env.timezoneOffset, -14400)
        assert.equal(env.context.timezoneOffset, -14400)
        assert.deepEqual(env.context.delayRange, [0.75, 3.75])
        assert.deepEqual(env.context.postLoginDelayRange, [0.75, 3.75])
    })

    it('derives country and calling code from the locale', () => {
        const { env } = createIGClientDependencies({ locale: 'pt_BR' }, createNoopLogger())
        assert.equal(env.country, 'BR')
        assert.equal(env.countryCode, 55)
        assert.equal(env.context.country, 'BR')
    })

    it('keeps explicit country and timezone over derived defaults', () => {
        const { env } = createIGClientDependencies(
            { locale: 'pt_BR', country: 'US', countryCode: 1, timezoneOffset: -10800 },
            createNoopLogger()
        )
        assert.equal(env.country, 'US')
        assert.equal(env.timezoneOffset, -10800)
    })
})
