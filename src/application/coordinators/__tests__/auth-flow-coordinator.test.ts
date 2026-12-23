import assert from 'node:assert/strict'
import { generateKeyPairSync, type KeyObject } from 'node:crypto'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { AuthFlowCoordinator } from '@application/coordinators/auth-flow-coordinator.js'
import { ClientStatusFail } from '@domain/errors.js'

type JsonRecord = Record<string, unknown>

interface RecordedCall {
    readonly endpoint: string
    readonly data: JsonRecord
    readonly options: JsonRecord
}

interface HarnessOptions {
    readonly responses?: Readonly<Record<string, JsonRecord>>
    readonly responseQueue?: Readonly<Record<string, JsonRecord[]>>
    readonly response?: JsonRecord
    readonly headers?: Record<string, string>
    readonly throwOn?: readonly string[]
    readonly throwErrorOn?: Readonly<Record<string, Error>>
}

const OPTION_KEYS = new Set([
    'data',
    'params',
    'method',
    'signed',
    'login',
    'headers',
    'extraSig',
    'domain',
    'url',
    'body',
    'signal'
])

const asRecord = (value: unknown): JsonRecord =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as JsonRecord)
        : {}

const parseParams = (call: RecordedCall): JsonRecord =>
    JSON.parse(String(call.data.params)) as JsonRecord

const makeHarness = (options: HarnessOptions = {}) => {
    const calls: RecordedCall[] = []
    const session: SessionData = {
        version: 1,
        cookies: {},
        userId: '42',
        username: 'tester',
        token: 'csrf-token',
        mid: 'mid-1',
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
        token: 'csrf-token',
        userId: '42',
        mid: 'mid-1',
        requestTimeout: 10000,
        retries: 0,
        lastJson: {},
        lastHeaders: options.headers ? new Headers(options.headers) : undefined,
        logger: {
            debug: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined
        }
    } as unknown as RequestContext

    const api = {
        headers: () => ({}),
        request: async (
            endpoint: string,
            optionsOrData: JsonRecord = {},
            extra: JsonRecord = {}
        ) => {
            const isOptions =
                'data' in optionsOrData ||
                Object.keys(optionsOrData).some((key) => OPTION_KEYS.has(key))
            const data = isOptions ? asRecord(optionsOrData.data) : optionsOrData
            const requestOptions = isOptions ? { ...optionsOrData, ...extra } : extra
            calls.push({ endpoint, data, options: requestOptions })
            if (options.throwOn?.includes(endpoint)) throw new Error('rejected')
            const failure = options.throwErrorOn?.[endpoint]
            if (failure) throw failure
            const queued = options.responseQueue?.[endpoint]
            if (queued && queued.length > 0) return queued.shift() as JsonRecord
            return options.responses?.[endpoint] ?? options.response ?? { status: 'ok' }
        }
    }
    const coordinator = new AuthFlowCoordinator({ api, context, session })
    return { coordinator, calls, context, session }
}

const createKeyHeaders = (): {
    readonly headers: Record<string, string>
    readonly privateKey: KeyObject
} => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
    return {
        headers: {
            'ig-set-password-encryption-key-id': '1',
            'ig-set-password-encryption-pub-key': pair.publicKey
                .export({ type: 'spki', format: 'der' })
                .toString('base64')
        },
        privateKey: pair.privateKey
    }
}

const embeddedLoginAction = (authorization: string): string =>
    JSON.stringify({
        login_response: '{"status":"ok"}',
        headers: JSON.stringify({ 'IG-Set-Authorization': authorization }),
        cookies: 'sessionid=sid-99; ds_user_id=99'
    })

const AP_ENTRYPOINT = 'com.bloks.www.ap.two_step_verification.entrypoint_async'
const AP_CODE_ENTRY = 'com.bloks.www.ap.two_step_verification.code_entry'
const AP_CODE_ENTRY_ASYNC = 'com.bloks.www.ap.two_step_verification.code_entry_async'
const AP_PICKER = 'com.bloks.www.ap.two_step_verification.challenge_picker'
const AP_PICKER_ASYNC = 'com.bloks.www.bloks.ap.two_step_verification.challenge_picker.async'
const AP_APPROVE = 'com.bloks.www.ap.two_step_verification.approve_from_another_device'

/** Static parameter map chained to an exact app id, as screens embed it. */
const chainedMap = (appId: string, entries: Readonly<Record<string, string>>): string => {
    const keys = Object.keys(entries)
        .map((key) => `"${key}"`)
        .join(' ')
    const values = Object.values(entries)
        .map((value) => `"${value}"`)
        .join(' ')
    return `"${appId}" (f4i (dkc ${keys}) (dkc ${values}))`
}

/** Action program chaining one context to an app through its server params. */
const chainedContext = (appId: string, context: string): string =>
    `"${appId}" (f4i (dkc "server_params") (dkc (f4i (dkc "context_data") (dkc "${context}"))))`

/** Preflight responses that leave the coordinator ready to send credentials. */
const caaPreflightResponses = (): Record<string, JsonRecord> => ({
    '/graphql_www': { data: { usdid_registration: { success: true } } },
    'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/': {
        status: 'ok',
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
    'attestation/create_android_keystore/': { challenge_nonce: 'nonce-1' },
    'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/': { status: 'ok' }
})

/** Picker-direct harness whose selection/code-entry responses are queued. */
const pickerSelectionHarness = (
    selections: JsonRecord[],
    codeEntries: JsonRecord[]
): ReturnType<typeof makeHarness> => {
    const harness = makeHarness({
        responseQueue: {
            [`bloks/async_action/${AP_PICKER_ASYNC}/`]: selections,
            [`bloks/apps/${AP_CODE_ENTRY}/`]: codeEntries
        },
        responses: {
            [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                status: 'ok',
                layout: {
                    bloks_payload: {
                        action: chainedMap(AP_PICKER, { context_data: 'picker-ctx' })
                    }
                }
            },
            [`bloks/apps/${AP_PICKER}/`]: {
                status: 'ok',
                layout: {
                    bloks_payload: {
                        action:
                            chainedMap(AP_PICKER_ASYNC, { context_data: 'async-ctx' }) +
                            ' (dqa "channel" "EMAIL") (dqa "channel" "SMS")' +
                            ` "${AP_APPROVE}"`
                    }
                }
            }
        }
    })
    harness.session.caaAac = 'aac-1'
    return harness
}

/** Entrypoint routing straight to approval: no code entry, no picker. */
const directApprovalEntrypoint = (): JsonRecord => ({
    status: 'ok',
    layout: {
        bloks_payload: {
            action: chainedMap(AP_APPROVE, {
                context_data: 'direct-approve-ctx',
                INTERNAL_INFRA_screen_id: 'approve_from_another_device'
            })
        }
    }
})

const directApprovalHarness = (entrypoints?: JsonRecord[]): ReturnType<typeof makeHarness> => {
    const harness = makeHarness({
        ...(entrypoints
            ? { responseQueue: { [`bloks/async_action/${AP_ENTRYPOINT}/`]: entrypoints } }
            : {}),
        responses: {
            [`bloks/async_action/${AP_ENTRYPOINT}/`]: directApprovalEntrypoint(),
            [`bloks/apps/${AP_APPROVE}/`]: {
                status: 'ok',
                layout: {
                    bloks_payload: {
                        action:
                            '(bk.text "Tap 42 to verify") ' +
                            chainedMap(`${AP_APPROVE}_async`, { context_data: 'poll-ctx' })
                    }
                }
            }
        }
    })
    harness.session.caaAac = 'aac-1'
    return harness
}

const screenWithAction = (action: string): JsonRecord => ({
    status: 'ok',
    layout: { bloks_payload: { action } }
})

describe('AuthFlowCoordinator two-step verification', () => {
    it('opens the entrypoint, picker and selected method with session fields', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: {
                'bloks/apps/com.bloks.www.two_step_verification.entrypoint/': {
                    status: 'ok',
                    two_step_verification_context: 'ctx-1'
                }
            }
        })

        await coordinator.twoFactorEntryPoint('device-override')
        await coordinator.twoFactorMethodPicker()
        await coordinator.selectTwoFactorMethod('backup')

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'bloks/apps/com.bloks.www.two_step_verification.entrypoint/',
                'bloks/apps/com.bloks.www.two_step_verification.method_picker/',
                'bloks/async_action/com.bloks.www.two_step_verification.method_picker.navigation.async/'
            ]
        )
        const entry = parseParams(calls[0]!)
        assert.equal(asRecord(entry.client_input_params).device_id, 'device-override')
        assert.equal(asRecord(entry.client_input_params).machine_id, 'mid-1')
        assert.equal(asRecord(entry.server_params).family_device_id, 'phone-1')
        assert.equal((session as JsonRecord).twoStepVerificationContext, 'ctx-1')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(calls[0]?.options.login, true)

        const picker = parseParams(calls[1]!)
        assert.equal(asRecord(picker.server_params).two_step_verification_context, 'ctx-1')
        assert.equal(asRecord(picker.server_params).device_id, 'android-1')
        const selected = parseParams(calls[2]!)
        assert.equal(asRecord(selected.client_input_params).selected_method, 'backup_codes')
        assert.equal(asRecord(selected.server_params).spectra_reg_login_data, null)
    })

    it('submits totp and normalized backup codes to the verify action', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.enterTotpCode('123456')
        await coordinator.enterBackupCode('1234-5678')
        await coordinator.verifyTwoFactorCode('87654321')

        const endpoint = 'bloks/async_action/com.bloks.www.two_step_verification.verify_code.async/'
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [endpoint, endpoint, endpoint]
        )
        const totp = parseParams(calls[0]!)
        assert.equal(asRecord(totp.client_input_params).code, '123456')
        assert.equal(asRecord(totp.client_input_params).should_trust_device, 1)
        assert.equal(asRecord(totp.server_params).challenge, 'totp')
        const backup = parseParams(calls[1]!)
        assert.equal(asRecord(backup.client_input_params).code, '12345678')
        assert.equal(asRecord(backup.server_params).challenge, 'backup_codes')
        assert.equal(asRecord(parseParams(calls[2]!).server_params).challenge, 'backup_codes')
    })

    it('applies an embedded login payload while returning the raw response', async () => {
        const authorization =
            'Bearer IGT:2:' +
            Buffer.from(JSON.stringify({ ds_user_id: '99', sessionid: 'sid-99' })).toString(
                'base64'
            )
        const { coordinator, calls, context, session } = makeHarness({
            response: {
                status: 'challenge',
                layout: { bloks_payload: { action: embeddedLoginAction(authorization) } }
            }
        })

        const result = await coordinator.enterTotpCode('654321')
        assert.equal(result.status, 'challenge')
        assert.equal(session.cookies.sessionid, 'sid-99')
        assert.equal(context.cookies.sessionid, 'sid-99')
        assert.equal(session.userId, '99')
        assert.equal(context.userId, '99')
        assert.equal(context.authorization, authorization)
        assert.equal(calls.length, 1)
    })
})

describe('AuthFlowCoordinator CAA flows', () => {
    it('prepares CAA login with registration, client data, attestation and oauth', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: {
                '/graphql_www': { data: { usdid_registration: { success: true } } },
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/':
                    {
                        status: 'ok',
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
                    challenge_nonce: 'nonce-1',
                    key_nonce: 'key-1'
                },
                'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/': {
                    status: 'ok'
                }
            }
        })

        assert.equal(await coordinator.caaLoginPrepare('user@example.com'), true)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                '/graphql_www',
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/',
                'attestation/create_android_keystore/',
                'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/'
            ]
        )
        assert.equal((session as JsonRecord).usdidRegistered, true)
        // Ephemeral CAA state never lands on the persisted session object.
        assert.equal((session as JsonRecord).caaAac, undefined)
        assert.equal((session as JsonRecord).caaWaterfallId, undefined)

        const clientData = parseParams(calls[1]!)
        assert.equal(clientData.logged_out_user, '')
        assert.equal(clientData.offline_experiment_group, 'caa_iteration_v3_perf_ig_4')
        assert.equal(
            new URLSearchParams(String(calls[2]?.options.body)).get('app_scoped_device_id'),
            'uuid-1'
        )
        assert.equal(calls[2]?.options.signed, false)
        const oauthParams = parseParams(calls[3]!)
        assert.equal(asRecord(oauthParams.client_input_params).aac, 'aac-1')
        assert.equal(asRecord(oauthParams.client_input_params).username_input, 'user@example.com')
        assert.equal(asRecord(oauthParams.server_params).waterfall_id, clientData.waterfall_id)
    })

    it('keeps preparing when device registration is rejected', async () => {
        const { coordinator, calls } = makeHarness({
            responses: { '/graphql_www': { data: { usdid_registration: { success: false } } } }
        })
        // No early return: client data and attestation still run, OAuth is
        // skipped only because no access context was issued.
        assert.equal(await coordinator.caaLoginPrepare('user@example.com'), false)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                '/graphql_www',
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/',
                'attestation/create_android_keystore/'
            ]
        )
        assert.equal(coordinator.lastCaaPreflightStage(), 'usdid')
    })

    it('sends encrypted credentials with the attestation header', async () => {
        const { headers } = createKeyHeaders()
        const { coordinator, calls, session } = makeHarness({ headers })
        session.caaAac = 'aac-1'
        session.caaWaterfallId = 'waterfall-1'
        session.attestationChallengeNonce = 'nonce-1'

        const result = await coordinator.caaLoginSendRequest('user@example.com', {
            password: 'secret'
        })
        assert.equal(result.status, 'ok')
        assert.equal(calls[0]?.endpoint, 'launcher/sync/')
        const sendCall = calls[1]!
        assert.equal(
            sendCall.endpoint,
            'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
        )
        const params = parseParams(sendCall)
        // The manual send carries only the lean server_params map: no
        // client_input_params without a captcha token or overrides, and
        // none of the empty security superset keys.
        assert.ok(!('client_input_params' in params))
        const server = asRecord(params.server_params)
        assert.deepEqual(Object.keys(server).sort(), [
            'contact_point',
            'credential_type',
            'device_id',
            'event_flow',
            'event_step',
            'family_device_id',
            'from_native_screen',
            'is_from_logged_in_switcher',
            'machine_id',
            'password',
            'server_login_source',
            'try_num',
            'waterfall_id'
        ])
        assert.equal(server.credential_type, 'password')
        assert.equal(server.contact_point, 'user@example.com')
        assert.equal(server.try_num, '1')
        assert.equal(typeof server.try_num, 'string')
        assert.equal(server.waterfall_id, 'waterfall-1')
        assert.equal(server.server_login_source, 'login')
        assert.equal(server.event_flow, 'login_manual')
        assert.equal(server.event_step, 'home_page')
        assert.equal(server.from_native_screen, true)
        assert.equal(server.is_from_logged_in_switcher, false)
        assert.match(String(server.password), /^#PWD_INSTAGRAM:4:/)
        for (const removed of [
            'aac',
            'secure_family_device_id',
            'auth_secure_device_id',
            'cloud_trust_token',
            'ig_vetted_device_nonces',
            'si_device_param_network_info',
            'password_text_input_id',
            'username_text_input_id'
        ]) {
            assert.ok(!(removed in server), removed)
        }
        const attestHeader = (sendCall.options.headers as Record<string, string>)[
            'X-IG-Attest-Params'
        ]
        const attest = JSON.parse(attestHeader!) as {
            attestation: Array<{ challenge_nonce: string }>
        }
        assert.equal(attest.attestation[0]?.challenge_nonce, 'nonce-1')

        const [, , timestamp, payload] = String(server.password).split(':')
        const blob = Buffer.from(payload!, 'base64')
        assert.equal(blob[0], 0x01)
        assert.equal(blob[1], 1)
        assert.equal(blob.subarray(2, 14).length, 12)
        const rsaSize = blob.readUInt16LE(14)
        const encryptedKey = blob.subarray(16, 16 + rsaSize)
        const tag = blob.subarray(16 + rsaSize, 32 + rsaSize)
        const ciphertext = blob.subarray(32 + rsaSize)
        assert.ok(encryptedKey.length > 0)
        assert.equal(tag.length, 16)
        assert.ok(ciphertext.length > 0)
        assert.match(timestamp, /^\d+$/)
    })

    it('forwards a top-level captcha token into the send client params', async () => {
        const { coordinator, calls, session } = makeHarness()
        session.caaAac = 'aac-1'
        const sendClientParams = (): JsonRecord =>
            asRecord(parseParams(calls.at(-1)!).client_input_params)

        await coordinator.caaLoginSendRequest('user@example.com', { password: '' })
        assert.ok(!('captcha_token' in sendClientParams()))

        await coordinator.caaLoginSendRequest('user@example.com', {
            password: '',
            clientData: { captcha_token: 'captcha-token-1' }
        })
        assert.equal(sendClientParams().captcha_token, 'captcha-token-1')
        // On the retry the token is the only client_input_params key;
        // the lean server_params map is unchanged.
        assert.deepEqual(Object.keys(sendClientParams()), ['captcha_token'])
        assert.equal(asRecord(parseParams(calls.at(-1)!).server_params).from_native_screen, true)

        // An explicit caller override wins over the top-level token.
        await coordinator.caaLoginSendRequest('user@example.com', {
            password: '',
            clientData: {
                captcha_token: 'captcha-token-1',
                client_input_params: { captcha_token: 'explicit-token' }
            }
        })
        assert.equal(sendClientParams().captcha_token, 'explicit-token')
    })

    it('drives the CAA profile-code challenge through its three screens', async () => {
        const { coordinator, calls, session } = makeHarness()
        session.caaAac = 'aac-1'
        const result = await coordinator.caaResolveTwoFactor('123456', {
            entry: 'entry-ctx',
            codeEntry: 'code-ctx',
            submit: 'submit-ctx'
        })

        assert.equal(result.logged_in, false)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'bloks/async_action/com.bloks.www.ap.two_step_verification.entrypoint_async/',
                'bloks/apps/com.bloks.www.ap.two_step_verification.code_entry/',
                'bloks/async_action/com.bloks.www.ap.two_step_verification.code_entry_async/'
            ]
        )
        assert.equal(asRecord(parseParams(calls[0]!).server_params).context_data, 'entry-ctx')
        const codeEntry = parseParams(calls[1]!)
        assert.equal(asRecord(codeEntry.server_params).context_data, 'code-ctx')
        assert.equal(asRecord(codeEntry.client_input_params).aac, 'aac-1')
        const submit = parseParams(calls[2]!)
        assert.equal(asRecord(submit.client_input_params).code, '123456')
        assert.equal(asRecord(submit.server_params).context_data, 'submit-ctx')
    })

    it('reports a missing profile-code context without issuing requests', async () => {
        const { coordinator, calls } = makeHarness()
        assert.deepEqual(await coordinator.caaResolveTwoFactor('123456'), {
            logged_in: false,
            screen: 'unavailable',
            methods: [],
            number_match: '',
            context_present: false,
            gate: 'entry_context',
            presence: {
                code_entry_anchor_present: false,
                code_entry_async_anchor_present: false,
                challenge_picker_anchor_present: false,
                approve_anchor_present: false,
                param_map_present: false,
                context_data_literal_present: false
            },
            reason: 'two-factor navigation stopped at entry_context'
        })
        assert.equal(calls.length, 0)
    })

    it('names the entry_context gate when the entrypoint screen is empty', async () => {
        const { coordinator, calls } = makeHarness()

        const options = await coordinator.caaTwoFactorOptions()

        assert.equal(options.screen, 'unavailable')
        assert.equal(options.gate, 'entry_context')
        assert.deepEqual(options.methods, [])
        assert.deepEqual(options.presence, {
            code_entry_anchor_present: false,
            code_entry_async_anchor_present: false,
            challenge_picker_anchor_present: false,
            approve_anchor_present: false,
            param_map_present: false,
            context_data_literal_present: false
        })
        assert.equal(calls.length, 0)
    })

    it('reports a CAA login that routes into two-factor verification', async () => {
        const authorization =
            'Bearer IGT:2:' +
            Buffer.from(JSON.stringify({ ds_user_id: '77', sessionid: 'sid-77' })).toString(
                'base64'
            )
        const marker = 'com.bloks.www.ap.two_step_verification.entrypoint_async'
        const { coordinator, calls } = makeHarness({
            responses: {
                '/graphql_www': { data: { usdid_registration: { success: true } } },
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/':
                    {
                        status: 'ok',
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
                'attestation/create_android_keystore/': { challenge_nonce: 'nonce-1' },
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/': {
                    status: 'ok',
                    // A foreign context appears first, both as a JSON key
                    // and chained to another action: neither may be sent
                    // to the entrypoint screen.
                    context_data: 'foreign-ctx',
                    layout: {
                        bloks_payload: {
                            action:
                                chainedContext('com.bloks.www.unrelated.action', 'wrong-ctx') +
                                ' ' +
                                chainedContext(marker, 'entry-ctx')
                        }
                    },
                    two_step_verification_context: 'ctx-2'
                },
                [`bloks/async_action/${marker}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(
                                'com.bloks.www.ap.two_step_verification.code_entry',
                                'code-ctx'
                            )
                        }
                    }
                },
                'bloks/apps/com.bloks.www.ap.two_step_verification.code_entry/': {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(
                                'com.bloks.www.ap.two_step_verification.code_entry_async',
                                'submit-ctx'
                            )
                        }
                    }
                },
                'bloks/async_action/com.bloks.www.ap.two_step_verification.code_entry_async/': {
                    status: 'ok',
                    layout: { bloks_payload: { action: embeddedLoginAction(authorization) } }
                }
            }
        })

        const outcome = await coordinator.caaLogin('user@example.com', '', {
            verification_code: '123456'
        })
        assert.equal(outcome.logged_in, true)
        assert.equal(outcome.reason, '')
        assert.equal(outcome.two_step_verification_context, 'ctx-2')
        assert.equal((outcome.two_step as JsonRecord).logged_in, true)
        assert.equal(
            calls.at(-1)?.endpoint,
            'bloks/async_action/com.bloks.www.ap.two_step_verification.code_entry_async/'
        )
        const entryCall = calls.find((call) => call.endpoint === `bloks/async_action/${marker}/`)!
        assert.equal(asRecord(parseParams(entryCall).server_params).context_data, 'entry-ctx')
        assert.equal(outcome.caa_stage, 'two_factor')
        assert.equal(coordinator.lastCaaTwoFactorStep(), 'code_entry_async')
    })

    it('reports two-factor instead of a bare 404 from the entrypoint step', async () => {
        const { coordinator, calls } = makeHarness({
            responses: {
                ...caaPreflightResponses(),
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/': {
                    status: 'ok',
                    context_data: 'foreign-ctx',
                    layout: {
                        bloks_payload: { action: chainedContext(AP_ENTRYPOINT, 'entry-ctx') }
                    }
                }
            },
            throwErrorOn: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: new ClientStatusFail(
                    'status fail',
                    {},
                    404
                )
            }
        })

        const outcome = await coordinator.caaLogin('user@example.com', '')

        assert.equal(outcome.logged_in, false)
        assert.equal(outcome.caa_stage, 'two_factor')
        const twoStep = outcome.two_step as JsonRecord
        assert.equal(twoStep.required, true)
        assert.equal(twoStep.screen, 'unavailable')
        assert.deepEqual(twoStep.methods, [])
        assert.equal(twoStep.step, 'entrypoint')
        assert.equal(twoStep.http_status, 404)
        assert.equal(twoStep.context_present, true)
        assert.match(String(outcome.reason), /entrypoint/)
        assert.ok(!JSON.stringify(twoStep).includes('entry-ctx'))
        assert.ok(!JSON.stringify(twoStep).includes('foreign-ctx'))
        assert.equal(calls.at(-1)?.endpoint, `bloks/async_action/${AP_ENTRYPOINT}/`)
        const entryCall = calls.at(-1)!
        assert.equal(asRecord(parseParams(entryCall).server_params).context_data, 'entry-ctx')
    })

    it('keeps known methods when selecting one is rejected with 404', async () => {
        const { coordinator } = makeHarness({
            responses: {
                ...caaPreflightResponses(),
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/': {
                    status: 'ok',
                    layout: {
                        bloks_payload: { action: chainedContext(AP_ENTRYPOINT, 'entry-ctx') }
                    }
                },
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: { bloks_payload: { action: chainedContext(AP_CODE_ENTRY, 'code-ctx') } }
                },
                [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
                        }
                    }
                },
                [`bloks/async_action/${AP_CODE_ENTRY_ASYNC}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedMap(AP_PICKER, {
                                context_data: 'picker-ctx',
                                aac: 'aac-1'
                            })
                        }
                    }
                },
                [`bloks/apps/${AP_PICKER}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                chainedMap(AP_PICKER_ASYNC, { context_data: 'async-ctx' }) +
                                ' (dqa "channel" "EMAIL") (dqa "channel" "SMS")'
                        }
                    }
                }
            },
            throwErrorOn: {
                [`bloks/async_action/${AP_PICKER_ASYNC}/`]: new ClientStatusFail(
                    'status fail',
                    {},
                    404
                )
            }
        })

        const outcome = await coordinator.caaLogin('user@example.com', '', {
            two_factor_method: 'EMAIL'
        })

        assert.equal(outcome.logged_in, false)
        assert.equal(outcome.caa_stage, 'two_factor')
        const twoStep = outcome.two_step as JsonRecord
        assert.equal(twoStep.required, true)
        assert.deepEqual(twoStep.methods, ['EMAIL', 'SMS'])
        assert.equal(twoStep.step, 'challenge_picker_async')
        assert.equal(twoStep.http_status, 404)
        assert.equal(twoStep.context_present, true)
        assert.match(String(outcome.reason), /challenge_picker_async/)
    })

    it('opens the challenge picker directly from the entrypoint screen', async () => {
        const pickerServerParams = JSON.stringify({ context_data: 'picker-ctx', aac: 'aac-1' })
        const { coordinator, calls, session } = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                `"${AP_PICKER}" (f4i (dkc "server_params") ` +
                                `(dkc ${JSON.stringify(pickerServerParams)}))` +
                                ' (dqa "channel" "EMAIL") (dqa "channel" "SMS")' +
                                ` "${AP_APPROVE}"`
                        }
                    }
                },
                [`bloks/apps/${AP_PICKER}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedMap(AP_PICKER_ASYNC, { context_data: 'async-ctx' })
                        }
                    }
                },
                [`bloks/async_action/${AP_PICKER_ASYNC}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: { action: chainedContext(AP_CODE_ENTRY_ASYNC, 'coded-ctx') }
                    }
                },
                [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
                        }
                    }
                }
            }
        })
        session.caaAac = 'aac-1'

        const options = await coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        assert.equal(options.screen, 'challenge_picker')
        assert.deepEqual(options.methods, ['EMAIL', 'SMS', 'AFAD'])
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [`bloks/async_action/${AP_ENTRYPOINT}/`, `bloks/apps/${AP_PICKER}/`]
        )
        const pickerCall = parseParams(calls[1]!)
        assert.equal(asRecord(pickerCall.server_params).context_data, 'picker-ctx')
        assert.equal(asRecord(pickerCall.server_params).aac, undefined)
        assert.equal(asRecord(pickerCall.client_input_params).aac, 'aac-1')

        const selection = await coordinator.caaSelectTwoFactor('EMAIL')
        assert.equal(selection.screen, 'code_entry')
        assert.equal(selection.context, 'submit-ctx')
        assert.deepEqual(selection.methods, ['EMAIL', 'SMS', 'AFAD'])
    })

    it('exposes AFAD when the entrypoint routes straight to approval', async () => {
        const harness = directApprovalHarness()

        const options = await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        assert.equal(options.screen, 'approve_from_another_device')
        assert.deepEqual(options.methods, ['AFAD'])
        assert.equal(options.gate, undefined)
        assert.equal(options.context_present, true)
        assert.deepEqual(
            harness.calls.map((call) => call.endpoint),
            [`bloks/async_action/${AP_ENTRYPOINT}/`]
        )
    })

    it('opens direct approval without picker or code-entry requests', async () => {
        const harness = directApprovalHarness()
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const selection = await harness.coordinator.caaSelectTwoFactor('AFAD')

        assert.equal(selection.screen, 'approve_from_another_device')
        assert.equal(selection.method, 'AFAD')
        assert.deepEqual(selection.methods, ['AFAD'])
        assert.equal(selection.number_match, '42')
        assert.equal(selection.context, 'direct-approve-ctx')
        assert.equal(selection.approval_poll?.outcome, 'pending')
        assert.equal(selection.approval_poll?.action_present, true)
        assert.deepEqual(
            harness.calls.map((call) => call.endpoint),
            [`bloks/async_action/${AP_ENTRYPOINT}/`, `bloks/apps/${AP_APPROVE}/`]
        )
        const approveCall = parseParams(harness.calls[1]!)
        assert.equal(asRecord(approveCall.server_params).context_data, 'direct-approve-ctx')
        assert.equal(asRecord(approveCall.server_params).aac, undefined)
        assert.equal(asRecord(approveCall.client_input_params).aac, 'aac-1')

        const waiting = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 1,
            intervalMs: 1
        })
        assert.equal(waiting.screen, 'approval_screen_changed')
        assert.equal((waiting.approval_poll as JsonRecord).outcome, 'screen_changed')
        assert.equal((waiting.approval_poll as JsonRecord).polls, 1)
        assert.equal((waiting.approval_poll as JsonRecord).action_present, true)
        assert.equal((waiting.approval_poll as JsonRecord).candidate_usable, false)
        assert.equal((waiting.approval_poll as JsonRecord).ambiguous, false)
        assert.deepEqual((waiting.approval_poll as JsonRecord).candidate_kinds, [])
        assert.equal(
            harness.calls.filter((call) => call.endpoint === `bloks/apps/${AP_APPROVE}/`).length,
            1
        )
        assert.equal(harness.calls.at(-1)?.endpoint, `bloks/async_action/${AP_APPROVE}_async/`)
        assert.equal(
            asRecord(parseParams(harness.calls.at(-1)!).server_params).context_data,
            'poll-ctx'
        )
    })

    it('names direct approval only when SMS is picked without a picker', async () => {
        const harness = directApprovalHarness()
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })
        const callsBefore = harness.calls.length

        const selection = await harness.coordinator.caaSelectTwoFactor('SMS')

        assert.equal(selection.screen, 'unavailable')
        assert.equal(selection.method, 'SMS')
        assert.deepEqual(selection.methods, ['AFAD'])
        assert.equal(selection.gate, 'direct_approval_only')
        assert.deepEqual(selection.presence, {
            code_entry_anchor_present: false,
            code_entry_async_anchor_present: false,
            challenge_picker_anchor_present: false,
            approve_anchor_present: true,
            param_map_present: true,
            context_data_literal_present: true
        })
        assert.equal(harness.calls.length, callsBefore)

        // The named refusal did not consume the direct route.
        const approval = await harness.coordinator.caaSelectTwoFactor('AFAD')
        assert.equal(approval.screen, 'approve_from_another_device')
        assert.equal(approval.number_match, '42')
    })

    it('names direct approval only instead of submitting a code', async () => {
        const harness = directApprovalHarness()

        const result = await harness.coordinator.caaResolveTwoFactor('123456', {
            entry: 'entry-ctx'
        })

        assert.equal(result.screen, 'unavailable')
        assert.equal(result.gate, 'direct_approval_only')
        assert.deepEqual(result.methods, ['AFAD'])
        assert.deepEqual(
            harness.calls.map((call) => call.endpoint),
            [`bloks/async_action/${AP_ENTRYPOINT}/`]
        )

        const approval = await harness.coordinator.caaSelectTwoFactor('AFAD')
        assert.equal(approval.screen, 'approve_from_another_device')
        assert.equal(approval.number_match, '42')
    })

    it('keeps the code_entry_context gate for a bare approve anchor', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                `"${AP_APPROVE}" ` +
                                chainedMap('com.bloks.www.unrelated.action', {
                                    context_data: 'foreign-ctx'
                                })
                        }
                    }
                }
            }
        })
        session.caaAac = 'aac-1'

        const options = await coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        assert.equal(options.screen, 'unavailable')
        assert.equal(options.gate, 'code_entry_context')
        assert.deepEqual(options.methods, ['AFAD'])
        assert.deepEqual(options.presence, {
            code_entry_anchor_present: false,
            code_entry_async_anchor_present: false,
            challenge_picker_anchor_present: false,
            approve_anchor_present: true,
            param_map_present: true,
            context_data_literal_present: true
        })
        assert.ok(!JSON.stringify(options).includes('foreign-ctx'))
        assert.equal(calls.length, 1)
    })

    it('drops direct approval parameters when re-preparing', async () => {
        const bareEntrypoint: JsonRecord = {
            status: 'ok',
            layout: { bloks_payload: { action: `"${AP_APPROVE}"` } }
        }
        const harness = directApprovalHarness([
            directApprovalEntrypoint(),
            bareEntrypoint,
            bareEntrypoint
        ])
        const first = await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })
        assert.equal(first.screen, 'approve_from_another_device')

        const second = await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })
        assert.equal(second.screen, 'unavailable')
        assert.equal(second.gate, 'code_entry_context')

        const selection = await harness.coordinator.caaSelectTwoFactor('AFAD')
        assert.equal(selection.screen, 'unavailable')
        assert.equal(selection.gate, 'code_entry_context')
        assert.equal(
            harness.calls.filter((call) => call.endpoint === `bloks/apps/${AP_APPROVE}/`).length,
            0
        )
    })

    it('retains the submit context carried only by the SMS selection', async () => {
        const harness = pickerSelectionHarness(
            [screenWithAction(chainedContext(AP_CODE_ENTRY_ASYNC, 'selection-submit-ctx'))],
            [{ status: 'ok' }]
        )
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const selection = await harness.coordinator.caaSelectTwoFactor('SMS')

        assert.equal(selection.screen, 'code_entry')
        assert.equal(selection.method, 'SMS')
        assert.equal(selection.context, 'selection-submit-ctx')
        assert.deepEqual(selection.methods, ['EMAIL', 'SMS', 'AFAD'])
        const codeEntryCall = harness.calls.find(
            (call) => call.endpoint === `bloks/apps/${AP_CODE_ENTRY}/`
        )!
        assert.equal(
            asRecord(parseParams(codeEntryCall).server_params).context_data,
            'selection-submit-ctx'
        )
        await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        const submit = parseParams(harness.calls.at(-1)!)
        assert.equal(harness.calls.at(-1)?.endpoint, `bloks/async_action/${AP_CODE_ENTRY_ASYNC}/`)
        assert.equal(asRecord(submit.server_params).context_data, 'selection-submit-ctx')
        assert.equal(asRecord(submit.client_input_params).code, '123456')
    })

    it('reads the submit context only from JSON server_params on the code screen', async () => {
        const serverParams = JSON.stringify({ context_data: 'screen-submit-ctx' })
        const harness = pickerSelectionHarness(
            [screenWithAction(chainedContext(AP_CODE_ENTRY, 'code-ctx'))],
            [
                screenWithAction(
                    `"${AP_CODE_ENTRY_ASYNC}" (f4i (dkc "server_params") ` +
                        `(dkc ${JSON.stringify(serverParams)}))`
                )
            ]
        )
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const selection = await harness.coordinator.caaSelectTwoFactor('EMAIL')

        assert.equal(selection.screen, 'code_entry')
        assert.equal(selection.context, 'screen-submit-ctx')
        const codeEntryCall = harness.calls.find(
            (call) => call.endpoint === `bloks/apps/${AP_CODE_ENTRY}/`
        )!
        assert.equal(asRecord(parseParams(codeEntryCall).server_params).context_data, 'code-ctx')
        await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        assert.equal(
            asRecord(parseParams(harness.calls.at(-1)!).server_params).context_data,
            'screen-submit-ctx'
        )
    })

    it('reads structured JSON pairing the exact app with its parameters', async () => {
        const harness = pickerSelectionHarness(
            [
                {
                    status: 'ok',
                    open: {
                        app_id: AP_CODE_ENTRY,
                        server_params: { context_data: 'structured-code-ctx' }
                    },
                    submit: JSON.stringify({
                        app_id: AP_CODE_ENTRY_ASYNC,
                        client_input_params: JSON.stringify({
                            context_data: 'structured-submit-ctx'
                        })
                    }),
                    foreign: {
                        app_id: 'com.bloks.www.unrelated.action',
                        server_params: { context_data: 'foreign-ctx' }
                    }
                }
            ],
            [{ status: 'ok' }]
        )
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const selection = await harness.coordinator.caaSelectTwoFactor('SMS')

        assert.equal(selection.screen, 'code_entry')
        assert.equal(selection.context, 'structured-submit-ctx')
        const codeEntryCall = harness.calls.find(
            (call) => call.endpoint === `bloks/apps/${AP_CODE_ENTRY}/`
        )!
        assert.equal(
            asRecord(parseParams(codeEntryCall).server_params).context_data,
            'structured-code-ctx'
        )
        await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        assert.equal(
            asRecord(parseParams(harness.calls.at(-1)!).server_params).context_data,
            'structured-submit-ctx'
        )
        assert.ok(!JSON.stringify(harness.calls).includes('foreign-ctx'))
    })

    it('reports unavailable instead of a ready code screen without submit context', async () => {
        const harness = pickerSelectionHarness(
            [
                screenWithAction(
                    chainedContext(AP_CODE_ENTRY, 'email-code-ctx') + ' (dqa "channel" "SMS")'
                ),
                screenWithAction(chainedContext(AP_CODE_ENTRY_ASYNC, 'sms-submit-ctx'))
            ],
            [screenWithAction('(dqa "channel" "SMS")'), { status: 'ok' }]
        )
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const selection = await harness.coordinator.caaSelectTwoFactor('EMAIL')

        assert.equal(selection.screen, 'unavailable')
        assert.equal(selection.method, 'EMAIL')
        assert.equal(selection.context, '')
        assert.equal(selection.gate, 'submit_context')
        assert.deepEqual(selection.methods, ['EMAIL', 'SMS', 'AFAD'])
        assert.equal(selection.context_present, true)
        assert.deepEqual(selection.presence, {
            code_entry_anchor_present: true,
            code_entry_async_anchor_present: false,
            challenge_picker_anchor_present: false,
            approve_anchor_present: false,
            param_map_present: true,
            context_data_literal_present: true
        })
        assert.equal(selection.reason, 'two-factor navigation stopped at submit_context')
        assert.ok(!JSON.stringify(selection).includes('email-code-ctx'))

        const callsBeforeSubmit = harness.calls.length
        const submit = await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        assert.equal(submit.logged_in, false)
        assert.equal(submit.screen, 'unavailable')
        assert.equal(submit.method, 'EMAIL')
        assert.equal(submit.gate, 'submit_context')
        assert.deepEqual(submit.methods, ['EMAIL', 'SMS', 'AFAD'])
        assert.deepEqual(submit.presence, selection.presence)
        assert.equal(harness.calls.length, callsBeforeSubmit)

        // The picker parameters survive the gate: another channel can
        // still be selected and submitted in the same attempt.
        const sms = await harness.coordinator.caaSelectTwoFactor('SMS')
        assert.equal(sms.screen, 'code_entry')
        assert.equal(sms.context, 'sms-submit-ctx')
        await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        assert.equal(
            asRecord(parseParams(harness.calls.at(-1)!).server_params).context_data,
            'sms-submit-ctx'
        )
    })

    it('does not borrow a foreign submit context for a coded channel', async () => {
        const harness = pickerSelectionHarness(
            [
                screenWithAction(
                    chainedContext(AP_CODE_ENTRY, 'code-ctx') +
                        ' ' +
                        chainedContext('com.bloks.www.unrelated.action', 'foreign-ctx')
                )
            ],
            [
                screenWithAction(
                    chainedMap(AP_CODE_ENTRY_ASYNC, { screen: 'generic' }) +
                        ' ' +
                        chainedContext('com.bloks.www.unrelated.other', 'foreign-ctx-2')
                )
            ]
        )
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const selection = await harness.coordinator.caaSelectTwoFactor('SMS')

        assert.equal(selection.screen, 'unavailable')
        assert.equal(selection.gate, 'submit_context')
        assert.equal(selection.presence?.code_entry_async_anchor_present, true)
        assert.ok(!JSON.stringify(selection).includes('foreign-ctx'))
        const callsBeforeSubmit = harness.calls.length
        const submit = await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        assert.equal(submit.gate, 'submit_context')
        assert.equal(submit.method, 'SMS')
        assert.equal(harness.calls.length, callsBeforeSubmit)
    })

    it('clears the previous channel submit context when switching channels', async () => {
        const harness = pickerSelectionHarness(
            [
                screenWithAction(chainedContext(AP_CODE_ENTRY_ASYNC, 'sms-submit-ctx')),
                screenWithAction(chainedContext(AP_CODE_ENTRY, 'email-code-ctx'))
            ],
            [{ status: 'ok' }, { status: 'ok' }]
        )
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        const sms = await harness.coordinator.caaSelectTwoFactor('SMS')
        assert.equal(sms.screen, 'code_entry')
        assert.equal(sms.context, 'sms-submit-ctx')

        const email = await harness.coordinator.caaSelectTwoFactor('EMAIL')
        assert.equal(email.screen, 'unavailable')
        assert.equal(email.gate, 'submit_context')
        assert.equal(email.method, 'EMAIL')

        const callsBeforeSubmit = harness.calls.length
        const submit = await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        assert.equal(submit.logged_in, false)
        assert.equal(submit.method, 'EMAIL')
        assert.equal(submit.gate, 'submit_context')
        assert.equal(harness.calls.length, callsBeforeSubmit)
        assert.ok(
            !harness.calls
                .slice(callsBeforeSubmit)
                .some((call) => JSON.stringify(call).includes('sms-submit-ctx'))
        )
    })

    it('reads the context from a later map in the same action segment', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                `"${AP_CODE_ENTRY}" (f4i (dkc "screen") (dkc "generic"))` +
                                ' (f4i (dkc "context_data") (dkc "code-ctx")) ' +
                                chainedContext('com.bloks.www.unrelated.action', 'foreign-ctx')
                        }
                    }
                },
                [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
                        }
                    }
                },
                [`bloks/async_action/${AP_CODE_ENTRY_ASYNC}/`]: { status: 'ok' }
            }
        })
        session.caaAac = 'aac-1'

        await coordinator.caaResolveTwoFactor('123456', { entry: 'entry-ctx' })

        assert.equal(calls.length, 3)
        assert.equal(asRecord(parseParams(calls[1]!).server_params).context_data, 'code-ctx')
        assert.equal(asRecord(parseParams(calls[2]!).server_params).context_data, 'submit-ctx')
    })

    it('reads the context from JSON-encoded server_params', async () => {
        const serverParams = JSON.stringify({ context_data: 'code-json-ctx' })
        const { coordinator, calls, session } = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                `"${AP_CODE_ENTRY}" (f4i (dkc "server_params") ` +
                                `(dkc ${JSON.stringify(serverParams)}))`
                        }
                    }
                },
                [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
                        }
                    }
                },
                [`bloks/async_action/${AP_CODE_ENTRY_ASYNC}/`]: { status: 'ok' }
            }
        })
        session.caaAac = 'aac-1'

        await coordinator.caaResolveTwoFactor('123456', { entry: 'entry-ctx' })

        assert.equal(calls.length, 3)
        assert.equal(asRecord(parseParams(calls[1]!).server_params).context_data, 'code-json-ctx')
    })

    it('preserves advertised methods and names the gate without borrowing a context', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                chainedMap(AP_CODE_ENTRY, { screen: 'generic' }) +
                                ' ' +
                                chainedContext('com.bloks.www.unrelated.action', 'foreign-ctx') +
                                ' (dqa "channel" "EMAIL")' +
                                ` "${AP_APPROVE}"`
                        }
                    }
                }
            }
        })
        session.caaAac = 'aac-1'

        const options = await coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        assert.equal(options.screen, 'unavailable')
        assert.equal(options.gate, 'code_entry_context')
        assert.deepEqual(options.methods, ['EMAIL', 'AFAD'])
        assert.deepEqual(options.presence, {
            code_entry_anchor_present: true,
            code_entry_async_anchor_present: false,
            challenge_picker_anchor_present: false,
            approve_anchor_present: true,
            param_map_present: true,
            context_data_literal_present: true
        })
        assert.ok(!JSON.stringify(options).includes('foreign-ctx'))
        assert.equal(calls.length, 1)
    })

    it('preserves methods when the picker screen carries no async parameters', async () => {
        const { coordinator, session } = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                chainedMap(AP_PICKER, { context_data: 'picker-ctx' }) +
                                ' (dqa "channel" "EMAIL")' +
                                ` "${AP_APPROVE}"`
                        }
                    }
                },
                [`bloks/apps/${AP_PICKER}/`]: {
                    status: 'ok',
                    layout: { bloks_payload: { action: '(dqa "channel" "SMS")' } }
                }
            }
        })
        session.caaAac = 'aac-1'

        const options = await coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })

        assert.equal(options.screen, 'unavailable')
        assert.equal(options.gate, 'picker_async_params')
        assert.deepEqual(options.methods, ['EMAIL', 'SMS', 'AFAD'])
        assert.equal(options.presence?.param_map_present, false)
        assert.equal(options.presence?.context_data_literal_present, false)
    })

    it('names the submit_context and picker_params gates with methods preserved', async () => {
        const entrypoint = {
            status: 'ok',
            layout: {
                bloks_payload: {
                    action: chainedContext(AP_CODE_ENTRY, 'code-ctx') + ' (dqa "channel" "EMAIL")'
                }
            }
        }
        const submitGate = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: entrypoint,
                [`bloks/apps/${AP_CODE_ENTRY}/`]: { status: 'ok' }
            }
        })
        submitGate.session.caaAac = 'aac-1'
        const submitOptions = await submitGate.coordinator.caaTwoFactorOptions({
            entry: 'entry-ctx'
        })
        assert.equal(submitOptions.screen, 'unavailable')
        assert.equal(submitOptions.gate, 'submit_context')
        assert.deepEqual(submitOptions.methods, ['EMAIL'])
        assert.equal(submitOptions.presence?.code_entry_async_anchor_present, false)

        const pickerGate = makeHarness({
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: entrypoint,
                [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
                        }
                    }
                },
                [`bloks/async_action/${AP_CODE_ENTRY_ASYNC}/`]: {
                    status: 'ok',
                    layout: { bloks_payload: { action: '(dqa "channel" "SMS")' } }
                }
            }
        })
        pickerGate.session.caaAac = 'aac-1'
        const pickerOptions = await pickerGate.coordinator.caaTwoFactorOptions({
            entry: 'entry-ctx'
        })
        assert.equal(pickerOptions.screen, 'unavailable')
        assert.equal(pickerOptions.gate, 'picker_params')
        assert.deepEqual(pickerOptions.methods, ['EMAIL', 'SMS'])
        assert.equal(pickerOptions.presence?.challenge_picker_anchor_present, false)
    })

    it('auto-prepares the access context when caaLoginSendRequest has none', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: {
                '/graphql_www': { data: { usdid_registration: { success: true } } },
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/':
                    {
                        status: 'ok',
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
                    challenge_nonce: 'nonce-1',
                    key_nonce: 'key-1'
                },
                'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/': {
                    status: 'ok'
                },
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/': {
                    status: 'ok'
                }
            }
        })
        assert.equal((session as JsonRecord).caaAac, undefined)

        const result = await coordinator.caaLoginSendRequest('user@example.com', { password: '' })

        assert.equal(result.status, 'ok')
        assert.equal((session as JsonRecord).caaAac, undefined)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                '/graphql_www',
                'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/',
                'attestation/create_android_keystore/',
                'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/',
                'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'
            ]
        )
    })

    it('normalizes an 8-digit backup code in the CAA two-factor path', async () => {
        const { coordinator, calls, session } = makeHarness()
        session.caaAac = 'aac-1'
        await coordinator.caaResolveTwoFactor('1234 5678', {
            entry: 'entry-ctx',
            codeEntry: 'code-ctx',
            submit: 'submit-ctx'
        })

        const submit = parseParams(calls.at(-1)!)
        assert.equal(
            calls.at(-1)?.endpoint,
            'bloks/async_action/com.bloks.www.ap.two_step_verification.code_entry_async/'
        )
        assert.equal(asRecord(submit.client_input_params).code, '12345678')
    })

    it('keeps a 6-digit TOTP code untouched in the CAA two-factor path', async () => {
        const { coordinator, calls, session } = makeHarness()
        session.caaAac = 'aac-1'
        await coordinator.caaResolveTwoFactor('123456', {
            entry: 'entry-ctx',
            codeEntry: 'code-ctx',
            submit: 'submit-ctx'
        })

        const submit = parseParams(calls.at(-1)!)
        assert.equal(asRecord(submit.client_input_params).code, '123456')
    })
})

describe('AuthFlowCoordinator number-matching approval poll', () => {
    const AP_POLL = `${AP_APPROVE}_async`
    const authorization =
        'Bearer IGT:2:' +
        Buffer.from(JSON.stringify({ ds_user_id: '99', sessionid: 'sid-99' })).toString('base64')

    const approveScreen = (action: string): JsonRecord => ({
        status: 'ok',
        layout: { bloks_payload: { action: `(bk.text "Tap 42 to verify") ${action}` } }
    })

    /** Poll action with nested server/client params, as a screen embeds it. */
    const pollAction = (context: string): string =>
        `"${AP_POLL}" (f4i (dkc "server_params" "client_input_params") ` +
        `(dkc (f4i (dkc "context_data") (dkc "${context}")) ` +
        '(f4i (dkc "device_id") (dkc "device-9"))))'

    /**
     * Approval candidate whose context is a client expression: present
     * on the screen, but not invocable from literals alone.
     */
    const unusableApproveCandidate = (): string =>
        `"${AP_POLL}" (f4i (dkc "server_params") ` +
        '(dkc (f4i (dkc "context_data" "device_id") ' +
        '(dkc (bk.data.Get "ctx") "device-9"))))'

    /** Bare screen program with no approval anchor or number match. */
    const bareScreen = (action: string): JsonRecord => ({
        status: 'ok',
        layout: { bloks_payload: { action } }
    })

    const afadHarness = (
        screen: JsonRecord,
        extra: HarnessOptions = {}
    ): ReturnType<typeof makeHarness> => {
        const harness = makeHarness({
            ...extra,
            responses: {
                [`bloks/async_action/${AP_ENTRYPOINT}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedMap(AP_PICKER, { context_data: 'picker-ctx' })
                        }
                    }
                },
                [`bloks/apps/${AP_PICKER}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action:
                                chainedMap(AP_PICKER_ASYNC, { context_data: 'async-ctx' }) +
                                ' (dqa "channel" "SMS") (dqa "channel" "AFAD")'
                        }
                    }
                },
                [`bloks/async_action/${AP_PICKER_ASYNC}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedMap(AP_APPROVE, {
                                context_data: 'approve-ctx',
                                INTERNAL_INFRA_screen_id: 'approve_from_another_device'
                            })
                        }
                    }
                },
                [`bloks/apps/${AP_APPROVE}/`]: screen,
                ...(extra.responses ?? {})
            }
        })
        harness.session.caaAac = 'aac-1'
        return harness
    }

    const selectAfad = async (harness: ReturnType<typeof makeHarness>) => {
        await harness.coordinator.caaTwoFactorOptions({ entry: 'entry-ctx' })
        return harness.coordinator.caaSelectTwoFactor('AFAD')
    }

    it('polls the async action embedded in the approval screen with refreshed params', async () => {
        const harness = afadHarness(
            approveScreen(
                pollAction('poll-ctx-1') +
                    ' ' +
                    chainedMap(AP_PICKER_ASYNC, { context_data: 'picker-again-ctx' }) +
                    ' ' +
                    chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
            ),
            {
                responseQueue: {
                    [`bloks/async_action/${AP_POLL}/`]: [
                        approveScreen(chainedMap(AP_POLL, { context_data: 'poll-ctx-2' })),
                        {
                            status: 'ok',
                            layout: {
                                bloks_payload: { action: embeddedLoginAction(authorization) }
                            }
                        }
                    ]
                }
            }
        )

        const selection = await selectAfad(harness)
        assert.equal(selection.screen, 'approve_from_another_device')
        assert.equal(selection.number_match, '42')
        assert.equal(selection.approval_poll?.outcome, 'pending')
        assert.equal(selection.approval_poll?.action_present, true)
        assert.equal(selection.approval_poll?.action_kind, 'approve_async')
        assert.equal(selection.approval_poll?.action_suffix, 'approve_device_async')
        assert.deepEqual(selection.approval_poll?.param_presence, {
            context_data_present: true,
            screen_id_present: false,
            aac_present: false,
            device_id_present: true,
            expression_params_present: false
        })
        assert.equal(selection.approval_poll?.candidate_count, 1)
        assert.equal(selection.approval_poll?.candidate_usable, true)
        assert.equal(selection.approval_poll?.ambiguous, false)
        assert.deepEqual(selection.approval_poll?.candidate_kinds, ['approve_async'])
        assert.equal(selection.approval_poll?.presence.number_match_present, true)
        assert.ok(!JSON.stringify(selection.approval_poll).includes('poll-ctx'))

        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })

        assert.equal(result.logged_in, true)
        assert.equal(result.number_match, '42')
        const diagnostic = result.approval_poll as JsonRecord
        assert.equal(diagnostic.outcome, 'approved')
        assert.equal(diagnostic.step, 'approve_poll')
        assert.equal(diagnostic.polls, 2)
        assert.ok(!JSON.stringify(diagnostic).includes('poll-ctx'))
        assert.equal(harness.session.cookies.sessionid, 'sid-99')

        const pollCalls = harness.calls.filter(
            (call) => call.endpoint === `bloks/async_action/${AP_POLL}/`
        )
        assert.equal(pollCalls.length, 2)
        const first = parseParams(pollCalls[0]!)
        assert.equal(asRecord(first.server_params).context_data, 'poll-ctx-1')
        assert.equal(asRecord(first.client_input_params).device_id, 'device-9')
        assert.equal(asRecord(first.client_input_params).aac, 'aac-1')
        // The waiting response embedded the action again: its refreshed
        // context, not the first one, drives the second poll.
        const second = parseParams(pollCalls[1]!)
        assert.equal(asRecord(second.server_params).context_data, 'poll-ctx-2')
        // The approval screen app is opened once, never re-opened as a poll.
        assert.equal(
            harness.calls.filter((call) => call.endpoint === `bloks/apps/${AP_APPROVE}/`).length,
            1
        )
        assert.equal(harness.coordinator.lastCaaTwoFactorStep(), 'approve_poll')
    })

    it('keeps polling when a waiting response re-embeds an unusable approve candidate', async () => {
        const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
            responseQueue: {
                [`bloks/async_action/${AP_POLL}/`]: [
                    bareScreen(unusableApproveCandidate()),
                    bareScreen(embeddedLoginAction(authorization))
                ]
            }
        })
        await selectAfad(harness)

        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })

        assert.equal(result.logged_in, true)
        const diagnostic = result.approval_poll as JsonRecord
        assert.equal(diagnostic.outcome, 'approved')
        assert.equal(diagnostic.polls, 2)
        assert.equal(diagnostic.action_present, true)
        // The final screen carried no candidate of its own.
        assert.equal(diagnostic.candidate_usable, false)
        assert.equal(diagnostic.ambiguous, false)
        assert.deepEqual(diagnostic.candidate_kinds, [])
        const pollCalls = harness.calls.filter(
            (call) => call.endpoint === `bloks/async_action/${AP_POLL}/`
        )
        assert.equal(pollCalls.length, 2)
        // The non-invocable candidate never replaced the retained
        // action: both polls sent the originally chained context.
        for (const call of pollCalls) {
            assert.equal(asRecord(parseParams(call).server_params).context_data, 'poll-ctx-1')
        }
    })

    it('keeps polling when a waiting response ties approve candidates', async () => {
        const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
            responseQueue: {
                [`bloks/async_action/${AP_POLL}/`]: [
                    bareScreen(
                        chainedMap(AP_POLL, { context_data: 'poll-ctx-2' }) +
                            ' ' +
                            chainedMap(`${AP_APPROVE}.async`, { context_data: 'poll-ctx-3' })
                    ),
                    bareScreen(embeddedLoginAction(authorization))
                ]
            }
        })
        await selectAfad(harness)

        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })

        assert.equal(result.logged_in, true)
        assert.equal((result.approval_poll as JsonRecord).polls, 2)
        const pollCalls = harness.calls.filter(
            (call) => call.endpoint === `bloks/async_action/${AP_POLL}/`
        )
        assert.equal(pollCalls.length, 2)
        for (const call of pollCalls) {
            assert.equal(asRecord(parseParams(call).server_params).context_data, 'poll-ctx-1')
        }
    })

    it('times out by name when only unusable-candidate waiting screens return', async () => {
        const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
            responses: {
                [`bloks/async_action/${AP_POLL}/`]: bareScreen(unusableApproveCandidate())
            }
        })
        await selectAfad(harness)

        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 250,
            intervalMs: 100
        })

        assert.equal(result.logged_in, false)
        assert.equal(result.screen, 'approve_from_another_device')
        assert.equal(result.reason, 'approval not detected before timeout')
        const diagnostic = result.approval_poll as JsonRecord
        assert.equal(diagnostic.outcome, 'timeout')
        assert.ok(Number(diagnostic.polls) >= 2)
        assert.equal(diagnostic.action_present, true)
        assert.equal(diagnostic.candidate_usable, false)
        assert.equal(diagnostic.ambiguous, false)
        assert.deepEqual(diagnostic.candidate_kinds, ['approve_async'])
        assert.equal(diagnostic.params_refreshed, false)
        assert.equal(asRecord(diagnostic.param_presence).expression_params_present, true)
        assert.ok(!JSON.stringify(diagnostic).includes('poll-ctx'))
    })

    it('names denial, expiry and challenge instead of timing out', async () => {
        const cases: ReadonlyArray<readonly [string, string, string]> = [
            ['This request was denied on the other device', 'approval_denied', 'denied'],
            ['This approval request has expired', 'approval_expired', 'expired'],
            ['challenge_required', 'approval_challenge', 'challenge']
        ]
        for (const [text, screen, outcome] of cases) {
            const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
                responseQueue: {
                    [`bloks/async_action/${AP_POLL}/`]: [
                        // A re-embedded approval candidate must not mask
                        // a real terminal state.
                        bareScreen(`(bk.text "${text}") ${unusableApproveCandidate()}`)
                    ]
                }
            })
            await selectAfad(harness)
            const result = await harness.coordinator.caaWaitForTwoFactorApproval({
                timeoutMs: 5_000,
                intervalMs: 1
            })
            assert.equal(result.logged_in, false, text)
            assert.equal(result.screen, screen, text)
            const diagnostic = result.approval_poll as JsonRecord
            assert.equal(diagnostic.outcome, outcome, text)
            assert.equal(diagnostic.polls, 1, text)
            assert.equal(diagnostic.candidate_usable, false, text)
            assert.equal(diagnostic.ambiguous, false, text)
            assert.deepEqual(diagnostic.candidate_kinds, ['approve_async'], text)
        }
    })

    it('stops with a named diagnostic when the screen embeds no poll action', async () => {
        const harness = afadHarness(
            approveScreen(
                chainedMap(AP_PICKER_ASYNC, { context_data: 'picker-again-ctx' }) +
                    ' ' +
                    chainedContext(AP_CODE_ENTRY_ASYNC, 'submit-ctx')
            )
        )
        const selection = await selectAfad(harness)
        assert.equal(selection.approval_poll?.outcome, 'poll_action_missing')
        assert.equal(selection.approval_poll?.action_present, false)
        assert.equal(selection.approval_poll?.action_kind, 'none')
        assert.equal(selection.approval_poll?.action_suffix, 'none')
        assert.equal(selection.approval_poll?.candidate_count, 0)
        assert.equal(selection.approval_poll?.async_action_count, 2)
        assert.equal(selection.approval_poll?.presence.async_action_present, true)
        assert.equal(selection.approval_poll?.presence.poll_action_present, false)

        const callsBefore = harness.calls.length
        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })
        assert.equal(result.logged_in, false)
        assert.equal(result.gate, 'approval_poll_action')
        assert.equal(result.step, 'approve_from_another_device')
        assert.equal((result.approval_poll as JsonRecord).outcome, 'poll_action_missing')
        // No blind loop and no re-opening of the approval screen.
        assert.equal(harness.calls.length, callsBefore)
    })

    it('refuses to guess between equally ranked poll actions', async () => {
        const harness = afadHarness(
            approveScreen(
                chainedMap(AP_POLL, { context_data: 'poll-ctx-1' }) +
                    ' ' +
                    chainedMap(`${AP_APPROVE}.async`, { context_data: 'poll-ctx-2' })
            )
        )
        const selection = await selectAfad(harness)
        assert.equal(selection.approval_poll?.outcome, 'poll_action_ambiguous')
        assert.equal(selection.approval_poll?.action_kind, 'ambiguous')
        assert.equal(selection.approval_poll?.action_suffix, 'ambiguous')
        assert.equal(selection.approval_poll?.candidate_count, 2)
        assert.equal(selection.approval_poll?.candidate_usable, false)
        assert.equal(selection.approval_poll?.ambiguous, true)
        assert.deepEqual(selection.approval_poll?.candidate_kinds, ['approve_async'])

        const callsBefore = harness.calls.length
        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })
        assert.equal(result.logged_in, false)
        assert.equal(result.gate, 'approval_poll_action')
        assert.equal((result.approval_poll as JsonRecord).outcome, 'poll_action_ambiguous')
        assert.equal(harness.calls.length, callsBefore)
    })

    it('respects the timeout while the approval is still pending', async () => {
        const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
            responses: {
                [`bloks/async_action/${AP_POLL}/`]: approveScreen(
                    chainedMap(AP_POLL, { context_data: 'poll-ctx-2' })
                )
            }
        })
        await selectAfad(harness)
        const started = Date.now()
        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 250,
            intervalMs: 100
        })
        const elapsed = Date.now() - started
        assert.equal(result.logged_in, false)
        assert.equal(result.reason, 'approval not detected before timeout')
        assert.equal((result.approval_poll as JsonRecord).outcome, 'timeout')
        assert.ok(Number((result.approval_poll as JsonRecord).polls) >= 2)
        assert.ok(elapsed >= 200 && elapsed < 2_000, `elapsed ${elapsed}`)
        assert.equal(
            harness.calls.filter((call) => call.endpoint === `bloks/apps/${AP_APPROVE}/`).length,
            1
        )
    })

    it('names a 404 from the poll step', async () => {
        const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
            throwErrorOn: {
                [`bloks/async_action/${AP_POLL}/`]: new ClientStatusFail('status fail', {}, 404)
            }
        })
        await selectAfad(harness)
        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })
        assert.equal(result.logged_in, false)
        assert.equal(result.screen, 'unavailable')
        assert.equal(result.step, 'approve_poll')
        assert.equal(result.http_status, 404)
        assert.equal((result.approval_poll as JsonRecord).outcome, 'rejected')
        assert.equal((result.approval_poll as JsonRecord).polls, 1)
    })

    it('does not invoke a poll action whose context is a client expression', async () => {
        const AP_TIMER = 'com.bloks.www.ap.two_step_verification.timer_async'
        const harness = afadHarness(
            approveScreen(
                `"${AP_TIMER}" (f4i (dkc "server_params" "client_input_params") ` +
                    '(dkc (f4i (dkc "context_data") ' +
                    '(dkc (bk.data.Get "ctx"))) ' +
                    '(f4i (dkc "aac") (dkc (bk.data.Get "aac")))))'
            ),
            {
                responseQueue: {
                    [`bloks/async_action/${AP_PICKER_ASYNC}/`]: [
                        {
                            status: 'ok',
                            layout: {
                                bloks_payload: {
                                    action: chainedMap(AP_APPROVE, {
                                        context_data: 'approve-ctx',
                                        INTERNAL_INFRA_screen_id: 'approve_from_another_device'
                                    })
                                }
                            }
                        },
                        {
                            status: 'ok',
                            layout: {
                                bloks_payload: {
                                    action: chainedContext(AP_CODE_ENTRY_ASYNC, 'sms-code-ctx')
                                }
                            }
                        }
                    ]
                },
                responses: {
                    [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                        status: 'ok',
                        layout: {
                            bloks_payload: {
                                action: chainedContext(AP_CODE_ENTRY_ASYNC, 'sms-submit-ctx')
                            }
                        }
                    }
                }
            }
        )

        const selection = await selectAfad(harness)
        assert.equal(selection.screen, 'approve_from_another_device')
        assert.equal(selection.approval_poll?.outcome, 'poll_action_missing')
        assert.equal(selection.approval_poll?.action_present, false)
        assert.equal(selection.approval_poll?.action_kind, 'two_step_async')
        assert.equal(selection.approval_poll?.action_suffix, 'timer_async')
        assert.equal(selection.approval_poll?.candidate_count, 1)
        assert.equal(selection.approval_poll?.candidate_usable, false)
        assert.equal(selection.approval_poll?.ambiguous, false)
        assert.deepEqual(selection.approval_poll?.candidate_kinds, ['two_step_async'])
        assert.equal(selection.approval_poll?.async_action_count, 1)
        assert.deepEqual(selection.approval_poll?.param_presence, {
            context_data_present: true,
            screen_id_present: false,
            aac_present: true,
            device_id_present: false,
            expression_params_present: true
        })
        assert.equal(selection.approval_poll?.presence.timer_present, true)
        assert.ok(!JSON.stringify(selection.approval_poll).includes('approve-ctx'))

        // The action is never invoked without the field its expression
        // would have supplied: no request, no bare 404.
        const callsBefore = harness.calls.length
        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })
        assert.equal(result.logged_in, false)
        assert.equal(result.gate, 'approval_poll_action')
        assert.deepEqual(result.methods, ['SMS', 'AFAD'])
        assert.equal(harness.calls.length, callsBefore)
        assert.equal(
            harness.calls.filter((call) => call.endpoint === `bloks/async_action/${AP_TIMER}/`)
                .length,
            0
        )

        // SMS remains selectable in the same attempt from the retained
        // picker parameters, and its code can be submitted.
        const sms = await harness.coordinator.caaSelectTwoFactor('SMS')
        assert.equal(sms.screen, 'code_entry')
        assert.equal(sms.context, 'sms-submit-ctx')
        const pickerCalls = harness.calls.filter(
            (call) => call.endpoint === `bloks/async_action/${AP_PICKER_ASYNC}/`
        )
        assert.equal(pickerCalls.length, 2)
        const smsSelection = parseParams(pickerCalls[1]!)
        assert.equal(asRecord(smsSelection.server_params).selected_challenge, 'SMS')
        assert.equal(asRecord(smsSelection.server_params).context_data, 'async-ctx')
        await harness.coordinator.caaSubmitSelectedTwoFactorCode('123456')
        const submit = parseParams(harness.calls.at(-1)!)
        assert.equal(asRecord(submit.server_params).context_data, 'sms-submit-ctx')
        assert.equal(asRecord(submit.client_input_params).code, '123456')
    })

    it('fills known client expressions and keeps typed literals on the poll', async () => {
        const AP_REFRESH = 'com.bloks.www.bloks.ap.two_step_verification.refresh.async'
        const harness = afadHarness(
            approveScreen(
                `"${AP_REFRESH}" (f4i (dkc "server_params" "client_input_params") ` +
                    '(dkc (f4i (dkc "aac" "is_poll" "interval" "note") ' +
                    '(dkc "server-aac" true 5 null)) ' +
                    '(f4i (dkc "device_id" "family_device_id" "machine_id" "aac") ' +
                    '(dkc (bk.data.Get "d") (bk.data.Get "f") ' +
                    '(bk.data.Get "m") (bk.data.Get "a"))))) ' +
                    // A later map in the same segment belongs to another
                    // component; its context must never be borrowed.
                    '(f4i (dkc "context_data") (dkc "foreign-ctx"))'
            ),
            {
                responseQueue: {
                    [`bloks/async_action/${AP_REFRESH}/`]: [
                        {
                            status: 'ok',
                            layout: {
                                bloks_payload: { action: embeddedLoginAction(authorization) }
                            }
                        }
                    ]
                }
            }
        )

        const selection = await selectAfad(harness)
        assert.equal(selection.approval_poll?.outcome, 'pending')
        assert.equal(selection.approval_poll?.action_kind, 'two_step_async')
        assert.equal(selection.approval_poll?.action_suffix, 'refresh_async')
        assert.deepEqual(selection.approval_poll?.param_presence, {
            context_data_present: false,
            screen_id_present: false,
            aac_present: true,
            device_id_present: true,
            expression_params_present: true
        })

        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })
        assert.equal(result.logged_in, true)
        const pollCalls = harness.calls.filter(
            (call) => call.endpoint === `bloks/async_action/${AP_REFRESH}/`
        )
        assert.equal(pollCalls.length, 1)
        const poll = parseParams(pollCalls[0]!)
        const server = asRecord(poll.server_params)
        // Chained server params keep their types and their own aac, as
        // the picker selection keeps them; missing screen fields come
        // from the approval screen itself, never from a foreign map.
        assert.equal(server.aac, 'server-aac')
        assert.equal(server.is_poll, true)
        assert.equal(server.interval, 5)
        assert.equal(server.note, null)
        assert.equal(server.context_data, 'approve-ctx')
        assert.equal(server.INTERNAL_INFRA_screen_id, 'approve_from_another_device')
        assert.equal(server.device_id, 'uuid-1')
        const client = asRecord(poll.client_input_params)
        assert.equal(client.device_id, 'android-1')
        assert.equal(client.family_device_id, 'phone-1')
        assert.equal(client.machine_id, 'mid-1')
        assert.equal(client.aac, 'aac-1')
        assert.ok(!JSON.stringify(poll).includes('(bk.data'))
        assert.ok(!JSON.stringify(poll).includes('foreign-ctx'))
    })

    it('keeps SMS selectable after a rejected poll', async () => {
        const harness = afadHarness(approveScreen(pollAction('poll-ctx-1')), {
            throwErrorOn: {
                [`bloks/async_action/${AP_POLL}/`]: new ClientStatusFail('status fail', {}, 404)
            },
            responseQueue: {
                [`bloks/async_action/${AP_PICKER_ASYNC}/`]: [
                    {
                        status: 'ok',
                        layout: {
                            bloks_payload: {
                                action: chainedMap(AP_APPROVE, {
                                    context_data: 'approve-ctx',
                                    INTERNAL_INFRA_screen_id: 'approve_from_another_device'
                                })
                            }
                        }
                    },
                    {
                        status: 'ok',
                        layout: {
                            bloks_payload: {
                                action: chainedContext(AP_CODE_ENTRY_ASYNC, 'sms-code-ctx')
                            }
                        }
                    }
                ]
            },
            responses: {
                [`bloks/apps/${AP_CODE_ENTRY}/`]: {
                    status: 'ok',
                    layout: {
                        bloks_payload: {
                            action: chainedContext(AP_CODE_ENTRY_ASYNC, 'sms-submit-ctx')
                        }
                    }
                }
            }
        })
        await selectAfad(harness)
        const result = await harness.coordinator.caaWaitForTwoFactorApproval({
            timeoutMs: 5_000,
            intervalMs: 1
        })
        assert.equal(result.logged_in, false)
        assert.equal((result.approval_poll as JsonRecord).outcome, 'rejected')
        assert.deepEqual(result.methods, ['SMS', 'AFAD'])

        const sms = await harness.coordinator.caaSelectTwoFactor('SMS')
        assert.equal(sms.screen, 'code_entry')
        assert.equal(sms.context, 'sms-submit-ctx')
        // The stale approval wait no longer polls after switching.
        assert.deepEqual(await harness.coordinator.caaWaitForTwoFactorApproval(), {
            logged_in: false,
            reason: 'no pending number-matching approval'
        })
    })

    it('reports no pending approval before any AFAD selection', async () => {
        const { coordinator, calls } = makeHarness()
        assert.deepEqual(await coordinator.caaWaitForTwoFactorApproval(), {
            logged_in: false,
            reason: 'no pending number-matching approval'
        })
        assert.equal(calls.length, 0)
    })
})

describe('AuthFlowCoordinator TOTP and password helpers', () => {
    it('reads the seed, enables backup codes and disables TOTP', async () => {
        const { coordinator, calls } = makeHarness({
            responses: {
                'accounts/generate_two_factor_totp_key/': { status: 'ok', totp_seed: 'SEED' },
                'accounts/enable_totp_two_factor/': { status: 'ok', backup_codes: ['a', 'b', 3] },
                'accounts/disable_totp_two_factor/': { status: 'ok' }
            }
        })

        assert.equal(await coordinator.totpGenerateSeed(), 'SEED')
        assert.deepEqual(await coordinator.totpEnable('111111'), ['a', 'b'])
        assert.equal(await coordinator.totpDisable(), true)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'accounts/generate_two_factor_totp_key/',
                'accounts/enable_totp_two_factor/',
                'accounts/disable_totp_two_factor/'
            ]
        )
        assert.equal(calls[0]?.data._uuid, 'uuid-1')
        assert.equal(calls[0]?.data.device_id, 'android-1')
        assert.equal(calls[1]?.data.verification_code, '111111')
        assert.equal(calls[1]?.options.login, true)
    })

    it('reads password keys from headers and encrypts a reversible envelope', async () => {
        const { headers } = createKeyHeaders()
        const { coordinator, calls } = makeHarness({ headers, throwOn: ['launcher/sync/'] })

        const keys = await coordinator.passwordPublicKeys()
        assert.equal(keys.keyId, 1)
        assert.equal(calls[0]?.endpoint, 'launcher/sync/')
        assert.equal(calls[0]?.data.server_config_retrieval, '1')

        const envelope = await coordinator.passwordEncrypt('secret')
        const parts = envelope.split(':')
        assert.equal(parts[0], '#PWD_INSTAGRAM')
        assert.equal(parts[1], '4')
        const blob = Buffer.from(parts[3]!, 'base64')
        assert.equal(blob[0], 0x01)
        assert.equal(blob[1], 1)
        assert.equal(blob.subarray(2, 14).length, 12)
        const rsaSize = blob.readUInt16LE(14)
        const encryptedKey = blob.subarray(16, 16 + rsaSize)
        const tag = blob.subarray(16 + rsaSize, 32 + rsaSize)
        const ciphertext = blob.subarray(32 + rsaSize)
        assert.ok(encryptedKey.length > 0)
        assert.equal(tag.length, 16)
        assert.ok(ciphertext.length > 0)
        assert.match(parts[2]!, /^\d+$/)
    })

    it('sets a password through the challenge app', async () => {
        const { headers } = createKeyHeaders()
        const { coordinator, calls } = makeHarness({
            headers,
            responses: {
                'bloks/apps/com.instagram.challenge.navigation.take_challenge/': { status: 'ok' }
            }
        })

        assert.equal(await coordinator.resetPassword('challenge-token', 'new-secret'), true)
        const call = calls.at(-1)!
        assert.equal(call.endpoint, 'bloks/apps/com.instagram.challenge.navigation.take_challenge/')
        assert.equal(call.data.challenge_context, 'challenge-token')
        assert.equal(call.data.bloks_versioning_id, 'bloks-hash')
        assert.match(String(call.data.enc_new_password1), /^#PWD_INSTAGRAM:4:/)
        assert.equal(call.data.enc_new_password1, call.data.enc_new_password2)
        assert.equal(call.options.signed, false)
    })
})

describe('AuthFlowCoordinator device and login helpers', () => {
    it('registers a P-256 identity through graphql_www', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: { '/graphql_www': { data: { usdid_registration: { success: true } } } }
        })

        assert.equal(await coordinator.usdidRegister(), true)
        const call = calls[0]!
        assert.equal(call.endpoint, '/graphql_www')
        assert.equal(call.options.url, 'https://b.i.instagram.com/graphql_www')
        assert.equal(call.options.signed, false)
        const body = new URLSearchParams(String(call.options.body))
        assert.equal(body.get('fb_api_req_friendly_name'), 'IGUSDIDRegistrationMutation')
        assert.equal(body.get('client_doc_id'), '124930351917786857261002920888')
        assert.equal(
            (call.options.headers as JsonRecord)['X-Root-Field-Name'],
            'usdid_registration'
        )
        const variables = JSON.parse(body.get('variables')!) as JsonRecord
        const token = asRecord(asRecord(variables.input).usdid_token).sensitive_string_value
        assert.equal(typeof token, 'string')
        assert.equal((session as JsonRecord).usdidRegistered, true)
        const firstUsdid = (session as JsonRecord).usdid

        assert.equal(await coordinator.usdidRegister(), true)
        assert.equal((session as JsonRecord).usdid, firstUsdid)
    })

    it('syncs device features and reads recovery prefill candidates', async () => {
        const { coordinator, calls } = makeHarness()

        await coordinator.syncDeviceFeatures()
        await coordinator.getPrefillCandidates()

        assert.equal(calls[0]?.endpoint, 'qe/sync/')
        assert.equal(calls[0]?.data.id, 'uuid-1')
        assert.equal(calls[0]?.data._uid, '42')
        assert.equal(calls[0]?.options.login, false)
        assert.equal(calls[1]?.endpoint, 'accounts/get_prefill_candidates/')
        const points = JSON.parse(String(calls[1]?.data.client_contact_points)) as JsonRecord[]
        assert.equal(points[0]?.value, 'tester')
        assert.equal(points[0]?.source, 'last_login_attempt')
        assert.equal(calls[1]?.data.usages, '["account_recovery_omnibox"]')
        assert.equal(calls[1]?.data._csrftoken, 'csrf-token')
    })

    it('logs in with a one-tap nonce', async () => {
        const { coordinator, calls } = makeHarness()
        await coordinator.oneTapAppLogin('nonce-1')

        assert.equal(calls[0]?.endpoint, 'accounts/one_tap_app_login/')
        assert.equal(calls[0]?.data.login_nonce, 'nonce-1')
        assert.equal(calls[0]?.data.user_id, 42)
        assert.equal(calls[0]?.data.device_id, 'uuid-1')
        assert.equal(calls[0]?.data.phone_id, 'phone-1')
    })
})

describe('AuthFlowCoordinator ephemeral CAA state', () => {
    const prepareResponses = (aac: string): Record<string, JsonRecord> => ({
        '/graphql_www': { data: { usdid_registration: { success: true } } },
        'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/': {
            status: 'ok',
            layout: {
                bloks_payload: {
                    data: [{ data: { key: 'CAA_ACCOUNT_ACCESS_CONTEXT:aac', initial: aac } }]
                }
            }
        },
        'attestation/create_android_keystore/': { challenge_nonce: 'nonce-1' },
        'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/': { status: 'ok' }
    })

    it('mints a fresh waterfall per prepare and clears the previous aac first', async () => {
        const { coordinator, calls, session } = makeHarness({
            responses: prepareResponses('aac-1')
        })
        session.caaAac = 'aac-stale'
        session.caaWaterfallId = 'waterfall-stale'
        assert.equal(await coordinator.caaLoginPrepare('user@example.com'), true)
        assert.equal(await coordinator.caaLoginPrepare('user@example.com'), true)
        const processCalls = calls.filter((call) =>
            call.endpoint.includes('process_client_data_and_redirect')
        )
        const waterfalls = processCalls.map((call) => parseParams(call).waterfall_id)
        assert.equal(waterfalls.length, 2)
        assert.notEqual(waterfalls[0], waterfalls[1])
        assert.ok(!waterfalls.includes('waterfall-stale'))
        assert.equal(session.caaAac, undefined)
        assert.equal(session.caaWaterfallId, undefined)
        for (const call of calls) {
            const headers = asRecord(call.options.headers)
            assert.equal(headers.Origin, undefined)
            assert.equal(headers.Referer, undefined)
            assert.equal(headers['Sec-Fetch-Site'], undefined)
            const friendly = headers['X-FB-Friendly-Name']
            if (typeof friendly === 'string') assert.ok(!friendly.includes('//'))
        }
    })

    it('only takes the access context from process_client_data', async () => {
        const responses = prepareResponses('aac-process')
        responses['bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/'] = {
            status: 'ok',
            layout: {
                bloks_payload: {
                    data: [
                        {
                            data: {
                                key: 'CAA_ACCOUNT_ACCESS_CONTEXT:aac',
                                initial: 'aac-oauth-must-not-win'
                            }
                        }
                    ]
                }
            }
        }
        responses['bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/'] = {
            status: 'ok'
        }
        const { coordinator, calls } = makeHarness({ responses })
        await coordinator.caaLoginSendRequest('user@example.com', { password: '' })
        const oauth = calls.find((call) => call.endpoint.includes('oauth.token.fetch'))!
        assert.equal(asRecord(parseParams(oauth).client_input_params).aac, 'aac-process')
        // The lean manual send does not carry the access context.
        const send = calls.at(-1)!
        assert.ok(!('client_input_params' in parseParams(send)))
    })

    it('refreshes the identity header on prepare when already registered', async () => {
        const { coordinator, calls, context, session } = makeHarness({
            responses: prepareResponses('aac-1')
        })
        const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
        session.usdid = 'device-1'
        session.usdidKid = 'kid-1'
        session.usdidPrivateKey = pair.privateKey
            .export({ type: 'pkcs8', format: 'pem' })
            .toString()
        session.usdidRegistered = true
        const soon = Math.floor(Date.now() / 1000) + 120
        session.usdidHeader = `device-1.${soon}.old`
        session.usdidHeaderExpiresAt = soon
        context.usdidHeader = session.usdidHeader
        context.usdidHeaderExpiresAt = soon

        assert.equal(await coordinator.caaLoginPrepare('user@example.com'), true)
        assert.ok(!calls.some((call) => call.endpoint === '/graphql_www'))
        assert.notEqual(context.usdidHeader, `device-1.${soon}.old`)
        assert.ok((context.usdidHeaderExpiresAt ?? 0) > soon + 300)
        assert.equal(coordinator.lastUsdidRegistrationOutcome()?.alreadyRegistered, true)
    })
})
