import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import {
    BadPassword,
    ChallengeRequired,
    ClientStatusFail,
    NeedsUpgradeError,
    RecaptchaChallengeForm,
    TwoFactorRequired
} from '@domain/errors.js'
import { AuthCoordinator } from '@application/coordinators/auth-coordinator.js'

type JsonRecord = Record<string, unknown>

const logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined
}

const makeSession = (): SessionData => ({
    version: 1,
    cookies: {},
    deviceSettings: {
        androidVersion: 34,
        androidRelease: '14',
        dpi: '480dpi',
        resolution: '1344x2992',
        manufacturer: 'Google/google',
        model: 'Pixel 8 Pro',
        device: 'husky',
        cpu: 'husky',
        appVersion: '459.1.0.56.68',
        versionCode: '1141578544',
        bloksVersioningId: 'bloks-hash'
    },
    uuids: {
        phoneId: 'phone-1',
        uuid: 'uuid-1',
        clientSessionId: 'session-1',
        advertisingId: 'adid-1',
        androidDeviceId: 'android-1',
        requestId: 'request-1',
        traySessionId: 'tray-1'
    }
})

const makeContext = (session: SessionData, headers: Headers): RequestContext =>
    ({
        locale: 'en_US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: -14400,
        userAgent: 'agent',
        device: session.deviceSettings,
        uuids: session.uuids,
        cookies: session.cookies,
        token: '',
        requestTimeout: 10000,
        retries: 0,
        lastJson: {},
        lastHeaders: headers,
        logger
    }) as unknown as RequestContext

const encryptionHeaders = (): Headers => {
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
    return new Headers({
        'ig-set-password-encryption-key-id': '1',
        'ig-set-password-encryption-pub-key': publicKey
    })
}

const caaPreflight = (): Record<string, JsonRecord> => ({
    '/graphql_www': {
        data: { ig_usdid_registration: { success: true } }
    },
    'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/': {
        layout: {
            bloks_payload: {
                data: [
                    {
                        data: {
                            key: 'CAA_ACCOUNT_ACCESS_CONTEXT:aac',
                            initial: 'aac-1'
                        }
                    }
                ]
            }
        }
    },
    'attestation/create_android_keystore/': {
        challenge_nonce: 'challenge-1',
        key_nonce: 'key-1'
    },
    'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/': { status: 'ok' }
})

const loginAction = (): string =>
    JSON.stringify({
        login_response: '{"status":"ok"}',
        headers: JSON.stringify({
            'IG-Set-Authorization': `Bearer:${Buffer.from(
                JSON.stringify({ ds_user_id: '42', sessionid: 'caa-session' })
            ).toString('base64')}`
        }),
        cookies: 'sessionid=caa-session; csrftoken=csrf-caa'
    })

const makeApi = (
    responses: Record<string, JsonRecord>,
    calls: string[],
    errors: Record<string, Error> = {}
) => {
    const context = { lastHeaders: encryptionHeaders() }
    return {
        context,
        headers: () => ({}),
        request: async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            const failure = errors[endpoint]
            if (failure) throw failure
            const response = responses[endpoint]
            if (!response) throw new Error(`Unexpected endpoint: ${endpoint}`)
            return response
        }
    }
}

const coordinatorFor = (
    api: PrivateApiPort,
    context: RequestContext,
    session: SessionData,
    resolveChallenge?: (
        challengeUrl: string,
        fields: Record<string, unknown>
    ) => Promise<Record<string, unknown>>
) =>
    new AuthCoordinator({
        api,
        context,
        session,
        logger,
        persist: async () => undefined,
        clearPersistence: async () => undefined,
        importSettings: async () => undefined,
        ...(resolveChallenge ? { resolveChallenge } : {})
    })

describe('AuthCoordinator CAA login', () => {
    it('logs in through Bloks CAA without calling the legacy endpoint', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: { bloks_payload: { action: loginAction() } }
        }
        const api = makeApi(responses, calls)

        const result = await coordinatorFor(api, context, session).login('tester', 'secret')

        assert.equal(result.userId, '42')
        assert.equal(result.sessionId, 'caa-session')
        assert.equal(session.username, 'tester')
        assert.equal(session.token, 'csrf-caa')
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('extractable session beats a fallback marker in the same payload', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        // Success branch referenced beside the fallback instruction,
        // authorization-only (no sessionid cookie issued).
        const authorizationOnly = JSON.stringify({
            login_response: '{"status":"ok","logged_in_user":{"pk":"42"}}',
            headers: JSON.stringify({
                'IG-Set-Authorization': `Bearer:${Buffer.from(
                    JSON.stringify({ ds_user_id: '42', sessionid: 'auth-only-session' })
                ).toString('base64')}`
            })
        })
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'ok',
            layout: {
                bloks_payload: {
                    data: [
                        { data: { key: 'CAA_LOGIN_FALLBACK:fallback_triggered' } },
                        { data: { action: 'login_success', payload: authorizationOnly } }
                    ]
                }
            }
        }
        const api = makeApi(responses, calls)

        const result = await coordinatorFor(api, context, session).login('tester', 'secret')

        assert.equal(result.userId, '42')
        assert.equal(result.sessionId, 'auth-only-session')
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('decodes an already-decoded login payload beside a bare reference', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        const bareReference = JSON.stringify({ login_response: '{"status":"ok"}' })
        const decoded = JSON.stringify({
            login_response: { status: 'ok', logged_in_user: { pk: 43 } },
            headers: {
                'ig-set-authorization': `Bearer:${Buffer.from(
                    JSON.stringify({ ds_user_id: '43', sessionid: 'decoded-session' })
                ).toString('base64')}`
            },
            cookies: { csrftoken: 'csrf-decoded' }
        })
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'ok',
            layout: {
                bloks_payload: {
                    data: [
                        { data: { key: 'CAA_LOGIN_FALLBACK:fallback_triggered' } },
                        { data: { action: 'login_success', first: bareReference, second: decoded } }
                    ]
                }
            }
        }
        const api = makeApi(responses, calls)

        const result = await coordinatorFor(api, context, session).login('tester', 'secret')

        assert.equal(result.userId, '43')
        assert.equal(result.sessionId, 'decoded-session')
        assert.equal(session.token, 'csrf-decoded')
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('reports a missing verification code as TwoFactorRequired', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'fail',
            two_step_verification_context: 'two-step-context'
        }
        const api = makeApi(responses, calls)

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => {
                assert.ok(error instanceof TwoFactorRequired)
                assert.equal(error.data.two_step_verification_context, 'two-step-context')
                return true
            }
        )
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('names the two-factor step when navigation after send returns 404', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        const entrypoint = 'com.bloks.www.ap.two_step_verification.entrypoint_async'
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'ok',
            context_data: 'foreign-ctx',
            layout: {
                bloks_payload: {
                    action:
                        `"${entrypoint}" (f4i (dkc "server_params") ` +
                        '(dkc (f4i (dkc "context_data") (dkc "entry-ctx"))))'
                }
            }
        }
        const api = makeApi(responses, calls, {
            [`bloks/async_action/${entrypoint}/`]: new ClientStatusFail('status fail', {}, 404)
        })

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => {
                assert.ok(error instanceof TwoFactorRequired)
                assert.equal(error.data.step, 'entrypoint')
                assert.equal(error.data.http_status, 404)
                assert.equal(error.data.context_present, true)
                assert.deepEqual(error.data.methods, [])
                assert.equal(error.caaInitialOutcome?.caa_stage, 'two_factor')
                assert.equal(error.caaInitialOutcome?.step, 'entrypoint')
                assert.equal(error.caaInitialOutcome?.http_status, 404)
                assert.equal(error.caaInitialOutcome?.context_present, true)
                assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('entry-ctx'))
                assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('foreign-ctx'))
                return true
            }
        )
        assert.equal(calls.at(-1), `bloks/async_action/${entrypoint}/`)
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('names the gate and preserves methods when the entrypoint screen stops navigation', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        const entrypoint = 'com.bloks.www.ap.two_step_verification.entrypoint_async'
        const approve = 'com.bloks.www.ap.two_step_verification.approve_from_another_device'
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'ok',
            layout: {
                bloks_payload: {
                    action:
                        `"${entrypoint}" (f4i (dkc "server_params") ` +
                        '(dkc (f4i (dkc "context_data") (dkc "entry-ctx"))))'
                }
            }
        }
        responses[`bloks/async_action/${entrypoint}/`] = {
            status: 'ok',
            layout: {
                bloks_payload: {
                    action: `(dqa "channel" "EMAIL") "${approve}"`
                }
            }
        }
        const api = makeApi(responses, calls)

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => {
                assert.ok(error instanceof TwoFactorRequired)
                assert.equal(error.data.gate, 'code_entry_context')
                assert.deepEqual(error.data.methods, ['EMAIL', 'AFAD'])
                assert.equal(error.caaInitialOutcome?.gate, 'code_entry_context')
                assert.deepEqual(error.caaInitialOutcome?.methods, ['EMAIL', 'AFAD'])
                assert.deepEqual(error.caaInitialOutcome?.presence, {
                    code_entry_anchor_present: false,
                    code_entry_async_anchor_present: false,
                    challenge_picker_anchor_present: false,
                    approve_anchor_present: true,
                    param_map_present: false,
                    context_data_literal_present: false
                })
                assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('entry-ctx'))
                return true
            }
        )
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('submits the selected SMS/EMAIL code through the public API on the login flow', async () => {
        const entrypoint = 'com.bloks.www.ap.two_step_verification.entrypoint_async'
        const picker = 'com.bloks.www.ap.two_step_verification.challenge_picker'
        const pickerAsync = 'com.bloks.www.bloks.ap.two_step_verification.challenge_picker.async'
        const codeEntry = 'com.bloks.www.ap.two_step_verification.code_entry'
        const codeEntryAsync = 'com.bloks.www.ap.two_step_verification.code_entry_async'
        const chainedMap = (appId: string, context: string): string =>
            `"${appId}" (f4i (dkc "context_data") (dkc "${context}"))`
        const chainedContext = (appId: string, context: string): string =>
            `"${appId}" (f4i (dkc "server_params") ` +
            `(dkc (f4i (dkc "context_data") (dkc "${context}"))))`
        const screen = (action: string): JsonRecord => ({
            status: 'ok',
            layout: { bloks_payload: { action } }
        })

        for (const method of ['SMS', 'EMAIL'] as const) {
            const session = makeSession()
            const context = makeContext(session, encryptionHeaders())
            const calls: string[] = []
            const responses = caaPreflight()
            responses[
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ] = screen(chainedContext(entrypoint, 'entry-ctx'))
            responses[`bloks/async_action/${entrypoint}/`] = screen(
                chainedMap(picker, 'picker-ctx')
            )
            responses[`bloks/apps/${picker}/`] = screen(
                chainedMap(pickerAsync, 'async-ctx') +
                    ' (dqa "channel" "EMAIL") (dqa "channel" "SMS")'
            )
            responses[`bloks/async_action/${pickerAsync}/`] = screen(
                chainedContext(codeEntryAsync, `submit-ctx-${method.toLowerCase()}`)
            )
            responses[`bloks/apps/${codeEntry}/`] = { status: 'ok' }
            responses[`bloks/async_action/${codeEntryAsync}/`] = {
                layout: { bloks_payload: { action: loginAction() } }
            }
            const api = makeApi(responses, calls)
            let persists = 0
            const coordinator = new AuthCoordinator({
                api,
                context,
                session,
                logger,
                persist: async () => {
                    persists += 1
                },
                clearPersistence: async () => undefined,
                importSettings: async () => undefined
            })

            await assert.rejects(
                () => coordinator.login('tester', 'secret'),
                (error: unknown) => error instanceof TwoFactorRequired
            )
            // One shared flow instance carries the pending state.
            assert.equal(coordinator.authFlow, coordinator.authFlow)

            const selection = await coordinator.selectTwoFactorMethod(method)
            assert.equal(selection.screen, 'code_entry')
            assert.equal(selection.method, method)

            const submit = await coordinator.submitTwoFactorCode('123456')
            assert.equal(submit.logged_in, true)
            assert.equal(session.userId, '42')
            assert.equal(session.cookies.sessionid, 'caa-session')
            assert.ok(persists >= 1)
            assert.deepEqual(calls.slice(-3), [
                `bloks/async_action/${pickerAsync}/`,
                `bloks/apps/${codeEntry}/`,
                `bloks/async_action/${codeEntryAsync}/`
            ])
        }
    })

    it('propagates CAA failures without an unconditional legacy fallback', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const api = makeApi({}, calls)

        await assert.rejects(() => coordinatorFor(api, context, session).login('tester', 'secret'))
        assert.ok(!calls.includes('accounts/login/'))
    })

    it('falls back only when CAA requests the legacy login', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_LOGIN_FALLBACK:accounts_login' } }]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                session.cookies.sessionid = 'legacy-session'
                session.cookies.csrftoken = 'csrf-legacy'
                return { status: 'ok', logged_in_user: { pk: 42, username: 'tester' } }
            }
            return originalRequest(endpoint)
        }

        const result = await coordinatorFor(api, context, session).login('tester', 'secret')

        assert.equal(result.sessionId, 'legacy-session')
        assert.ok(calls.includes('accounts/login/'))
    })
    it('creates and completes an assisted login link with sessionId', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const api = makeApi(
            {
                'users/54750828878/info/': { user: { pk: 54750828878, username: 'tester' } }
            },
            calls
        )
        const coordinator = coordinatorFor(api, context, session)

        const link = coordinator.createLoginLink({
            expiresInMs: 60_000,
            callbackUrl: 'https://example.com/callback'
        })
        assert.equal(link.status, 'pending')
        assert.ok(link.url.includes('igrafy_login_link='))
        assert.ok(link.url.includes('callback='))

        const done = await coordinator.completeLoginLink(link.id, {
            sessionId: '54750828878%3AYpTgN37HKnbxx9%3A10%3AAYtestsessionidvalue1234567890'
        })
        assert.equal(done.auth.userId, '54750828878')
        assert.equal(done.link.status, 'completed')
    })

    it('rejects expired assisted login links', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const coordinator = coordinatorFor(makeApi({}, []), context, session)
        const link = coordinator.createLoginLink({ expiresInMs: 30_000 })
        const internal = coordinator as unknown as {
            loginLinks: Map<string, { expiresAtMs: number; status: string }>
        }
        const rec = internal.loginLinks.get(link.id)
        if (rec) {
            rec.expiresAtMs = Date.now() - 1
            rec.status = 'pending'
        }
        await assert.rejects(
            () =>
                coordinator.completeLoginLink(link.id, {
                    sessionId: '54750828878%3AYpTgN37HKnbxx9%3A10%3AAYtestsessionidvalue1234567890'
                }),
            /expired/i
        )
    })

    it('rejects completion while assisted login link is in progress', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        let release: () => void = () => undefined
        const blocker = new Promise<void>((resolve) => {
            release = resolve
        })
        const api = {
            headers: () => ({}),
            request: async (endpoint: string) => {
                if (endpoint === 'accounts/current_user/?edit=true') {
                    await blocker
                    return { user: { pk: 54750828878, username: 'tester' } }
                }
                throw new Error(`unexpected endpoint: ${endpoint}`)
            }
        }
        const coordinator = coordinatorFor(api, context, session)
        const link = coordinator.createLoginLink({ expiresInMs: 60_000 })
        const first = coordinator.completeLoginLink(link.id, {
            sessionId: '54750828878%3AYpTgN37HKnbxx9%3A10%3AAYtestsessionidvalue1234567890'
        })
        await assert.rejects(
            () =>
                coordinator.completeLoginLink(link.id, {
                    sessionId: '54750828878%3AYpTgN37HKnbxx9%3A10%3AAYtestsessionidvalue1234567890'
                }),
            /in progress/i
        )
        release()
        const done = await first
        assert.equal(done.link.status, 'completed')
    })
})

describe('AuthCoordinator legacy login, retries and cleanup', () => {
    it('exposes the legacy login as a public flow without calling CAA', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const api = makeApi({}, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                session.cookies.sessionid = 'legacy-session'
                session.cookies.csrftoken = 'csrf-legacy'
                return { status: 'ok', logged_in_user: { pk: 42, username: 'tester' } }
            }
            return originalRequest(endpoint)
        }

        const result = await coordinatorFor(api, context, session).loginLegacy('tester', 'secret')

        assert.equal(result.sessionId, 'legacy-session')
        assert.ok(calls.includes('accounts/login/'))
        assert.ok(!calls.some((endpoint) => endpoint.includes('caa.login')))
    })

    it('retries CAA once after the legacy login rejects the password', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_LOGIN_FALLBACK:accounts_login' } }]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        let sendLoginAttempts = 0
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                throw new BadPassword('bad password', { error_type: 'bad_password' }, 400)
            }
            if (
                endpoint ===
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ) {
                sendLoginAttempts += 1
                if (sendLoginAttempts > 1) {
                    return { layout: { bloks_payload: { action: loginAction() } } }
                }
            }
            return originalRequest(endpoint)
        }

        const result = await coordinatorFor(api, context, session).login('tester', 'secret')

        assert.equal(result.userId, '42')
        assert.equal(result.sessionId, 'caa-session')
        assert.equal(sendLoginAttempts, 2)
    })

    it('retries CAA once after the legacy login reports needs_upgrade', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_LOGIN_FALLBACK:accounts_login' } }]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        let sendLoginAttempts = 0
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                throw new NeedsUpgradeError('needs upgrade', { error_type: 'needs_upgrade' }, 400)
            }
            if (
                endpoint ===
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ) {
                sendLoginAttempts += 1
                if (sendLoginAttempts > 1) {
                    return { layout: { bloks_payload: { action: loginAction() } } }
                }
            }
            return originalRequest(endpoint)
        }

        const result = await coordinatorFor(api, context, session).login(
            'tester',
            'secret',
            '123456'
        )

        assert.equal(result.userId, '42')
        assert.equal(sendLoginAttempts, 2)
    })

    it('retains the initial CAA outcome on the fallback error', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_LOGIN_FALLBACK:accounts_login' } }]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        let sendLoginAttempts = 0
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                throw new BadPassword('bad password', { error_type: 'bad_password' }, 400)
            }
            if (
                endpoint ===
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ) {
                sendLoginAttempts += 1
                if (sendLoginAttempts > 1) {
                    return { logged_in: false, reason: 'CAA login did not return a session' }
                }
            }
            return originalRequest(endpoint)
        }

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => {
                assert.ok(error instanceof BadPassword)
                assert.deepEqual(error.caaInitialOutcome, {
                    logged_in: false,
                    reason: 'CAA login did not return a session',
                    caa_stage: 'send',
                    aac_present: true,
                    attestation_nonce_present: true,
                    bloks_versioning_id_present: true,
                    usdid: { attempted: true, registered: true },
                    send: {
                        status_ok: false,
                        status_fail: false,
                        challenge_present: false,
                        checkpoint_present: false,
                        two_factor_present: false,
                        bloks_payload_present: true,
                        entrypoint_anchor_present: false,
                        code_entry_anchor_present: false,
                        picker_anchor_present: false,
                        approve_anchor_present: false,
                        login_success_anchor_present: false,
                        error_anchor_present: false,
                        login_response_present: false,
                        authorization_present: false,
                        sessionid_present: false,
                        ds_user_id_present: false,
                        logged_in_user_present: false,
                        markers: ['CAA_LOGIN_FALLBACK:accounts_login'],
                        fallback_marker_present: true
                    },
                    app_version: '459.1.0.56.68',
                    version_code: '1141578544',
                    final_leg: 'legacy',
                    retry_send: {
                        status_ok: false,
                        status_fail: false,
                        challenge_present: false,
                        checkpoint_present: false,
                        two_factor_present: false,
                        bloks_payload_present: false,
                        entrypoint_anchor_present: false,
                        code_entry_anchor_present: false,
                        picker_anchor_present: false,
                        approve_anchor_present: false,
                        login_success_anchor_present: false,
                        error_anchor_present: false,
                        login_response_present: false,
                        authorization_present: false,
                        sessionid_present: false,
                        ds_user_id_present: false,
                        logged_in_user_present: false,
                        fallback_marker_present: false
                    }
                })
                assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('caa-session'))
                return true
            }
        )
        assert.equal(sendLoginAttempts, 2)
    })

    it('names challenge and error shape in the sanitized send summary', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'fail',
            error_type: 'checkpoint_challenge_required',
            challenge: { url: 'https://example.invalid/challenge/secret-path' },
            layout: {
                bloks_payload: {
                    data: [
                        { data: { key: 'CAA_LOGIN_FALLBACK:fallback_triggered' } },
                        { data: { key: 'CAA_LOGIN_OCL_ERROR:dialog' } },
                        { data: { key: 'CAA_EVIL:../../etc/passwd' } }
                    ]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                throw new NeedsUpgradeError('needs upgrade', { error_type: 'needs_upgrade' }, 400)
            }
            return originalRequest(endpoint)
        }

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => {
                assert.ok(error instanceof NeedsUpgradeError)
                const send = error.caaInitialOutcome?.send as Record<string, unknown>
                assert.equal(send.status_fail, true)
                assert.equal(send.error_type, 'checkpoint_challenge_required')
                assert.equal(send.challenge_present, true)
                assert.equal(send.error_anchor_present, true)
                assert.equal(send.fallback_marker_present, true)
                assert.deepEqual(send.markers, [
                    'CAA_LOGIN_FALLBACK:fallback_triggered',
                    'CAA_LOGIN_OCL_ERROR:dialog'
                ])
                assert.equal(error.caaInitialOutcome?.final_leg, 'legacy')
                assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('secret-path'))
                assert.ok(!JSON.stringify(error.caaInitialOutcome).includes('passwd'))
                return true
            }
        )
    })

    it('names second-factor anchors without retaining their context', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    action: '(bk.action.bloks.OpenApp com.bloks.www.ap.two_step_verification.entrypoint_async (f4i context_data secret-ctx))'
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            return originalRequest(endpoint)
        }

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => {
                const outcome = (error as { caaInitialOutcome?: Record<string, unknown> })
                    .caaInitialOutcome
                const send = outcome?.send as Record<string, unknown> | undefined
                assert.equal(send?.entrypoint_anchor_present, true)
                assert.equal(send?.fallback_marker_present, false)
                assert.ok(!JSON.stringify(outcome).includes('secret-ctx'))
                return true
            }
        )
    })

    it('clears stale authorization when the stored session fails validation', async () => {
        const session = makeSession()
        session.userId = '42'
        session.cookies.sessionid = 'stored-session'
        session.authorization = 'Bearer stale'
        session.authorizationData = { ds_user_id: '42', sessionid: 'stored-session' }
        session.mid = 'mid-stale'
        session.igURur = 'rur-stale'
        session.igWwwClaim = 'claim-stale'
        const context = makeContext(session, encryptionHeaders())
        context.authorization = 'Bearer stale'
        context.authorizationData = session.authorizationData
        context.mid = 'mid-stale'
        context.igURur = 'rur-stale'
        context.igWwwClaim = 'claim-stale'
        const api = makeApi({}, [])

        await assert.rejects(() => coordinatorFor(api, context, session).login('tester', 'secret'))

        assert.equal(session.authorization, undefined)
        assert.equal(session.authorizationData, undefined)
        assert.equal(session.mid, undefined)
        assert.equal(session.igURur, undefined)
        assert.equal(session.igWwwClaim, undefined)
        assert.equal(context.authorization, undefined)
        assert.equal(context.mid, undefined)
        assert.equal(context.igURur, undefined)
        assert.equal(context.igWwwClaim, undefined)
    })

    it('clears obsolete headers on logout', async () => {
        const session = makeSession()
        session.userId = '42'
        session.cookies.sessionid = 'stored-session'
        session.authorization = 'Bearer stale'
        session.mid = 'mid-stale'
        session.igURur = 'rur-stale'
        session.igWwwClaim = 'claim-stale'
        const context = makeContext(session, encryptionHeaders())
        context.authorization = 'Bearer stale'
        context.mid = 'mid-stale'
        context.igURur = 'rur-stale'
        context.igWwwClaim = 'claim-stale'
        const api = makeApi({ 'accounts/logout/': { status: 'ok' } }, [])

        await coordinatorFor(api, context, session).logout()

        assert.equal(session.authorization, undefined)
        assert.equal(session.mid, undefined)
        assert.equal(session.igURur, undefined)
        assert.equal(session.igWwwClaim, undefined)
        assert.equal(context.authorization, undefined)
        assert.equal(context.mid, undefined)
        assert.equal(context.igURur, undefined)
        assert.equal(context.igWwwClaim, undefined)
        assert.deepEqual(session.cookies, {})
    })

    it('resolves a legacy challenge with the handler code', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_LOGIN_FALLBACK:accounts_login' } }]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                throw new ChallengeRequired('challenge_required', {
                    message: 'challenge_required',
                    challenge: { url: 'https://i.instagram.com/challenge/123/abc/' }
                })
            }
            return originalRequest(endpoint)
        }
        const seen: string[] = []
        const coordinator = coordinatorFor(api, context, session, async (challengeUrl, fields) => {
            seen.push(challengeUrl)
            assert.equal(fields.security_code, '123456')
            session.cookies.sessionid = 'challenge-session'
            session.cookies.csrftoken = 'csrf-challenge'
            return { status: 'ok', logged_in_user: { pk: 42, username: 'tester' } }
        })

        const result = await coordinator.login('tester', 'secret', '', {
            challengeCodeHandler: async (challenge) => {
                assert.equal(challenge.username, 'tester')
                assert.equal(challenge.challengeUrl, 'https://i.instagram.com/challenge/123/abc/')
                return '123456'
            }
        })

        assert.equal(result.sessionId, 'challenge-session')
        assert.deepEqual(seen, ['https://i.instagram.com/challenge/123/abc/'])
    })

    it('keeps the original challenge error when the handler declines', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_LOGIN_FALLBACK:accounts_login' } }]
                }
            }
        }
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (endpoint === 'accounts/login/') {
                throw new ChallengeRequired('challenge_required', {
                    message: 'challenge_required',
                    challenge: { url: 'https://i.instagram.com/challenge/123/abc/' }
                })
            }
            return originalRequest(endpoint)
        }
        let handlerCalls = 0
        const coordinator = coordinatorFor(api, context, session, async () => {
            throw new Error('resolveChallenge must not run when the handler declines')
        })

        await assert.rejects(
            () =>
                coordinator.login('tester', 'secret', '', {
                    challengeCodeHandler: async () => {
                        handlerCalls += 1
                        return null
                    }
                }),
            (error: unknown) => error instanceof ChallengeRequired
        )
        assert.equal(handlerCalls, 1)
    })

    it('retries CAA once with a captcha token from the handler', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        let sendLoginAttempts = 0
        let handlerCalls = 0
        const sendClientParams: JsonRecord[] = []
        api.request = async (endpoint: string, requestOptions?: JsonRecord) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (
                endpoint ===
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ) {
                sendLoginAttempts += 1
                const data = requestOptions?.data as JsonRecord | undefined
                const params = JSON.parse(String(data?.params)) as JsonRecord
                sendClientParams.push(params.client_input_params as JsonRecord)
                if (sendLoginAttempts === 1) {
                    throw new RecaptchaChallengeForm('challenge_required', {
                        message: 'challenge_required',
                        challenge: { type: 'recaptcha', url: 'https://example.com/captcha' }
                    })
                }
                return { layout: { bloks_payload: { action: loginAction() } } }
            }
            return originalRequest(endpoint)
        }

        const result = await coordinatorFor(api, context, session).login('tester', 'secret', '', {
            captchaHandler: async (challenge) => {
                handlerCalls += 1
                assert.equal(challenge.type, 'recaptcha')
                return 'captcha-token-1'
            }
        })

        assert.equal(result.userId, '42')
        assert.equal(handlerCalls, 1)
        assert.equal(sendLoginAttempts, 2)
        // Regression: the token must reach the send body on the retry —
        // and must not be present before any captcha was solved.
        assert.equal(sendClientParams.length, 2)
        // Before any captcha the lean send has no client_input_params
        // at all; on the retry the token is its only key.
        assert.equal(sendClientParams[0], undefined)
        assert.deepEqual(Object.keys(sendClientParams[1]!), ['captcha_token'])
        assert.equal(sendClientParams[1]?.captcha_token, 'captcha-token-1')
    })

    it('keeps the captcha error when no handler is configured', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const calls: string[] = []
        const responses = caaPreflight()
        const api = makeApi(responses, calls)
        const originalRequest = api.request.bind(api)
        api.request = async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            if (
                endpoint ===
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ) {
                throw new RecaptchaChallengeForm('challenge_required', {
                    message: 'challenge_required',
                    challenge: { type: 'recaptcha' }
                })
            }
            return originalRequest(endpoint)
        }

        await assert.rejects(
            () => coordinatorFor(api, context, session).login('tester', 'secret'),
            (error: unknown) => error instanceof RecaptchaChallengeForm
        )
    })

    it('recovers the username from the profile on loginBySessionId, tolerating failures', async () => {
        const session = makeSession()
        const context = makeContext(session, encryptionHeaders())
        const api = makeApi({}, [])

        const result = await coordinatorFor(api, context, session).loginBySessionId(
            '54750828878%3AYpTgN37HKnbxx9%3A10%3AAYtestsessionidvalue1234567890'
        )

        assert.equal(result.userId, '54750828878')
        assert.equal(result.username, null)
        assert.equal(session.username, undefined)
    })

    it('normalizes encoded and decoded sessionid to the same cookie', async () => {
        const encoded = '54750828878%3AYpTgN37HKnbxx9%3A10%3AAYtestsessionidvalue1234567890'
        const decoded = '54750828878:YpTgN37HKnbxx9:10:AYtestsessionidvalue1234567890'
        for (const input of [encoded, decoded, `  ${decoded}  `]) {
            const session = makeSession()
            const context = makeContext(session, encryptionHeaders())
            const result = await coordinatorFor(makeApi({}, []), context, session).loginBySessionId(
                input
            )
            assert.equal(session.cookies.sessionid, encoded)
            assert.equal(session.cookies.ds_user_id, '54750828878')
            assert.equal(session.authorizationData?.sessionid, encoded)
            assert.equal(result.sessionId, encoded)
        }
    })
})

describe('AuthCoordinator identity cleanup and post-login flow', () => {
    it('clears the previous identity when the username changes', async () => {
        const session = makeSession()
        session.username = 'previous'
        session.userId = '42'
        session.cookies = { sessionid: 'old-session', csrftoken: 'old-csrf' }
        session.cookieScopes = { sessionid: { domain: 'instagram.com', path: '/' } }
        session.authorization = 'Bearer old'
        session.mid = 'mid-old'
        session.igURur = 'rur-old'
        session.igWwwClaim = 'claim-old'
        const context = makeContext(session, encryptionHeaders())
        context.userId = '42'
        context.authorization = 'Bearer old'
        context.mid = 'mid-old'
        context.igURur = 'rur-old'
        context.igWwwClaim = 'claim-old'
        const calls: string[] = []
        const responses = caaPreflight()
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            layout: { bloks_payload: { action: loginAction() } }
        }
        const coordinator = coordinatorFor(makeApi(responses, calls), context, session)
        const result = await coordinator.login('tester', 'secret')
        assert.equal(result.sessionId, 'caa-session')
        assert.ok(!calls.includes('users/42/info/'))
        assert.equal(session.cookies.csrftoken, 'csrf-caa')
        assert.equal(session.mid, undefined)
        assert.equal(session.igURur, undefined)
        assert.equal(session.igWwwClaim, undefined)
    })

    it('discards cookies and identity headers when validation fails', async () => {
        const session = makeSession()
        session.username = 'tester'
        session.userId = '42'
        session.cookies = { sessionid: 'stored-session', csrftoken: 'csrf-stored' }
        session.cookieScopes = { sessionid: { domain: 'instagram.com', path: '/' } }
        session.igURur = 'rur-stale'
        session.igWwwClaim = 'claim-stale'
        const context = makeContext(session, encryptionHeaders())
        context.userId = '42'
        context.igURur = 'rur-stale'
        context.igWwwClaim = 'claim-stale'
        const api = makeApi({}, [])
        await assert.rejects(() => coordinatorFor(api, context, session).login('tester', 'secret'))
        assert.deepEqual(session.cookies, {})
        assert.deepEqual(session.cookieScopes, {})
        assert.equal(session.userId, undefined)
        assert.equal(context.userId, undefined)
        assert.equal(context.igURur, undefined)
        assert.equal(context.igWwwClaim, undefined)
    })

    it('paces the post-login flow and resolves its challenge only with a handler', async () => {
        const session = makeSession()
        session.username = 'tester'
        session.userId = '42'
        session.cookies = { sessionid: 'session-1', csrftoken: 'csrf-1' }
        const context = makeContext(session, encryptionHeaders())
        context.userId = '42'
        const sleeps: number[] = []
        context.postLoginDelayRange = [0.75, 3.75]
        context.loginPacing = {
            random: () => 1,
            sleep: async (ms) => {
                sleeps.push(ms)
            }
        }
        let trayAttempts = 0
        const api = {
            headers: () => ({}),
            request: async (endpoint: string) => {
                if (endpoint === 'feed/reels_tray/') {
                    trayAttempts += 1
                    if (trayAttempts === 1) {
                        throw new ChallengeRequired('challenge_required', {
                            message: 'challenge_required',
                            challenge: { url: 'https://i.instagram.com/challenge/123/abc/' }
                        })
                    }
                    return { status: 'ok' }
                }
                if (endpoint === 'feed/timeline/') return { status: 'ok', feed_items: [] }
                throw new Error(`Unexpected endpoint: ${endpoint}`)
            }
        }
        const resolved: string[] = []
        const coordinator = coordinatorFor(api, context, session, async (url, fields) => {
            resolved.push(url)
            assert.equal(fields.security_code, '654321')
            return { status: 'ok', logged_in_user: { pk: 42, username: 'tester' } }
        })
        assert.equal(
            await coordinator.loginFlow({ challengeCodeHandler: async () => '654321' }),
            true
        )
        assert.deepEqual(sleeps, [3750])
        assert.deepEqual(resolved, ['https://i.instagram.com/challenge/123/abc/'])
        assert.equal(trayAttempts, 2)
    })
})
