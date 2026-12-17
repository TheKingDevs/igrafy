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
