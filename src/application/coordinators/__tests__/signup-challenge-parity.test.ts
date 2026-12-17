import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeApi, makeRequestContext, makeSession } from '../../../__tests__/factories.js'
import {
    ChallengeError,
    ChallengeRedirection,
    ChallengeRequired,
    ChallengeSelfieCaptcha,
    ChallengeUnknownStep,
    FeedbackRequired,
    LegacyForceSetNewPasswordForm,
    RecaptchaChallengeForm,
    SelectContactPointRecoveryForm,
    SignupSpamError,
    SubmitPhoneNumberForm
} from '@domain/errors.js'
import type { SessionData } from '@domain/types/session.js'
import { SignupCoordinator } from '@application/coordinators/signup-coordinator.js'
import { SignupFlowCoordinator } from '@application/coordinators/signup-flow-coordinator.js'

const makeSignup = (
    handler: Parameters<typeof makeApi>[0] = { status: 'ok' },
    session: SessionData = makeSession()
) => {
    const { api, calls } = makeApi(handler)
    const context = makeRequestContext()
    context.cookies = session.cookies
    context.uuids = session.uuids
    session.username = 'someone'
    const signup = new SignupCoordinator({ api, context, session })
    const flow = new SignupFlowCoordinator({ api, context, session })
    return { signup, flow, calls, context, session }
}

describe('accountsCreate', () => {
    it('creates by email on the www domain with the legacy payload', async () => {
        const { signup, calls } = makeSignup()
        await signup.accountsCreate({
            username: 'newuser',
            password: 'secret-pass',
            email: 'new@example.com',
            signupCode: '123456',
            fullName: 'New User',
            year: 1990,
            month: 5,
            day: 4
        })
        assert.equal(calls[0]?.endpoint, 'accounts/create/')
        assert.equal(calls[0]?.options.domain, 'www.instagram.com')
        const data = calls[0]?.options.data ?? {}
        assert.equal(data.username, 'newuser')
        assert.equal(data.first_name, 'New User')
        assert.equal(data.email, 'new@example.com')
        assert.equal(data.force_sign_up_code, '123456')
        assert.equal(data.day, 4)
        assert.ok(String(data.enc_password).startsWith('#PWD_INSTAGRAM:4:'))
        assert.ok(String(data.sn_nonce).startsWith('new@example.com|'))
        assert.ok(/^\d{5}$/.test(String(data.jazoest)))
    })

    it('creates by phone on the validated route', async () => {
        const { signup, calls } = makeSignup()
        await signup.accountsCreate({
            username: 'newuser',
            password: 'secret-pass',
            phoneNumber: '+5511999999999',
            phoneCode: '654321'
        })
        assert.equal(calls[0]?.endpoint, 'accounts/create_validated/')
        assert.equal(calls[0]?.options.domain, undefined)
        assert.equal(calls[0]?.options.data?.phone_number, '+5511999999999')
        assert.equal(calls[0]?.options.data?.verification_code, '654321')
        assert.equal(calls[0]?.options.data?.has_sms_consent, 'true')
    })

    it('requires a contact point and maps spam feedback', async () => {
        const { signup } = makeSignup()
        await assert.rejects(
            signup.accountsCreate({ username: 'u', password: 'p' }),
            /email or phoneNumber/
        )
        const spam = makeSignup(async () => {
            throw new FeedbackRequired('feedback_required', {
                message: 'feedback_required',
                spam: true
            })
        })
        await assert.rejects(
            spam.signup.accountsCreate({
                username: 'u',
                password: 'p',
                email: 'e@example.com'
            }),
            SignupSpamError
        )
    })
})

describe('checkAgeEligibility', () => {
    it('returns the decoded body unchanged', async () => {
        const body = { status: 'ok', eligible: true, eligible_to_register: true }
        const { flow, calls, context } = makeSignup(async () => body)
        context.token = 'csrf-1'
        const result = await flow.checkAgeEligibility(4, 5, 1990)
        assert.deepEqual(result, body)
        assert.equal(calls[0]?.endpoint, 'consent/check_age_eligibility/')
        assert.deepEqual(calls[0]?.options.data, {
            _csrftoken: 'csrf-1',
            day: 4,
            year: 1990,
            month: 5
        })
        assert.equal(calls[0]?.options.signed, false)
    })

    it('validates the date locally before any request', async () => {
        const { flow, calls } = makeSignup()
        for (const [day, month, year] of [
            [31, 2, 1990],
            [1, 13, 1990],
            [0, 1, 1990],
            [1.5, 1, 1990],
            [1, 1, 2999],
            [29, 2, 2023]
        ] as const) {
            assert.throws(() => flow.checkAgeEligibility(day, month, year), TypeError)
        }
        assert.equal(calls.length, 0)
        await flow.checkAgeEligibility(29, 2, 2024)
        assert.equal(calls.length, 1)
    })
})

describe('signup challenge steps', () => {
    it('fetches challenge state with guid/device/context params', async () => {
        const { signup, calls } = makeSignup()
        await signup.challengeApi({
            api_path: '/challenge/42/abc/',
            challenge_context: 'ctx-1'
        })
        assert.equal(calls[0]?.endpoint, '/v1/challenge/42/abc/')
        assert.equal(calls[0]?.options.method, 'GET')
        assert.deepEqual(calls[0]?.options.params, {
            guid: 'uuid-1',
            device_id: 'android-1',
            challenge_context: 'ctx-1'
        })
    })

    it('submits the captcha token to the challenge route', async () => {
        const { signup, calls } = makeSignup()
        await signup.challengeCaptcha(
            {
                api_path: '/challenge/42/abc/',
                challengeType: 'RecaptchaChallengeForm',
                fields: { sitekey: 'site-key' }
            },
            async (challenge) => {
                assert.equal(challenge.challenge?.sitekey, 'site-key')
                return 'captcha-token'
            }
        )
        assert.equal(calls[0]?.endpoint, '/v1/challenge/42/abc/')
        assert.deepEqual(calls[0]?.options.data, { 'g-recaptcha-response': 'captcha-token' })
        await assert.rejects(
            signup.challengeCaptcha({ api_path: '/challenge/42/abc/', fields: {} }),
            /Malformed captcha/
        )
    })

    it('submits phone number and SMS code to the forward route', async () => {
        const { signup, calls } = makeSignup()
        const data = {
            navigation: { forward: '/challenge/42/abc/' },
            challenge_context: 'ctx-1'
        }
        await signup.challengeSubmitPhoneNumber(data, '+5511999999999')
        await signup.challengeVerifySmsCaptcha(data, '123456')
        assert.deepEqual(calls[0]?.options.data, {
            phone_number: '+5511999999999',
            challenge_context: 'ctx-1'
        })
        assert.deepEqual(calls[1]?.options.data, {
            security_code: '123456',
            challenge_context: 'ctx-1'
        })
    })

    it('drives captcha -> phone -> SMS code steps to completion', async () => {
        const responses: Array<Record<string, unknown>> = [
            {
                message: 'challenge_required',
                challenge: {
                    api_path: '/challenge/42/abc/',
                    challengeType: 'RecaptchaChallengeForm',
                    fields: { sitekey: 'site-key' }
                }
            },
            {
                challengeType: 'SubmitPhoneNumberForm',
                navigation: { forward: '/challenge/42/phone/' },
                challenge_context: 'ctx-1'
            },
            {
                challengeType: 'VerifySMSCodeFormForSMSCaptcha',
                navigation: { forward: '/challenge/42/code/' },
                challenge_context: 'ctx-1'
            },
            { status: 'ok' }
        ]
        const { signup, calls } = makeSignup(async () => responses.shift() ?? { status: 'ok' })
        const done = await signup.challengeFlow(
            { api_path: '/challenge/42/abc/', challenge_context: 'ctx-1' },
            {
                phoneNumber: '+5511999999999',
                captchaHandler: async () => 'captcha-token',
                codeHandler: async () => '123456'
            }
        )
        assert.equal(done, true)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                '/v1/challenge/42/abc/',
                '/v1/challenge/42/abc/',
                '/v1/challenge/42/phone/',
                '/v1/challenge/42/code/'
            ]
        )
    })

    it('fails clearly when the SMS code handler never supplies a code', async () => {
        const responses: Array<Record<string, unknown>> = [
            {
                challengeType: 'VerifySMSCodeFormForSMSCaptcha',
                navigation: { forward: '/challenge/42/code/' },
                challenge_context: 'ctx-1'
            }
        ]
        const { signup } = makeSignup(async () => responses.shift() ?? { status: 'ok' })
        await assert.rejects(
            signup.challengeFlow(
                { api_path: '/challenge/42/abc/', challenge_context: 'ctx-1' },
                { attempts: 2, codeHandler: async () => '' }
            ),
            ChallengeRequired
        )
    })
})

describe('handleChallengeResult', () => {
    it('returns verify-code forms and classifies the rest', () => {
        const { signup } = makeSignup()
        const verify = { challengeType: 'VerifySMSCodeForm' }
        assert.deepEqual(signup.handleChallengeResult({ challenge: verify }), verify)
        assert.throws(
            () =>
                signup.handleChallengeResult({
                    challengeType: 'SelectContactPointRecoveryForm',
                    errors: ['pick one']
                }),
            SelectContactPointRecoveryForm
        )
        assert.throws(
            () =>
                signup.handleChallengeResult({
                    challengeType: 'RecaptchaChallengeForm',
                    errors: ['bad captcha']
                }),
            RecaptchaChallengeForm
        )
        assert.throws(
            () => signup.handleChallengeResult({ challengeType: 'SubmitPhoneNumberForm' }),
            SubmitPhoneNumberForm
        )
        assert.throws(
            () => signup.handleChallengeResult({ type: 'CHALLENGE_REDIRECTION' }),
            ChallengeRedirection
        )
        assert.throws(
            () => signup.handleChallengeResult({ challengeType: 'SomethingElse' }),
            ChallengeError
        )
        assert.deepEqual(signup.handleChallengeResult({ status: 'ok' }), { status: 'ok' })
    })

    it('new-password form always raises with the server messages', () => {
        const { signup } = makeSignup()
        assert.throws(
            () =>
                signup.challengeResolveNewPasswordForm({
                    extraData: { content: [{ title: 'Change your password' }] }
                }),
            (error: unknown) =>
                error instanceof LegacyForceSetNewPasswordForm &&
                error.message.includes('Change your password.')
        )
    })
})

describe('challengeResolveSimple', () => {
    it('acknowledges delta review steps', async () => {
        const { signup, calls, context } = makeSignup()
        context.lastJson = { step_name: 'delta_login_review' }
        assert.equal(await signup.challengeResolveSimple('/challenge/42/abc/'), true)
        assert.equal(calls[0]?.options.data?.choice, '0')
    })

    it('requires a real birthday instead of fabricating one', async () => {
        const { signup, calls, context } = makeSignup()
        context.lastJson = { step_name: 'add_birthday' }
        await assert.rejects(signup.challengeResolveSimple('/challenge/42/abc/'), ChallengeRequired)
        assert.equal(calls.length, 0)
        await signup.challengeResolveSimple('/challenge/42/abc/', {
            birthday: { year: 1990, month: 5, day: 4 }
        })
        assert.deepEqual(
            {
                y: calls[0]?.options.data?.birthday_year,
                m: calls[0]?.options.data?.birthday_month,
                d: calls[0]?.options.data?.birthday_day
            },
            { y: '1990', m: '5', d: '4' }
        )
    })

    it('selects email, submits the code and requires close/ok', async () => {
        const { signup, calls, context } = makeSignup(async () => ({
            status: 'ok',
            action: 'close'
        }))
        context.lastJson = {
            step_name: 'select_verify_method',
            step_data: { email: 's***@example.com', phone_number: '+55 ***' }
        }
        const done = await signup.challengeResolveSimple('/challenge/42/abc/', {
            codeHandler: async (_username, choice) => {
                assert.equal(choice, 'email')
                return '123456'
            }
        })
        assert.equal(done, true)
        assert.equal(calls[0]?.options.data?.choice, '1')
        assert.equal(calls[1]?.options.data?.security_code, '123456')
    })

    it('handles submit_phone, selfie, unknown and closed steps', async () => {
        const responses: Array<Record<string, unknown>> = [
            { status: 'ok', step_name: 'verify_sms_code' },
            { status: 'ok', action: 'close' }
        ]
        const { signup, context } = makeSignup(async () => responses.shift() ?? {})
        context.lastJson = { step_name: 'submit_phone' }
        assert.equal(
            await signup.challengeResolveSimple('/challenge/42/abc/', {
                phoneNumber: '+5511999999999',
                code: '123456'
            }),
            true
        )
        context.lastJson = { step_name: 'selfie_captcha' }
        await assert.rejects(
            signup.challengeResolveSimple('/challenge/42/abc/'),
            ChallengeSelfieCaptcha
        )
        context.lastJson = { step_name: 'mystery_step' }
        await assert.rejects(
            signup.challengeResolveSimple('/challenge/42/abc/'),
            ChallengeUnknownStep
        )
        context.lastJson = { action: 'close', status: 'ok' }
        assert.equal(await signup.challengeResolveSimple('/challenge/42/abc/'), true)
    })

    it('takes bloks redirect checkpoints', async () => {
        const { signup, calls, context } = makeSignup(async () => ({
            status: 'ok',
            action: 'close'
        }))
        context.lastJson = {
            bloks_action: 'com.bloks.www.ig.challenge.redirect.async',
            challenge_context: 'ctx-1'
        }
        assert.equal(await signup.challengeResolveSimple('/challenge/42/abc/'), true)
        assert.equal(
            calls[0]?.endpoint,
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/'
        )
        assert.equal(calls[0]?.options.data?.challenge_context, 'ctx-1')
        assert.equal(calls[0]?.options.data?.choice, '0')
    })
})

describe('challengeResolveContactForm', () => {
    it('picks email, verifies the code, checks details and approves', async () => {
        const responses: Array<Record<string, unknown>> = [
            { status: 'ok' }, // GET render
            { challengeType: 'VerifyEmailCodeForm' }, // choice
            {
                challengeType: 'ReviewContactPointChangeForm',
                extraData: {
                    content: [
                        {
                            labeled_list_entries: [
                                { list_item_text: 'someone' },
                                { list_item_text: 'someone@example.com' }
                            ]
                        }
                    ]
                },
                navigation: { forward: '/challenge/42/forward/' }
            },
            { type: 'CHALLENGE_REDIRECTION', status: 'ok' }
        ]
        const { signup, calls } = makeSignup(async () => responses.shift() ?? {})
        const done = await signup.challengeResolveContactForm('/challenge/42/abc/', {
            email: 'someone@example.com',
            codeHandler: async () => '123456'
        })
        assert.equal(done, true)
        assert.equal(calls[0]?.options.method, 'GET')
        assert.equal(calls[1]?.options.data?.choice, 1)
        assert.equal(calls[2]?.options.data?.security_code, '123456')
        assert.equal(calls[3]?.endpoint, '/v1/challenge/42/forward/')
        assert.equal(calls[3]?.options.data?.choice, 0)
    })

    it('falls back to SMS when email choice is rejected', async () => {
        const responses: Array<Record<string, unknown>> = [
            { status: 'ok' },
            {
                challengeType: 'SelectContactPointRecoveryForm',
                errors: ['Select a valid choice.']
            },
            { challengeType: 'VerifySMSCodeForm' },
            {
                challengeType: 'ReviewContactPointChangeForm',
                extraData: { content: [] },
                navigation: { forward: '/challenge/42/forward/' }
            },
            { type: 'CHALLENGE_REDIRECTION', status: 'ok' }
        ]
        const { signup, calls } = makeSignup(async () => responses.shift() ?? {})
        assert.equal(
            await signup.challengeResolveContactForm('/challenge/42/abc/', {
                codeHandler: async (_username, choice) => {
                    assert.equal(choice, 'sms')
                    return '123456'
                }
            }),
            true
        )
        assert.equal(calls[1]?.options.data?.choice, 1)
        assert.equal(calls[2]?.options.data?.choice, 0)
    })
})
