import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { describe, it } from 'node:test'
import type { SessionData } from '../../../domain/types/session.js'
import type { RequestContext } from '../../../infrastructure/http/private-api.js'
import { TwoFactorRequired } from '../../../domain/errors.js'
import { AuthCoordinator } from '../auth-coordinator.js'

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
        appVersion: '449.0.0.52.84',
        versionCode: '1079242191',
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

const makeApi = (responses: Record<string, JsonRecord>, calls: string[]) => {
    const context = { lastHeaders: encryptionHeaders() }
    return {
        context,
        request: async (endpoint: string) => {
            calls.push(endpoint)
            if (endpoint === 'launcher/sync/') return {}
            const response = responses[endpoint]
            if (!response) throw new Error(`Unexpected endpoint: ${endpoint}`)
            return response
        }
    }
}

const coordinatorFor = (api: unknown, context: RequestContext, session: SessionData) =>
    new AuthCoordinator({
        api: api as never,
        context,
        session,
        logger,
        persist: async () => undefined,
        clearPersistence: async () => undefined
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
})
