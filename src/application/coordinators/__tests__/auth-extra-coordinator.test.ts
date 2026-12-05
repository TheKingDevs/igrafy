import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { DeviceSettings } from '@domain/types/device.js'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import {
    AuthExtraCoordinator,
    base32Decode,
    generateTotp
} from '@application/coordinators/auth-extra-coordinator.js'

interface RecordedCall {
    readonly endpoint: string
    readonly data: Record<string, unknown>
    readonly options: Record<string, unknown>
}

const makeDevice = (): DeviceSettings => ({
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
})

const makeHarness = (response: Record<string, unknown> = { status: 'ok' }) => {
    const calls: RecordedCall[] = []
    const api = {
        headers: () => ({}),
        request: async (
            endpoint: string,
            data: Record<string, unknown> = {},
            options: Record<string, unknown> = {}
        ) => {
            calls.push({ endpoint, data, options })
            return response
        }
    }
    const device = makeDevice()
    const session: SessionData = {
        version: 1,
        cookies: {},
        userId: '42',
        token: 'csrf-token',
        deviceSettings: device,
        uuids: {
            phoneId: 'phone-1',
            uuid: 'uuid-1',
            clientSessionId: 'session-1',
            advertisingId: 'adid-1',
            androidDeviceId: 'android-1',
            requestId: 'request-1',
            traySessionId: 'tray-1'
        }
    }
    const context = {
        locale: 'en_US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: -14400,
        userAgent: 'agent',
        device: { ...device },
        uuids: session.uuids,
        cookies: {},
        token: 'csrf-token',
        userId: '42',
        requestTimeout: 10000,
        retries: 0,
        lastJson: {},
        logger: {
            debug: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined
        }
    } as unknown as RequestContext

    const coordinator = new AuthExtraCoordinator({ api: api as never, context, session })
    return { coordinator, calls, context, session }
}

const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('base32Decode and generateTotp', () => {
    it('decodes padded base32 locally', () => {
        assert.equal(base32Decode('JBSWY3DPEE======').toString('utf8'), 'Hello!')
        assert.equal(base32Decode('').length, 0)
        assert.throws(() => base32Decode('not base32!'), /Invalid base32 character/)
    })

    it('matches the fixed RFC 6238 SHA-1 vectors', () => {
        assert.equal(generateTotp(secret, 59), '287082')
        assert.equal(generateTotp(secret, 1111111109), '081804')
        assert.equal(generateTotp(secret.toLowerCase(), 1111111111), '050471')
        assert.equal(generateTotp(secret, 1234567890), '005924')
    })

    it('exposes the pure helper on the coordinator and rejects invalid time', () => {
        const { coordinator } = makeHarness()
        assert.equal(coordinator.generateTotp(secret, 59), '287082')
        assert.throws(() => generateTotp(secret, -1), /non-negative/)
    })
})

describe('AuthExtraCoordinator auth helpers', () => {
    it('runs the pre-login steps and returns their merged raw JSON', async () => {
        const { coordinator, calls } = makeHarness({ status: 'ok', extra: 1 })
        const result = await coordinator.preLoginFlow()

        assert.deepEqual(result, { status: 'ok', extra: 1 })
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'accounts/read_msisdn_header/',
                'accounts/mobile_login_set/',
                'accounts/contact_point_prefill/',
                'launcher/sync/',
                'qe/sync/'
            ]
        )
        assert.equal(calls[0]?.options.login, true)
        assert.equal((calls[0]?.options.headers as Record<string, string>)['X-DEVICE-ID'], 'uuid-1')
        assert.equal(calls[0]?.data._uuid, 'uuid-1')
    })

    it('skips a failing pre-login step', async () => {
        const warnings: string[] = []
        const calls: string[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string) => {
                calls.push(endpoint)
                if (endpoint === 'accounts/mobile_login_set/') throw new Error('unavailable')
                return { status: 'ok' }
            }
        }
        const { session, context } = makeHarness()
        const coordinator = new AuthExtraCoordinator({
            api: api as never,
            context,
            session,
            logger: {
                debug: () => undefined,
                info: () => undefined,
                warn: (message: string) => warnings.push(message),
                error: () => undefined
            }
        })

        assert.deepEqual(await coordinator.preLoginFlow(), { status: 'ok' })
        assert.equal(calls.length, 5)
        assert.equal(warnings.length, 1)
    })

    it('sends a normalized signup code request', async () => {
        const { coordinator, calls } = makeHarness()
        const result = await coordinator.sendSignupCode('1 555 1234')

        assert.deepEqual(result, { status: 'ok' })
        assert.equal(calls[0]?.endpoint, 'accounts/send_signup_sms_code/')
        assert.equal(calls[0]?.data.phone_number, '1+555+1234')
        assert.equal(calls[0]?.data.phone_id, 'phone-1')
        assert.equal(calls[0]?.data._uuid, 'uuid-1')
        assert.equal(calls[0]?.data.device_id, 'android-1')
    })

    it('submits phone and email signups to their respective endpoints', async () => {
        const phone = makeHarness()
        await phone.coordinator.signup('15551234', '123456', 'tester', 'secret-password')

        assert.equal(phone.calls[0]?.endpoint, 'accounts/create_validated/')
        assert.equal(phone.calls[0]?.data.verification_code, '123456')
        assert.equal(phone.calls[0]?.data.phone_number, '15551234')
        assert.equal(
            String(phone.calls[0]?.data.enc_password).startsWith('#PWD_INSTAGRAM:4:'),
            true
        )

        const email = makeHarness()
        await email.coordinator.signup(
            '15551234',
            '654321',
            'tester',
            'secret-password',
            'a@example.com'
        )

        assert.equal(email.calls[0]?.endpoint, 'accounts/create/')
        assert.equal(email.calls[0]?.data.email, 'a@example.com')
        assert.equal(email.calls[0]?.data.force_sign_up_code, '654321')
    })

    it('posts challenge fields and resets the checkpoint route', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.challengeResolve('https://i.instagram.com/challenge/42/abc/', {
            security_code: '123456'
        })
        await coordinator.challengeReset('/v1/challenge/42/abc/')

        assert.equal(calls[0]?.endpoint, '/v1/challenge/42/abc/')
        assert.equal(calls[0]?.options.method, 'POST')
        assert.equal((calls[0]?.data as Record<string, unknown>).security_code, '123456')
        assert.equal(calls[0]?.data._uuid, 'uuid-1')
        assert.equal(calls[1]?.endpoint, '/v1/challenge/reset/42/abc/')
        assert.equal(calls[1]?.options.method, 'POST')
    })

    it('uses GET for a challenge without fields', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.challengeResolve('challenge/42/abc/')
        assert.equal(calls[0]?.endpoint, '/v1/challenge/42/abc/')
        assert.equal(calls[0]?.options.method, 'GET')
    })

    it('wraps password recovery and password change', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.forgotPassword('tester@example.com')
        await coordinator.changePassword('old-password', 'new-password')

        assert.equal(calls[0]?.endpoint, 'accounts/account_recovery_send_ajax/')
        assert.equal(calls[0]?.data.email_or_username, 'tester@example.com')

        assert.equal(calls[1]?.endpoint, 'accounts/change_password/')
        assert.equal(calls[1]?.data._uid, '42')
        assert.equal(calls[1]?.data._csrftoken, 'csrf-token')
        assert.equal(String(calls[1]?.data.enc_old_password).startsWith('#PWD_INSTAGRAM:4:'), true)
        assert.equal(calls[1]?.data.enc_new_password1, calls[1]?.data.enc_new_password2)
    })

    it('keeps bloks and attestation wrappers raw', async () => {
        const { coordinator, calls } = makeHarness({ status: 'ok', nonce: 'n-1' })
        assert.deepEqual(
            await coordinator.bloksAction('com.instagram.challenge.take_challenge', { choice: 0 }),
            {
                status: 'ok',
                nonce: 'n-1'
            }
        )
        await coordinator.attestation('device-token')

        assert.equal(calls[0]?.endpoint, 'bloks/apps/com.instagram.challenge.take_challenge/')
        assert.equal(calls[0]?.data.choice, 0)
        assert.equal(calls[1]?.endpoint, 'attestation/create_android_keystore/')
        assert.equal(calls[1]?.data.key_hash, 'device-token')
        assert.equal(calls[1]?.options.signed, false)
    })

    it('updates locale and device on both context and session', () => {
        const { coordinator, context, session } = makeHarness()

        assert.equal(coordinator.updateLocale('pt_BR'), true)
        assert.equal(context.locale, 'pt_BR')
        assert.equal((session as Record<string, unknown>).locale, 'pt_BR')

        assert.equal(coordinator.updateDevice({ model: 'Pixel 9', androidRelease: '15' }), true)
        assert.equal(context.device.model, 'Pixel 9')
        assert.equal(session.deviceSettings.androidRelease, '15')
        assert.equal(session.deviceSettings.device, 'husky')
    })
})
