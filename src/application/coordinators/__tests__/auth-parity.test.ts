import assert from 'node:assert/strict'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { makeApi, makeRequestContext, makeSession } from '../../../__tests__/factories.js'
import { createNoopLogger } from '@application/ports/logger.js'
import { CaptchaChallengeRequired, InstagramError } from '@domain/errors.js'
import type { SessionData } from '@domain/types/session.js'
import { AuthCoordinator } from '@application/coordinators/auth-coordinator.js'
import { AuthExtraCoordinator } from '@application/coordinators/auth-extra-coordinator.js'
import { AuthFlowCoordinator } from '@application/coordinators/auth-flow-coordinator.js'

const makeAuth = (
    handler: Parameters<typeof makeApi>[0] = { status: 'ok' },
    session: SessionData = makeSession()
) => {
    const { api, calls } = makeApi(handler)
    const context = makeRequestContext()
    context.cookies = session.cookies
    context.uuids = session.uuids
    const imported: Array<string | Record<string, unknown>> = []
    const auth = new AuthCoordinator({
        api,
        context,
        session,
        logger: createNoopLogger(),
        persist: async () => undefined,
        clearPersistence: async () => undefined,
        importSettings: async (settings) => {
            imported.push(settings)
            if (typeof settings === 'object') {
                if (typeof settings.username === 'string') session.username = settings.username
                if (settings.cookies && typeof settings.cookies === 'object') {
                    session.cookies = settings.cookies as Record<string, string>
                    context.cookies = session.cookies
                }
            }
        }
    })
    return { auth, api, calls, context, session, imported }
}

const makeFlow = (handler: Parameters<typeof makeApi>[0], session: SessionData = makeSession()) => {
    const { api, calls } = makeApi(handler)
    const context = makeRequestContext()
    context.cookies = session.cookies
    context.uuids = session.uuids
    const flow = new AuthFlowCoordinator({ api, context, session, logger: createNoopLogger() })
    return { flow, calls, context, session }
}

describe('USDID registration diagnostic', () => {
    it('records GraphQL error code 4789001 without retaining the message', async () => {
        const { flow } = makeFlow(async () => ({
            errors: [
                {
                    code: 4789001,
                    error_type: 'usdid_rejected',
                    message: 'rejected for secret-device-token'
                }
            ],
            data: {}
        }))
        assert.equal(await flow.usdidRegister(), false)
        const outcome = flow.lastUsdidRegistrationOutcome()
        assert.deepEqual(outcome, {
            attempted: true,
            registered: false,
            graphqlErrorCode: 4789001,
            errorType: 'usdid_rejected'
        })
        assert.ok(!JSON.stringify(outcome).includes('secret-device-token'))
        assert.ok(Object.isFrozen(outcome))
    })

    it('records success and accepts a numeric-string error code', async () => {
        const ok = makeFlow(async () => ({
            data: { xfb_usdid_registration: { success: true } }
        }))
        assert.equal(await ok.flow.usdidRegister(), true)
        assert.deepEqual(ok.flow.lastUsdidRegistrationOutcome(), {
            attempted: true,
            registered: true
        })

        const rejected = makeFlow(async () => ({
            errors: [{ code: '4789001', message: 'nope' }]
        }))
        assert.equal(await rejected.flow.usdidRegister(), false)
        assert.equal(rejected.flow.lastUsdidRegistrationOutcome()?.graphqlErrorCode, 4789001)
    })

    it('propagates HTTP failures after recording the status', async () => {
        const { flow } = makeFlow(async () => {
            throw new InstagramError('throttled', { error_type: 'rate_limit' }, 429)
        })
        await assert.rejects(flow.usdidRegister(), /throttled/)
        assert.deepEqual(flow.lastUsdidRegistrationOutcome(), {
            attempted: true,
            registered: false,
            httpStatus: 429,
            errorType: 'rate_limit'
        })
    })

    it('marks an already-registered identity as not attempted in preflight', async () => {
        const session = makeSession()
        ;(session as Record<string, unknown>).usdidRegistered = true
        const { flow } = makeFlow(async () => ({ status: 'ok' }), session)
        assert.equal(await flow.caaLoginPrepare('user@example.com'), false)
        assert.deepEqual(flow.lastUsdidRegistrationOutcome(), {
            attempted: false,
            registered: true,
            alreadyRegistered: true
        })
        assert.equal(flow.lastCaaPreflightStage(), 'aac')
    })

    it('carries usdid outcome and preflight stage into caaInitialOutcome', async () => {
        const session = makeSession()
        session.userId = undefined
        const { auth } = makeAuth(async (call) => {
            if (call.endpoint === '/graphql_www') {
                return {
                    errors: [{ code: 4789001, message: 'secret reason' }],
                    data: {},
                    injected: 'drop-me'
                }
            }
            return { status: 'ok' }
        }, session)
        const error = await auth.login('someone', 'password').then(
            () => null,
            (caught: unknown) => caught
        )
        assert.ok(error instanceof InstagramError)
        assert.deepEqual(error.caaInitialOutcome?.usdid, {
            attempted: true,
            registered: false,
            graphqlErrorCode: 4789001
        })
        assert.equal(error.caaInitialOutcome?.preflight_stage, 'usdid')
        assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('secret'))
        assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('drop-me'))
        assert.equal(auth.lastUsdidRegistrationOutcome()?.graphqlErrorCode, 4789001)
    })

    it('names the exact CAA step that answered a bare 404', async () => {
        const session = makeSession()
        session.userId = undefined
        ;(session as Record<string, unknown>).usdidRegistered = true
        const { auth } = makeAuth(async (call) => {
            if (call.endpoint.includes('process_client_data_and_redirect')) {
                throw new InstagramError('Not Found', { status: 'fail' }, 404)
            }
            return { status: 'ok' }
        }, session)
        const error = await auth.login('someone', 'password').then(
            () => null,
            (caught: unknown) => caught
        )
        assert.ok(error instanceof InstagramError)
        assert.equal(error.status, 404)
        assert.equal(error.caaInitialOutcome?.status, 404)
        assert.equal(error.caaInitialOutcome?.caa_stage, 'process')
        assert.equal(error.caaInitialOutcome?.aac_present, false)
        assert.equal(error.caaInitialOutcome?.bloks_versioning_id_present, true)
        assert.deepEqual(error.caaInitialOutcome?.usdid, {
            attempted: false,
            registered: true,
            alreadyRegistered: true
        })
    })

    it('round-trips USDID settings and clears the cached header', () => {
        const { flow, context, session } = makeFlow(async () => ({ status: 'ok' }))
        assert.deepEqual(flow.getUsdidSettings(), {})
        context.usdidHeader = 'cached'
        assert.equal(
            flow.setUsdidSettings({
                usdid: 'id-1',
                kid: 'kid-1',
                private_key: 'pem-1',
                registered: true
            }),
            true
        )
        assert.deepEqual(flow.getUsdidSettings(), {
            usdid: 'id-1',
            kid: 'kid-1',
            private_key: 'pem-1',
            registered: true
        })
        assert.equal(context.usdidHeader, undefined)
        assert.equal((session as Record<string, unknown>).attestationChallengeNonce, '')
        assert.equal(flow.setUsdidSettings(), false)
        assert.deepEqual(flow.getUsdidSettings(), {})
    })
})

describe('auth session helpers', () => {
    it('exposes authorization, cookies, token, rank token and device', () => {
        const session = makeSession()
        session.cookies = { sessionid: 's1', csrftoken: 'c1' }
        session.authorizationData = { ds_user_id: '42', sessionid: 's1' }
        const { auth, context } = makeAuth({ status: 'ok' }, session)
        context.token = 'c1'
        assert.ok(auth.authorization().startsWith('Bearer IGT:2:'))
        assert.deepEqual(auth.cookieDict(), { sessionid: 's1', csrftoken: 'c1' })
        assert.equal(auth.token(), 'c1')
        assert.equal(auth.rankToken(), '42_uuid-1')
        const device = auth.device()
        assert.equal(typeof device.manufacturer, 'string')
        assert.equal(typeof device.androidVersion, 'number')
    })

    it('dumps and loads settings with owner-only permissions', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'igrafy-settings-'))
        try {
            const path = join(dir, 'settings.json')
            const session = makeSession()
            session.username = 'someone'
            session.cookies = { sessionid: 's1' }
            const { auth, context } = makeAuth({ status: 'ok' }, session)
            auth.setTimezoneName('America/Sao_Paulo')
            auth.setPushDisabled(true)
            assert.equal(await auth.dumpSettings(path), true)
            const handle = await open(path, 'r')
            let dumped: Record<string, unknown>
            try {
                assert.equal((await handle.stat()).mode & 0o777, 0o600)
                dumped = JSON.parse(await handle.readFile('utf8')) as Record<string, unknown>
            } finally {
                await handle.close()
            }
            assert.equal(dumped.username, 'someone')
            assert.equal(dumped.timezoneName, 'America/Sao_Paulo')
            assert.equal(dumped.pushDisabled, true)

            const restored = makeAuth({ status: 'ok' })
            const loaded = await restored.auth.loadSettings(path)
            assert.equal(loaded.username, 'someone')
            assert.equal(restored.context.timezoneName, 'America/Sao_Paulo')
            assert.equal(restored.context.pushDisabled, true)
            assert.equal(context.timezoneName, 'America/Sao_Paulo')
        } finally {
            await rm(dir, { recursive: true, force: true })
        }
    })

    it('relogin returns a valid stored session and otherwise needs the password', async () => {
        const session = makeSession()
        session.username = 'someone'
        session.cookies = { sessionid: '1234567890-session' }
        const valid = makeAuth(async () => ({ user: { pk: 42, username: 'someone' } }), session)
        const result = await valid.auth.relogin()
        assert.equal(result.userId, '42')

        const staleSession = makeSession()
        staleSession.username = 'someone'
        staleSession.cookies = { sessionid: '1234567890-session' }
        const stale = makeAuth(async () => {
            throw new InstagramError('invalid session', {}, 401)
        }, staleSession)
        await assert.rejects(stale.auth.relogin(), /requires the account password/)
    })

    it('syncs launcher and contact-point prefill on their routes', async () => {
        const { auth, calls } = makeAuth({ status: 'ok' })
        await auth.syncLauncher()
        await auth.syncLauncher(true)
        await auth.setContactPointPrefill()
        assert.equal(calls[0]?.endpoint, 'launcher/sync/')
        assert.equal(calls[0]?.options.data?._uid, '42')
        assert.equal(calls[1]?.options.login, true)
        assert.equal(calls[1]?.options.data?._uid, undefined)
        assert.equal(calls[2]?.endpoint, 'accounts/contact_point_prefill/')
        assert.deepEqual(calls[2]?.options.data, { phone_id: 'phone-1', usage: 'prefill' })
    })

    it('fetches the timeline feed as a raw JSON body and remembers seen posts', async () => {
        const { auth, calls, context } = makeAuth(async () => ({
            status: 'ok',
            feed_items: [{ media: { id: 'm1_42' } }, { media: { id: 'm2_42' } }]
        }))
        context.timezoneName = 'America/Sao_Paulo'
        auth.setPushDisabled(true)
        await auth.getTimelineFeed()
        assert.equal(calls[0]?.endpoint, 'feed/timeline/')
        const first = JSON.parse(String(calls[0]?.options.body)) as Record<string, unknown>
        assert.equal(first.reason, 'pull_to_refresh')
        assert.equal(first.is_pull_to_refresh, '1')
        assert.equal(first.device_timezone_name, 'America/Sao_Paulo')
        assert.equal(first.push_disabled, 'true')
        assert.equal(first.seen_posts, undefined)

        await auth.getTimelineFeed({ maxId: 'cursor-1' })
        const second = JSON.parse(String(calls[1]?.options.body)) as Record<string, unknown>
        assert.equal(second.reason, 'pagination')
        assert.equal(second.max_id, 'cursor-1')
        assert.equal(second.seen_posts, 'm1_42,m2_42')
        assert.ok(String(second.feed_view_info).includes('m1_42'))
    })

    it('runs the post-login flow (reels tray then timeline)', async () => {
        const { auth, calls } = makeAuth({ status: 'ok', feed_items: [] })
        assert.equal(await auth.loginFlow(), true)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['feed/reels_tray/', 'feed/timeline/']
        )
        assert.equal(calls[0]?.options.data?.reason, 'cold_start')
    })

    it('applies app profiles, seeded picks and user-agent resets', () => {
        const { auth, context, session } = makeAuth({ status: 'ok' })
        assert.equal(auth.setApp('448.0.0.0.20'), true)
        assert.equal(session.deviceSettings.appVersion, '448.0.0.0.20')
        assert.ok(context.userAgent.includes('448.0.0.0.20'))
        assert.throws(() => auth.setApp('999.0.0.0.0'), /Unknown app_version/)
        const before = session.deviceSettings.appVersion
        auth.setApp(undefined, { seed: 'stable-seed' })
        const seeded = session.deviceSettings.appVersion
        auth.setApp(before)
        auth.setApp(undefined, { seed: 'stable-seed' })
        assert.equal(session.deviceSettings.appVersion, seeded)

        auth.setUserAgent('custom-agent')
        assert.equal(context.userAgent, 'custom-agent')
        const oldUuid = session.uuids.uuid
        auth.setUserAgent('', true)
        assert.notEqual(session.uuids.uuid, oldUuid)
        assert.ok(context.userAgent.startsWith('Instagram '))
    })

    it('applies retry config and rejects unsupported transports', () => {
        const { auth, context } = makeAuth({ status: 'ok' })
        assert.equal(
            auth.setRetryConfig({
                requestTimeout: 5000,
                publicRequestRetriesCount: 3,
                sessionRetryStatuses: [429, 503]
            }),
            true
        )
        assert.equal(context.requestTimeout, 5000)
        assert.equal(context.publicRetries, 3)
        assert.notEqual(context.retries, 3)
        assert.deepEqual(context.sessionRetry?.statuses, [429, 503])
        assert.throws(() => auth.setRetryConfig({ publicTransport: 'curl' }), /pinned/)
        assert.throws(
            () => auth.setRetryConfig({ publicTransportImpersonate: 'chrome' }),
            /impersonation/
        )
        assert.throws(() => auth.setRetryConfig({ publicRequestRetriesCount: 99 }), TypeError)
    })

    it('never weakens TLS verification through setTlsVerify', () => {
        const { auth } = makeAuth({ status: 'ok' })
        assert.equal(auth.setTlsVerify(true), true)
        assert.throws(() => auth.setTlsVerify(false), /cannot be disabled/)
        assert.throws(() => auth.setTlsVerify('/path/to/ca.pem'), /custom fetchImpl/)
    })

    it('mirrors private setters into session and context', () => {
        const { auth, context, session } = makeAuth({ status: 'ok' })
        auth.setCountryCode(55)
        auth.setTimezoneName('America/Sao_Paulo')
        auth.setPushDisabled()
        auth.setIgURur('"rur-value"')
        auth.setIgWwwClaim('claim-value')
        assert.equal(context.countryCode, 55)
        assert.equal(context.timezoneName, 'America/Sao_Paulo')
        assert.equal(context.pushDisabled, true)
        assert.equal(session.igURur, 'rur-value')
        assert.equal(context.igURur, 'rur-value')
        assert.equal(session.igWwwClaim, 'claim-value')
        assert.throws(() => auth.setCountryCode(0), TypeError)
    })

    it('resolves captcha through the configured handler only', async () => {
        const { auth } = makeAuth({ status: 'ok' })
        await assert.rejects(auth.captchaResolve({ siteKey: 'k' }), CaptchaChallengeRequired)
        auth.setCaptchaHandler(async (challenge) => {
            assert.equal(challenge.challenge?.sitekey, 'k')
            return 'token-1'
        })
        assert.equal(await auth.captchaResolve({ siteKey: 'k' }), 'token-1')
        auth.setCaptchaHandler(async () => null)
        await assert.rejects(auth.captchaResolve(), /did not return a valid token/)
        auth.setCaptchaHandler(null)
        await assert.rejects(auth.captchaResolve(), /No captcha handler/)
    })
})

describe('bloks and attestation helpers', () => {
    const makeExtra = (handler: Parameters<typeof makeApi>[0] = { status: 'ok' }) => {
        const { api, calls } = makeApi(handler)
        const session = makeSession()
        const context = makeRequestContext()
        context.cookies = session.cookies
        context.uuids = session.uuids
        const extra = new AuthExtraCoordinator({ api, context, session })
        return { extra, calls, context, session }
    }

    it('runs bloks apps and async actions with the compact payload', async () => {
        const { extra, calls, session } = makeExtra()
        await extra.bloksApp('com.example.app', { a: 1 })
        await extra.bloksAsyncAction('com.example.action', { b: 2 }, { login: true })
        assert.equal(calls[0]?.endpoint, 'bloks/apps/com.example.app/')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(calls[0]?.options.data?.params, JSON.stringify({ a: 1 }))
        assert.equal(
            calls[0]?.options.data?.bloks_versioning_id,
            session.deviceSettings.bloksVersioningId
        )
        assert.equal(calls[1]?.endpoint, 'bloks/async_action/com.example.action/')
        assert.equal(calls[1]?.options.login, true)
        assert.equal(
            calls[1]?.options.headers?.['X-FB-Friendly-Name'],
            'IgApi: bloks/async_action/com.example.action/'
        )
    })

    it('runs bloks GraphQL apps with nested params', async () => {
        const { extra, calls } = makeExtra()
        await extra.bloksGraphqlApp('com.example.app', { a: 1 }, 'doc-1')
        assert.equal(calls[0]?.endpoint, '/graphql_www')
        assert.equal(calls[0]?.options.url, 'https://b.i.instagram.com/graphql_www')
        const body = new URLSearchParams(String(calls[0]?.options.body))
        assert.equal(body.get('client_doc_id'), 'doc-1')
        assert.equal(body.get('fb_api_req_friendly_name'), 'IGBloksAppRootQuery-com.example.app')
        const variables = JSON.parse(String(body.get('variables'))) as {
            params: { params: string; app_id: string }
        }
        assert.equal(variables.params.app_id, 'com.example.app')
        assert.deepEqual(JSON.parse(JSON.parse(variables.params.params).params as string), {
            a: 1
        })
    })

    it('takes bloks challenges and links reels shares', async () => {
        const { extra, calls } = makeExtra()
        await extra.bloksChallengeTakeChallenge({ challengeContext: 'ctx', choice: 0 })
        assert.equal(
            calls[0]?.endpoint,
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/'
        )
        assert.equal(calls[0]?.options.data?.challenge_context, 'ctx')
        assert.equal(calls[0]?.options.data?.choice, '0')
        assert.equal(calls[0]?.options.data?.has_follow_up_screens, '0')

        await extra.bloksFxcalLinkReelsShare()
        assert.equal(calls[1]?.endpoint, 'bloks/async_action/com.bloks.www.fxcal.link.async/')
        const params = JSON.parse(String(calls[1]?.options.data?.params)) as {
            server_params: Record<string, unknown>
        }
        assert.equal(params.server_params.flow, 'ig_fb_reels_composer_rowshare')
        assert.equal(params.server_params.logging_event, 'linking_flow_initiated')
        assert.deepEqual(params.server_params.native_auth_data, [])
    })

    it('requests keystore attestation and retains the nonces', async () => {
        const { extra, calls, session } = makeExtra(async () => ({
            status: 'ok',
            challenge_nonce: 'nonce-1',
            key_nonce: 'key-1'
        }))
        const response = await extra.attestationCreateAndroidKeystore('hash-1')
        assert.equal(response.challenge_nonce, 'nonce-1')
        assert.equal(calls[0]?.endpoint, 'attestation/create_android_keystore/')
        assert.equal(calls[0]?.options.data?.key_hash, 'hash-1')
        assert.equal(calls[0]?.options.data?.app_scoped_device_id, 'uuid-1')
        assert.equal((session as Record<string, unknown>).attestationChallengeNonce, 'nonce-1')
        assert.equal((session as Record<string, unknown>).attestationKeyNonce, 'key-1')
    })
})
