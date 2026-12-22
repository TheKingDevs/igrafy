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
    countFeedItems,
    liveSmokeRequestLabel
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
            gate: 'code_entry_context',
            presence: {
                code_entry_anchor_present: false,
                challenge_picker_anchor_present: true,
                approve_anchor_present: true,
                context_data_literal_present: 'segredo'
            },
            aac_present: false,
            attestation_nonce_present: true,
            bloks_versioning_id_present: true,
            usdid: { attempted: true, registered: false, note: 'segredo' },
            app_version: '459.1.0.56.68',
            version_code: '1141578544',
            final_leg: 'legacy',
            send: {
                status_fail: true,
                challenge_present: false,
                fallback_marker_present: true,
                error_type: 'needs_upgrade',
                markers: ['CAA_LOGIN_FALLBACK:fallback_triggered', 'CAA_EVIL:../segredo'],
                raw: 'segredo'
            }
        })
        assert.deepEqual(clean, {
            logged_in: false,
            preflight_stage: 'aac',
            caa_stage: 'process',
            gate: 'code_entry_context',
            presence: {
                code_entry_anchor_present: false,
                challenge_picker_anchor_present: true,
                approve_anchor_present: true
            },
            aac_present: false,
            attestation_nonce_present: true,
            bloks_versioning_id_present: true,
            usdid: { attempted: true, registered: false },
            app_version: '459.1.0.56.68',
            version_code: '1141578544',
            final_leg: 'legacy',
            send: {
                status_fail: true,
                challenge_present: false,
                fallback_marker_present: true,
                error_type: 'needs_upgrade',
                markers: ['CAA_LOGIN_FALLBACK:fallback_triggered']
            }
        })
        assert.ok(!JSON.stringify(clean).includes('secreto'))
        assert.ok(!JSON.stringify(clean).includes('segredo'))
    })

    it('labels requests with closed names and drops free-form paths', () => {
        assert.equal(liveSmokeRequestLabel('/graphql_www'), 'usdid/registration')
        assert.equal(
            liveSmokeRequestLabel(
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/'
            ),
            'caa/process_client_data'
        )
        assert.equal(
            liveSmokeRequestLabel(
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ),
            'caa/send_login_request'
        )
        assert.equal(liveSmokeRequestLabel('users/123456789/info/'), 'other')
        assert.ok(!liveSmokeRequestLabel('users/123456789/info/').includes('123456789'))
    })

    it('labels post-send two-factor and challenge steps with closed names', () => {
        const cases: ReadonlyArray<readonly [string, string]> = [
            [
                'bloks/async_action/com.bloks.www.ap.two_step_verification.entrypoint_async/',
                'two_factor/entrypoint'
            ],
            [
                'bloks/apps/com.bloks.www.ap.two_step_verification.code_entry/',
                'two_factor/code_entry'
            ],
            [
                'bloks/async_action/com.bloks.www.ap.two_step_verification.code_entry_async/',
                'two_factor/code_entry_async'
            ],
            [
                'bloks/apps/com.bloks.www.ap.two_step_verification.challenge_picker/',
                'two_factor/challenge_picker'
            ],
            [
                'bloks/async_action/com.bloks.www.bloks.ap.two_step_verification.challenge_picker.async/',
                'two_factor/challenge_picker_async'
            ],
            [
                'bloks/apps/com.bloks.www.ap.two_step_verification.approve_from_another_device/',
                'two_factor/approve_from_another_device'
            ],
            [
                'bloks/async_action/com.bloks.www.ap.two_step_verification.approve_from_another_device_async/',
                'two_factor/approve_poll'
            ],
            [
                'bloks/async_action/com.bloks.www.ap.two_step_verification.poll_approval.async/',
                'two_factor/approve_poll'
            ],
            ['bloks/apps/com.bloks.www.two_step_verification.entrypoint/', 'two_factor/entrypoint'],
            [
                'bloks/apps/com.bloks.www.two_step_verification.method_picker/',
                'two_factor/method_picker'
            ],
            [
                'bloks/async_action/com.bloks.www.two_step_verification.method_picker.navigation.async/',
                'two_factor/method_picker_async'
            ],
            [
                'bloks/async_action/com.bloks.www.two_step_verification.verify_code.async/',
                'two_factor/verify_code'
            ],
            [
                'bloks/apps/com.instagram.challenge.navigation.take_challenge/',
                'challenge/take_challenge'
            ],
            ['accounts/two_factor_login/', 'legacy/two_factor_login']
        ]
        for (const [endpoint, label] of cases) {
            assert.equal(liveSmokeRequestLabel(endpoint), label, endpoint)
        }
    })

    it('keeps only allow-listed two-factor markers in the CAA outcome', async () => {
        const { sanitizeCaaOutcome } =
            await import('@examples/autenticacao/exemplos/smoke-ao-vivo.js')
        const clean = sanitizeCaaOutcome({
            logged_in: false,
            caa_stage: 'two_factor',
            screen: 'unavailable',
            methods: ['EMAIL', 'SMS', 'segredo'],
            step: 'approve_poll',
            http_status: 404,
            context_present: true,
            gate: 'approval_poll_action',
            approval_poll: {
                outcome: 'poll_action_missing',
                step: 'approve_from_another_device',
                polls: 0,
                action_present: false,
                action_kind: 'two_step_async',
                action_suffix: 'timer_async',
                candidate_count: 1,
                candidate_usable: false,
                ambiguous: false,
                candidate_kinds: ['two_step_async', 'segredo_async'],
                async_action_count: 1,
                params_refreshed: false,
                endpoint: 'bloks/async_action/segredo/',
                param_presence: {
                    context_data_present: true,
                    screen_id_present: false,
                    aac_present: true,
                    device_id_present: false,
                    expression_params_present: true,
                    context_data: 'ctx-secreto'
                },
                presence: {
                    number_match_present: true,
                    async_action_present: true,
                    poll_action_present: false,
                    context_data_literal_present: 'segredo'
                }
            },
            two_step_verification_context: 'ctx-secreto',
            context_data: 'ctx-secreto'
        })
        assert.deepEqual(clean, {
            logged_in: false,
            caa_stage: 'two_factor',
            screen: 'unavailable',
            methods: ['EMAIL', 'SMS'],
            step: 'approve_poll',
            http_status: 404,
            context_present: true,
            gate: 'approval_poll_action',
            approval_poll: {
                outcome: 'poll_action_missing',
                step: 'approve_from_another_device',
                polls: 0,
                action_present: false,
                action_kind: 'two_step_async',
                action_suffix: 'timer_async',
                candidate_count: 1,
                candidate_usable: false,
                ambiguous: false,
                candidate_kinds: ['two_step_async'],
                async_action_count: 1,
                params_refreshed: false,
                param_presence: {
                    context_data_present: true,
                    screen_id_present: false,
                    aac_present: true,
                    device_id_present: false,
                    expression_params_present: true
                },
                presence: {
                    number_match_present: true,
                    async_action_present: true,
                    poll_action_present: false
                }
            }
        })
        assert.ok(!JSON.stringify(clean).includes('secreto'))
        // A free-form suffix is not a closed class and never survives.
        const freeSuffix = sanitizeCaaOutcome({
            approval_poll: { outcome: 'pending', action_suffix: 'segredo_async' }
        })
        assert.ok(!JSON.stringify(freeSuffix).includes('segredo'))
    })
})
