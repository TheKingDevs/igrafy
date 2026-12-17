import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    ChallengeRequired,
    ClientThrottledError,
    InstagramError,
    TwoFactorRequired
} from '@domain/errors.js'
import {
    classifyLiveSmokeError,
    countFeedItems
} from '@examples/autenticacao/exemplos/smoke-ao-vivo.js'

describe('live smoke harness helpers', () => {
    it('classifies 429 and challenge with their stage, without secrets', () => {
        const throttled = classifyLiveSmokeError(
            'login',
            new ClientThrottledError('slow down for sessionid-secret', {}, 429)
        )
        assert.equal(throttled.kind, 'throttled_429')
        assert.equal(throttled.stage, 'login')
        assert.equal(throttled.httpStatus, 429)
        assert.ok(!JSON.stringify(throttled).includes('sessionid-secret'))

        const challenge = classifyLiveSmokeError(
            'feed',
            new ChallengeRequired('challenge_required', {
                challenge: { url: '/challenge/42/secret/' }
            })
        )
        assert.equal(challenge.kind, 'challenge')
        assert.equal(challenge.stage, 'feed')
        assert.ok(!JSON.stringify(challenge).includes('secret'))

        assert.equal(
            classifyLiveSmokeError('login', new TwoFactorRequired('2fa')).kind,
            'two_factor'
        )
        const generic = classifyLiveSmokeError(
            'inbox',
            new InstagramError('boom', {}, 500, undefined, {
                caaInitialOutcome: {
                    logged_in: false,
                    preflight_stage: 'usdid',
                    usdid: { attempted: true, registered: false, graphqlErrorCode: 4789001 }
                }
            })
        )
        assert.equal(generic.kind, 'error')
        assert.deepEqual(generic.caaInitialOutcome?.usdid, {
            attempted: true,
            registered: false,
            graphqlErrorCode: 4789001
        })
    })

    it('counts feed items without retaining content', () => {
        assert.equal(countFeedItems({ feed_items: [{}, {}, {}] }), 3)
        assert.equal(countFeedItems({ items: [{}] }), 1)
        assert.equal(countFeedItems({}), 0)
    })
})

describe('live smoke client options', () => {
    it('persists the session and defaults to native-http2 without private hosts', async () => {
        const { liveSmokeClientOptions } =
            await import('@examples/autenticacao/exemplos/smoke-ao-vivo.js')
        const options = liveSmokeClientOptions({})
        assert.equal(options.sessionPath, '.session/smoke-session.json')
        assert.equal(options.sessionStore, 'json')
        assert.equal(options.httpTransport, 'native-http2')
        assert.equal(options.allowPrivateHosts, false)
        assert.equal(options.retries, 0)
        assert.equal(options.realtime?.autoConnect, false)
        assert.equal(options.proxy, undefined)
        assert.equal(options.retryConfig, undefined)
    })

    it('honours IG_SESSION_PATH and IG_HTTP_TRANSPORT, rejecting anything else', async () => {
        const { liveSmokeClientOptions } =
            await import('@examples/autenticacao/exemplos/smoke-ao-vivo.js')
        const options = liveSmokeClientOptions({
            IG_SESSION_PATH: '.session/outra.json',
            IG_HTTP_TRANSPORT: 'fetch'
        })
        assert.equal(options.sessionPath, '.session/outra.json')
        assert.equal(options.httpTransport, 'fetch')
        assert.throws(
            () => liveSmokeClientOptions({ IG_HTTP_TRANSPORT: 'socks5://segredo' }),
            (error: unknown) => error instanceof Error && !error.message.includes('segredo')
        )
    })

    it('drops free-text server fields from the CAA outcome', async () => {
        const { sanitizeCaaOutcome } =
            await import('@examples/autenticacao/exemplos/smoke-ao-vivo.js')
        const clean = sanitizeCaaOutcome({
            logged_in: false,
            reason: 'usuario-secreto',
            screen: 'challenge/42',
            methods: ['sms'],
            preflight_stage: 'aac',
            caa_stage: 'process',
            usdid: { attempted: true, registered: false, note: 'segredo' }
        })
        assert.deepEqual(clean, {
            logged_in: false,
            preflight_stage: 'aac',
            caa_stage: 'process',
            usdid: { attempted: true, registered: false }
        })
        assert.ok(!JSON.stringify(clean).includes('secreto'))
    })
})
