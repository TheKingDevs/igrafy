import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionData } from '../../../domain/types/session.js'
import type { RequestContext } from '../../../infrastructure/http/private-api.js'
import { asRecord } from '../../../shared/utils.js'
import { SignupFlowCoordinator } from '../signup-flow-coordinator.js'

type JsonRecord = Record<string, unknown>

interface RecordedCall {
    readonly endpoint: string
    readonly data: JsonRecord
    readonly options: JsonRecord
}

interface HarnessOptions {
    readonly responses?: Readonly<Record<string, JsonRecord>>
    readonly lastJson?: JsonRecord
    readonly html?: string
}

const makeHarness = (options: HarnessOptions = {}) => {
    const calls: RecordedCall[] = []
    let homeFetches = 0
    const session: SessionData = {
        version: 1,
        cookies: {},
        userId: '42',
        username: 'tester',
        token: 'csrf-1',
        mid: 'mid-1',
        waterfallId: 'waterfall-1',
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
    }
    const context = {
        locale: 'en_US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: -14400,
        userAgent: 'agent',
        device: { ...session.deviceSettings },
        uuids: session.uuids,
        cookies: {},
        token: 'csrf-1',
        userId: '42',
        mid: 'mid-1',
        requestTimeout: 10000,
        retries: 0,
        lastJson: options.lastJson ?? {},
        fetchImpl: async (input: string | URL | Request) => {
            homeFetches += 1
            assert.equal(String(input), 'https://www.instagram.com/')
            return { text: async () => options.html ?? '' } as unknown as Response
        },
        logger: {
            debug: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined
        }
    } as unknown as RequestContext

    const responses = options.responses
    const api = {
        headers: () => ({}),
        request: async (endpoint: string, requestOptions: JsonRecord = {}) => {
            const data = asRecord(requestOptions.data)
            const request = { ...requestOptions }
            delete request.data
            calls.push({ endpoint, data, options: request })
            return responses?.[endpoint] ?? { status: 'ok' }
        }
    }
    const coordinator = new SignupFlowCoordinator({ api: api as never, context, session })
    return { coordinator, calls, context, session, homeFetches: () => homeFetches }
}

const variables = (call: RecordedCall): JsonRecord =>
    asRecord(JSON.parse(String(call.data.variables)) as unknown)

const caaPayload = (call: RecordedCall): JsonRecord => {
    const outer = asRecord(variables(call).params)
    const wrapper = asRecord(JSON.parse(String(outer.params)) as unknown)
    return asRecord(JSON.parse(String(wrapper.params)) as unknown)
}

describe('SignupFlowCoordinator legacy checks', () => {
    it('uses the exact endpoints and payload fields for signup prerequisites', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.getSignupConfig()
        await coordinator.checkUsername('new_user')
        await coordinator.checkEmail('user@example.com')
        await coordinator.checkPhoneNumber('1 555 0100')
        await coordinator.checkAgeEligibility(1, 2, 1990)
        await coordinator.sendVerifyEmail('user@example.com')
        await coordinator.checkConfirmationCode('123456')

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'consent/get_signup_config/',
                'users/check_username/',
                'users/check_email/',
                'accounts/check_phone_number/',
                'consent/check_age_eligibility/',
                'accounts/send_verify_email/',
                'accounts/check_confirmation_code/'
            ]
        )
        assert.equal(calls[0]?.options.method, 'GET')
        assert.equal(asRecord(calls[0]?.options.params).guid, 'uuid-1')
        assert.equal(asRecord(calls[0]?.options.params).main_account_selected, false)
        assert.equal(calls[1]?.data.username, 'new_user')
        assert.equal(calls[1]?.data._uuid, 'uuid-1')
        assert.equal(calls[2]?.data.login_nonce_map, '{}')
        assert.equal(calls[2]?.data.login_nonces, '[]')
        assert.equal(calls[2]?.data.android_device_id, 'android-1')
        assert.equal(typeof calls[2]?.data.qe_id, 'string')
        assert.equal(calls[2]?.data.waterfall_id, 'waterfall-1')
        assert.equal(calls[3]?.data.phone_number, '1+555 0100')
        assert.equal(calls[3]?.data.prefill_shown, 'False')
        assert.equal(calls[4]?.data._csrftoken, 'csrf-1')
        assert.equal(calls[4]?.data.day, 1)
        assert.equal(calls[4]?.data.month, 2)
        assert.equal(calls[4]?.data.year, 1990)
        assert.equal(calls[4]?.options.signed, false)
        assert.equal(calls[5]?.data.auto_confirm_only, 'false')
        assert.equal(calls[6]?.data.email, 'user@example.com')
        assert.equal(calls[6]?.data.code, '123456')
        assert.equal(calls[6]?.options.login, true)
    })
})

describe('SignupFlowCoordinator CAA wrappers', () => {
    it('nests CAA params in the mobile graphql_www request', async () => {
        const { coordinator, calls } = makeHarness()
        const app = 'com.bloks.www.bloks.caa.reg.contactpoint_email'
        await coordinator.caaRegGraphql({
            app,
            currentStep: 2,
            clientInputParams: { email: 'user@example.com' },
            serverParams: { root_screen_id: 'CAA_REG_CONTACT_POINT_PHONE', reg_context: null }
        })

        const call = calls[0]!
        assert.equal(call.endpoint, '/graphql_www')
        assert.equal(call.options.url, 'https://b.i.instagram.com/graphql_www')
        assert.equal(call.options.signed, false)
        assert.equal(call.options.login, true)
        assert.equal(call.data.fb_api_req_friendly_name, `IGBloksAppRootQuery-${app}`)
        assert.equal(call.data.client_doc_id, '253360298312778871684788706414')
        assert.equal(
            (call.options.headers as JsonRecord)['X-Client-Doc-Id'],
            '253360298312778871684788706414'
        )
        const vars = variables(call)
        assert.equal(asRecord(vars.params).app_id, app)
        assert.equal(asRecord(asRecord(vars.params).infra_params).device_id, 'uuid-1')
        assert.equal(String(asRecord(asRecord(vars.params).params).params).length > 0, true)
        assert.equal(asRecord(vars.bk_context).is_flipper_enabled, false)

        const payload = caaPayload(call)
        const client = asRecord(payload.client_input_params)
        const server = asRecord(payload.server_params)
        assert.equal(client.device_id, 'android-1')
        assert.equal(client.family_device_id, 'phone-1')
        assert.equal(client.qe_device_id, 'uuid-1')
        assert.equal(client.email, 'user@example.com')
        assert.equal(asRecord(client.lois_settings).lois_token, '')
        assert.equal(server.current_step, 2)
        assert.equal(server.waterfall_id, 'waterfall-1')
        assert.equal(server.root_screen_id, 'CAA_REG_CONTACT_POINT_PHONE')
        assert.equal(server.reg_context, undefined)
        assert.equal(server.offline_experiment_group, 'caa_iteration_v3_perf_ig_4')
    })

    it('uses the general document id for non-contact-point apps', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.caaRegGraphql('com.bloks.www.bloks.caa.reg.confirmation.async', {
            clientInputParams: { code: '123456' }
        })
        assert.equal(calls[0]?.data.client_doc_id, '356548512614739681018024088968')
        assert.equal(asRecord(caaPayload(calls[0]!).client_input_params).code, '123456')
    })

    it('posts unsigned Bloks async actions to the CAA domain', async () => {
        const { coordinator, calls } = makeHarness()
        const action = 'com.bloks.www.bloks.caa.reg.name_vtwo.async'
        await coordinator.caaRegAsyncAction(action, { name: 'Ada' })

        const call = calls[0]!
        assert.equal(call.endpoint, `bloks/async_action/${action}/`)
        assert.equal(call.options.domain, 'b.i.instagram.com')
        assert.equal(call.options.login, true)
        assert.equal(call.options.signed, false)
        assert.equal(
            (call.options.headers as JsonRecord)['X-FB-Friendly-Name'],
            `IgApi: bloks/async_action/${action}/`
        )
        assert.equal(asRecord(JSON.parse(String(call.data.params)) as unknown).name, 'Ada')
        assert.equal(
            asRecord(JSON.parse(String(call.data.bk_client_context)) as unknown).bloks_version,
            'bloks-hash'
        )
        assert.equal(call.data._uuid, 'uuid-1')
    })
})

describe('SignupFlowCoordinator challenge helpers', () => {
    it('reads a challenge code from the last response', async () => {
        const { coordinator } = makeHarness({ lastJson: { code: '654321' } })
        assert.equal(await coordinator.challengeCodeOrRaised(), '654321')
        assert.equal(await coordinator.challengeCodeOrRaised('email'), '654321')
    })

    it('raises when no challenge code is available', async () => {
        const { coordinator } = makeHarness()
        await assert.rejects(() => coordinator.challengeCodeOrRaised(), /Challenge code required/)
    })

    it('dismisses a pending Bloks redirect checkpoint', async () => {
        const { coordinator, calls, context } = makeHarness({
            lastJson: {
                bloks_action: 'com.bloks.www.ig.challenge.redirect.async',
                challenge_context: 'challenge-1'
            }
        })
        assert.equal(await coordinator.challengeBloksRedirectDismiss(), true)
        assert.equal(
            calls[0]?.endpoint,
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/'
        )
        assert.equal(calls[0]?.data.challenge_context, 'challenge-1')
        assert.equal(calls[0]?.data.has_follow_up_screens, '0')
        assert.equal(calls[0]?.data.bloks_versioning_id, 'bloks-hash')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(asRecord(context.lastJson).status, 'ok')
    })

    it('requires a pending redirect context before dismissing', async () => {
        const { coordinator, calls } = makeHarness()
        await assert.rejects(
            () => coordinator.challengeBloksRedirectDismiss(),
            /No pending Bloks redirect/
        )
        assert.equal(calls.length, 0)
    })
})

describe('SignupFlowCoordinator fb_dtsg helpers', () => {
    it('scrapes and caches the token from the homepage', async () => {
        const html = '<script type="application/json">__eqmc {"f":"dtsg-1"}</script>'
        const { coordinator, homeFetches } = makeHarness({ html })
        assert.equal(await coordinator.fbDtsg(), 'dtsg-1')
        assert.equal(await coordinator.fbDtsg(), 'dtsg-1')
        assert.equal(homeFetches(), 1)
        assert.equal(await coordinator.fetchFbDtsg(), 'dtsg-1')
        assert.equal(homeFetches(), 2)
    })

    it('returns an empty token when the homepage has no token', async () => {
        const { coordinator } = makeHarness({ html: '<html></html>' })
        assert.equal(await coordinator.fetchFbDtsg(), '')
    })
})

describe('SignupFlowCoordinator CAA email signup', () => {
    it('runs the ordered registration screens with the expected payload fields', async () => {
        const { coordinator, calls } = makeHarness()
        const result = await coordinator.signupCaaEmail('new_user', 'secret', 'user@example.com', {
            code: '123456',
            fullName: 'Ada Lovelace',
            year: 1991,
            month: 3,
            day: 4
        })
        assert.equal(result.status, 'ok')
        assert.equal(calls.length, 13)
        assert.equal(
            calls[0]?.data.fb_api_req_friendly_name,
            'IGBloksAppRootQuery-com.bloks.www.bloks.caa.reg.aymh_create_account_button.async'
        )
        assert.equal(
            calls[1]?.endpoint,
            'bloks/async_action/com.bloks.www.bloks.caa.reg.async.expose_ntm_experiment.async/'
        )
        assert.equal(
            calls.at(-1)?.data.fb_api_req_friendly_name,
            'IGBloksAppRootQuery-com.bloks.www.bloks.caa.reg.create.account.async'
        )

        const findByFriendlyName = (suffix: string): RecordedCall =>
            calls.find((call) => String(call.data.fb_api_req_friendly_name).endsWith(suffix))!
        const findByEndpoint = (suffix: string): RecordedCall =>
            calls.find((call) => call.endpoint.endsWith(suffix))!

        const emailParams = asRecord(
            JSON.parse(
                String(findByEndpoint('contactpoint_email_new.async/').data.params)
            ) as unknown
        )
        const emailInput = asRecord(emailParams.client_input_params)
        assert.equal(emailInput.email, 'user@example.com')
        assert.equal(emailInput.prefetch_version, 11)

        const confirmation = caaPayload(findByFriendlyName('confirmation.async'))
        assert.equal(asRecord(confirmation.client_input_params).code, '123456')
        assert.equal(
            asRecord(asRecord(confirmation.client_input_params).confirmed_cp_and_code).contactpoint,
            'user@example.com'
        )
        const password = asRecord(
            caaPayload(findByFriendlyName('password.async')).client_input_params
        )
        assert.match(String(password.encrypted_password), /^#PWD_INSTAGRAM:0:\d+:secret$/)
        const birthday = asRecord(
            caaPayload(findByFriendlyName('birthday.async')).client_input_params
        )
        assert.equal(birthday.birthday_or_current_date_string, '04-03-1991')
        assert.equal(birthday.client_timezone, -14400)
        const name = asRecord(
            JSON.parse(String(findByEndpoint('name_vtwo.async/').data.params)) as unknown
        )
        const nameInput = asRecord(name.client_input_params)
        assert.equal(nameInput.name, 'Ada Lovelace')
        const username = asRecord(
            caaPayload(findByFriendlyName('username.async')).client_input_params
        )
        assert.equal(username.validation_text, 'new_user')
        assert.equal(asRecord(caaPayload(calls.at(-1)!).server_params).current_step, 9)
    })

    it('rejects signup without an email contact point', async () => {
        const { coordinator, calls } = makeHarness()
        await assert.rejects(
            () => coordinator.signupCaaEmail('new_user', 'secret', ''),
            /email is required/
        )
        assert.equal(calls.length, 0)
    })
})
