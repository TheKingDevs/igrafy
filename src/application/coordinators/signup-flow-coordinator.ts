import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { asJsonRecord, get, ok, post, randomUuid, type JsonRecord } from './content-shared.js'
import { asRecord, compactJson, generateUuid } from '@shared/utils.js'
import {
    INSTAGRAM_WEB_HOST,
    INSTAGRAM_WWW_URL,
    instagramWebGraphqlUrl
} from '@shared/instagram-links.js'

/** Dependencies required by the signup-flow coordinator. */
export interface SignupFlowCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger?: Logger
}

interface CaaRegOptions {
    readonly state?: JsonRecord
    readonly currentStep?: number
    readonly clientInputParams?: JsonRecord
    readonly serverParams?: JsonRecord
    readonly clientDocId?: string
    readonly domain?: string
    readonly bloksVersioningId?: string
}

interface CaaRegGraphqlInput extends CaaRegOptions {
    readonly app: string
}

interface SignupCaaEmailExtra {
    readonly code?: string
    readonly fullName?: string
    readonly year?: number
    readonly month?: number
    readonly day?: number
    readonly state?: JsonRecord
    readonly clientInputParams?: JsonRecord
    readonly serverParams?: JsonRecord
}

interface MutableCaaState {
    deviceId: string
    familyDeviceId: string
    qeDeviceId: string
    waterfallId: string
    machineId: string
    flowInfo: string
    regInfo: string
    regContext?: string
    emailToken?: string
}

const CAA_DOMAIN = INSTAGRAM_WEB_HOST
const CAA_GRAPHQL_DOC_ID = '356548512614739681018024088968'
const CAA_CONTACTPOINT_DOC_ID = '253360298312778871684788706414'
const GRAPHQL_WWW_ENDPOINT = '/graphql_www'
const CONTACT_POINT_APPS: ReadonlySet<string> = new Set([
    'com.bloks.www.bloks.caa.reg.contactpoint_phone',
    'com.bloks.www.bloks.caa.reg.contactpoint_email',
    'com.bloks.www.bloks.caa.reg.transition'
])
const FLOW_INFO = compactJson({ flow_name: 'new_to_family_ig_default', flow_type: 'ntf' })
const FLOW_SOURCE = 'login_home_native_integration_point'
const OFFLINE_EXPERIMENT_GROUP = 'caa_iteration_v3_perf_ig_4'
const LAYERED_EXPERIMENT_GROUP = 'Deploy: Not in Experiment'
const BLOKS_REDIRECT_ACTION = 'com.bloks.www.ig.challenge.redirect.async'
const TAKE_CHALLENGE_ENDPOINT = 'bloks/apps/com.instagram.challenge.navigation.take_challenge/'
const WWW_HOME_URL = INSTAGRAM_WWW_URL

const pickString = (source: JsonRecord, keys: readonly string[]): string => {
    for (const key of keys) {
        const value = source[key]
        if (typeof value === 'string' && value) return value
    }
    return ''
}

const finiteNumber = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback

/** Reject non-integer, out-of-range or impossible birth dates locally. */
const assertValidBirthDate = (day: number, month: number, year: number): void => {
    const valid =
        Number.isInteger(day) &&
        Number.isInteger(month) &&
        Number.isInteger(year) &&
        year >= 1900 &&
        month >= 1 &&
        month <= 12 &&
        day >= 1 &&
        day <= 31
    if (!valid) {
        throw new TypeError(
            `Invalid date of birth: day=${day}, month=${month}, year=${year} (expected integers forming a real date)`
        )
    }
    const date = new Date(Date.UTC(year, month - 1, day))
    const roundTrips =
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    if (!roundTrips || date.getTime() > Date.now()) {
        throw new TypeError(
            `Invalid date of birth: day=${day}, month=${month}, year=${year} (expected a real date not in the future)`
        )
    }
}

/** Fifteen-digit input ids in the range used by current Bloks screens. */
const largeInputId = (): number =>
    Number(BigInt(`0x${generateUuid().replace(/-/g, '').slice(0, 12)}`) % 900000000000000n) +
    100000000000000

/** Device/network signals sent by current CAA registration screens. */
const caaNetworkInfo = (): JsonRecord => ({
    active_subscriptions_info: null,
    default_subscription_info: {
        network_type: 13,
        is_data_roaming: 1,
        is_esim: null,
        is_gsm_roaming: 0,
        is_sim_sms_capable: null,
        is_mobile_data_enabled: 1,
        sim_carrier_id: 1,
        sim_carrier_id_name: 'T-Mobile - US',
        sim_state: 5,
        sim_operator: '310270',
        sim_operator_name: 'T-Mobile',
        signal_strength: 4,
        group_id_level_1: null,
        network_operator: '310260'
    },
    is_airplane_mode: 0,
    is_active_network_cellular: 0,
    is_device_sms_capable: 1,
    sim_count: 1,
    is_wifi: 1
})

/** Legacy signup checks and current CAA/Bloks registration flows. */
export class SignupFlowCoordinator {
    private cachedFbDtsg = ''

    public constructor(private readonly deps: SignupFlowCoordinatorDependencies) {}

    /** Read the consent configuration advertised for signup. */
    public getSignupConfig(): Promise<JsonRecord> {
        const { api, session } = this.deps
        return get(
            api,
            'consent/get_signup_config/',
            { guid: session.uuids.uuid, main_account_selected: false },
            { login: true }
        )
    }

    /** Check whether a username can be registered. */
    public checkUsername(username: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        return post(
            api,
            'users/check_username/',
            { username, _uuid: session.uuids.uuid },
            { login: true }
        )
    }

    /** Check whether an email address is valid and available. */
    public checkEmail(email: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        this.rememberEmail(email)
        return post(
            api,
            'users/check_email/',
            {
                android_device_id: session.uuids.androidDeviceId,
                login_nonce_map: '{}',
                login_nonces: '[]',
                email,
                qe_id: generateUuid(),
                waterfall_id: this.waterfallId()
            },
            { login: true }
        )
    }

    /** Check whether a phone number can be used for signup. */
    public checkPhoneNumber(phone: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        return post(
            api,
            'accounts/check_phone_number/',
            {
                phone_id: session.uuids.phoneId,
                login_nonce_map: '{}',
                phone_number: phone.replace(' ', '+'),
                guid: session.uuids.uuid,
                device_id: session.uuids.androidDeviceId,
                prefill_shown: 'False'
            },
            { login: true }
        )
    }

    /**
     * Ask Instagram whether the given date of birth is eligible to register.
     *
     * The date is validated locally first (integers forming a real calendar
     * date, not in the future); invalid input throws `TypeError` before any
     * network call.
     *
     * @returns The already-decoded JSON body (a plain object, not a string
     * or `Response`). Read eligibility from its fields directly, for example
     * `eligible`/`eligible_to_register` when present, plus `status`. An
     * HTTP/`status: fail` error still throws the mapped Instagram error.
     */
    public checkAgeEligibility(day: number, month: number, year: number): Promise<JsonRecord> {
        assertValidBirthDate(day, month, year)
        const { api } = this.deps
        return post(
            api,
            'consent/check_age_eligibility/',
            { _csrftoken: this.csrfToken(), day, year, month },
            { login: true, signed: false }
        )
    }

    /** Request the signup verification email for a contact point. */
    public sendVerifyEmail(email: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        this.rememberEmail(email)
        return post(
            api,
            'accounts/send_verify_email/',
            {
                phone_id: session.uuids.phoneId,
                device_id: session.uuids.androidDeviceId,
                email,
                waterfall_id: this.waterfallId(),
                auto_confirm_only: 'false'
            },
            { login: true }
        )
    }

    /** Submit the confirmation code received by email. */
    public checkConfirmationCode(code: string, email?: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        return post(
            api,
            'accounts/check_confirmation_code/',
            {
                code,
                device_id: session.uuids.androidDeviceId,
                email: email ?? this.rememberedEmail(),
                waterfall_id: this.waterfallId()
            },
            { login: true }
        )
    }

    /**
     * Run a CAA registration app through the mobile graphql_www surface.
     * Accepts either an app name plus overrides or one options object.
     */
    public caaRegGraphql(
        params: CaaRegGraphqlInput | string,
        overrides: CaaRegOptions = {}
    ): Promise<JsonRecord> {
        const input = typeof params === 'string' ? { ...overrides, app: params } : params
        const state = this.caaState(input.state)
        const payload = this.caaParams(
            state,
            input.currentStep ?? 0,
            asRecord(input.clientInputParams),
            asRecord(input.serverParams)
        )
        const docId =
            input.clientDocId ||
            (CONTACT_POINT_APPS.has(input.app) ? CAA_CONTACTPOINT_DOC_ID : CAA_GRAPHQL_DOC_ID)
        return this.graphqlApp(input.app, payload, docId, state, input.domain).then((response) => {
            this.updateCaaState(state, response)
            return response
        })
    }

    /** Run a raw Bloks async action, or build CAA params from camelCase options. */
    public async caaRegAsyncAction(
        action: string,
        params: JsonRecord,
        options: CaaRegOptions = {}
    ): Promise<JsonRecord> {
        const candidate = asRecord(params)
        const hasCaaShape = ['state', 'currentStep', 'clientInputParams', 'serverParams'].some(
            (key) => key in candidate
        )
        if (!hasCaaShape) {
            return this.bloksAction(action, params, options)
        }
        const state = this.caaState(asRecord(candidate.state))
        const payload = this.caaParams(
            state,
            finiteNumber(candidate.currentStep, 0),
            asRecord(candidate.clientInputParams),
            asRecord(candidate.serverParams)
        )
        const response = await this.bloksAction(action, payload, options)
        this.updateCaaState(state, response)
        return response
    }

    /** Return a supplied or previously captured challenge code, or fail clearly. */
    public async challengeCodeOrRaised(codeOrChoice?: string): Promise<string> {
        const choice = codeOrChoice === 'sms' || codeOrChoice === 'email' ? codeOrChoice : ''
        const supplied = choice ? '' : (codeOrChoice ?? '')
        const code = supplied || this.readChallengeCode()
        if (!code) {
            const error = new Error(
                'Challenge code required. Provide it in `context.lastJson`, the session, or directly.'
            )
            this.deps.logger?.warn('challenge code unavailable', { choice })
            throw error
        }
        return code
    }

    /** Acknowledge a pending Bloks redirect checkpoint after manual approval. */
    public async challengeBloksRedirectDismiss(): Promise<boolean> {
        const { context, session } = this.deps
        const last = asJsonRecord(context.lastJson)
        if (
            last.bloks_action !== BLOKS_REDIRECT_ACTION ||
            typeof last.challenge_context !== 'string' ||
            !last.challenge_context
        ) {
            throw new Error('No pending Bloks redirect challenge context found')
        }
        const version = this.bloksVersion()
        const response = await post(
            this.deps.api,
            TAKE_CHALLENGE_ENDPOINT,
            {
                _uuid: session.uuids.uuid,
                has_follow_up_screens: '0',
                bk_client_context: compactJson({ bloks_version: version, styles_id: 'instagram' }),
                bloks_versioning_id: version,
                challenge_context: last.challenge_context
            },
            { signed: false, login: true }
        )
        context.lastJson = response
        if (!ok(response)) throw new Error('Bloks redirect checkpoint was not accepted')
        if (response.action === 'close' || response.type === 'CHALLENGE_REDIRECTION') return true
        if (response.bloks_action === BLOKS_REDIRECT_ACTION) {
            throw new Error('Bloks redirect checkpoint is still pending')
        }
        return true
    }

    /** Return the cached fb_dtsg token, fetching the homepage when necessary. */
    public async fbDtsg(): Promise<string> {
        if (this.cachedFbDtsg) return this.cachedFbDtsg
        const existing =
            this.deps.context.cookies.fb_dtsg ??
            asRecord(asJsonRecord(this.deps.session).cookies).fb_dtsg
        if (typeof existing === 'string' && existing) {
            this.cachedFbDtsg = existing
            return existing
        }
        return this.fetchFbDtsg()
    }

    /** Scrape the fb_dtsg token from the Instagram homepage's __eqmc payload. */
    public async fetchFbDtsg(): Promise<string> {
        const fetchImpl = this.deps.context.fetchImpl
        let html: string
        if (typeof fetchImpl === 'function') {
            const response = await fetchImpl(WWW_HOME_URL, {
                method: 'GET',
                credentials: 'include',
                headers: {
                    'User-Agent': this.deps.context.userAgent,
                    Cookie: this.cookieHeader()
                }
            })
            html = await response.text()
        } else {
            const response = await this.deps.api.request(WWW_HOME_URL, {
                method: 'GET',
                url: WWW_HOME_URL,
                signed: false,
                login: true
            })
            const record = asRecord(response)
            const direct = record.f ?? record.fb_dtsg ?? record.fbDtsg
            if (typeof direct === 'string' && direct) {
                this.cachedFbDtsg = direct
                return direct
            }
            html = typeof record.html === 'string' ? record.html : ''
        }

        const token = extractFbDtsg(html)
        if (token) this.cachedFbDtsg = token
        else this.deps.logger?.warn('fb_dtsg token not found on the Instagram homepage')
        return token
    }

    /** Run the ordered CAA email registration screens and return the raw response. */
    public async signupCaaEmail(
        username: string,
        password: string,
        email: string,
        extra: SignupCaaEmailExtra = {}
    ): Promise<JsonRecord> {
        if (!email) throw new Error('email is required for CAA signup')
        this.rememberEmail(email)
        const state = this.caaState(asRecord(extra.state))
        const graphql = (
            app: string,
            currentStep: number,
            clientInputParams: JsonRecord = {},
            serverParams: JsonRecord = {}
        ): Promise<JsonRecord> => {
            const docId = CONTACT_POINT_APPS.has(app) ? CAA_CONTACTPOINT_DOC_ID : CAA_GRAPHQL_DOC_ID
            return this.graphqlApp(
                app,
                this.caaParams(state, currentStep, clientInputParams, serverParams),
                docId,
                state
            ).then((response) => {
                this.updateCaaState(state, response)
                return response
            })
        }
        const action = (
            name: string,
            currentStep: number,
            clientInputParams: JsonRecord = {},
            serverParams: JsonRecord = {}
        ): Promise<JsonRecord> =>
            this.bloksAction(
                name,
                this.caaParams(state, currentStep, clientInputParams, serverParams)
            ).then((response) => {
                this.updateCaaState(state, response)
                return response
            })

        await graphql(
            'com.bloks.www.bloks.caa.reg.aymh_create_account_button.async',
            0,
            { accounts_list: [], device_emails: [], device_phone_numbers: [] },
            { reg_flow_source: FLOW_SOURCE, entrypoint: 'login_home' }
        )
        await action('com.bloks.www.bloks.caa.reg.async.expose_ntm_experiment.async', 0, {
            si_device_param_network_info: ''
        })
        await graphql('com.bloks.www.bloks.caa.reg.async.contactpoint_prefill.async', 0, {
            accounts_list: [],
            si_device_param_network_info: ''
        })
        await graphql(
            'com.bloks.www.bloks.caa.reg.contactpoint_phone',
            0,
            {},
            {
                INTERNAL_INFRA_screen_id: generateUuid()
            }
        )
        await graphql(
            'com.bloks.www.bloks.caa.reg.contactpoint_email',
            0,
            {},
            {
                root_screen_id: 'CAA_REG_CONTACT_POINT_PHONE',
                INTERNAL_INFRA_screen_id: generateUuid(),
                reg_context: null
            }
        )
        await action(
            'com.bloks.www.bloks.caa.reg.async.contactpoint_email_new.async',
            0,
            {
                accounts_list: [],
                email,
                email_prefilled: 0,
                confirmed_cp_and_code: {},
                is_from_device_emails: 0,
                prefetch_version: 11,
                si_device_param_network_info: caaNetworkInfo(),
                block_store_machine_id: '',
                fb_ig_device_id: []
            },
            {
                cp_funnel: 0,
                cp_source: 0,
                prefetch_on_field: 1,
                text_input_id: largeInputId(),
                reg_context: null
            }
        )
        await action(
            'com.bloks.www.bloks.caa.reg.send_confirmation_email.async',
            0,
            { email_token: state.emailToken ?? '' },
            { is_from_unified_cp_screen: false, is_direct_from_conf: false, accounts_list: [] }
        )

        let code = extra.code
        if (code === undefined) {
            try {
                code = await this.challengeCodeOrRaised()
            } catch {
                code = ''
            }
        }
        await graphql(
            'com.bloks.www.bloks.caa.reg.confirmation.async',
            3,
            { code, confirmed_cp_and_code: { contactpoint: email, code } },
            { text_input_id: generateUuid(), wa_timer_id: generateUuid() }
        )
        await graphql(
            'com.bloks.www.bloks.caa.reg.password.async',
            4,
            {
                encrypted_password: `#PWD_INSTAGRAM:0:${Math.floor(Date.now() / 1000)}:${password}`,
                spi_action: 1,
                whatsapp_installed_on_client: false,
                safetynet_token: '',
                safetynet_response: 'GOOGLE_PLAY_UNAVAILABLE: SERVICE_INVALID',
                system_permissions_status: {
                    READ_CONTACTS: 'DENIED',
                    GET_ACCOUNTS: 'DENIED',
                    READ_PHONE_STATE: 'DENIED',
                    READ_PHONE_NUMBERS: 'DENIED'
                }
            },
            { flow_modifier: state.flowInfo, si_device_param_network_info: '' }
        )

        const year = extra.year ?? 1990
        const month = extra.month ?? 1
        const day = extra.day ?? 1
        const birthday = `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${String(
            year
        ).padStart(4, '0')}`
        await graphql(
            'com.bloks.www.bloks.caa.reg.birthday.async',
            6,
            {
                accounts_list: [],
                client_timezone: this.deps.context.timezoneOffset,
                birthday_or_current_date_string: birthday,
                birthday_timestamp: Math.floor(Date.now() / 1000),
                os_age_range: 'o18',
                should_skip_youth_tos: false,
                is_youth_regulation_flow_complete: false
            },
            { si_device_param_network_info: '' }
        )
        await action(
            'com.bloks.www.bloks.caa.reg.name_vtwo.async',
            7,
            { accounts_list: [], name: extra.fullName || username },
            { si_device_param_network_info: '' }
        )
        await graphql(
            'com.bloks.www.bloks.caa.reg.username.async',
            8,
            { validation_text: username },
            {
                action: 1,
                post_tos: 0,
                text_input_id: largeInputId(),
                suggestions_container_id: largeInputId(),
                screen_id: largeInputId(),
                input_id: largeInputId()
            }
        )
        return graphql(
            'com.bloks.www.bloks.caa.reg.create.account.async',
            9,
            {
                passkey_eligible_device: 0,
                ck_error: '',
                failed_birthday_year_count: '',
                headers_last_infra_flow_id: '',
                ig_partially_created_account_nonce_expiry: 0,
                should_ignore_existing_login: 0,
                reached_from_tos_screen: 1,
                ig_partially_created_account_nonce: '',
                has_dismissed_suma_pre_conf: 0,
                ck_nonce: '',
                force_sessionless_nux_experience: 0,
                ig_partially_created_account_user_id: 0,
                ck_id: '',
                no_contact_perm_email_oauth_token: '',
                encrypted_msisdn: '',
                ...asRecord(extra.clientInputParams)
            },
            {
                sa_prefetch_callback_id: '',
                should_ignore_suma_check: 0,
                bloks_controller_source: 'bk_caa_reg_tos_screen',
                app_id: 0,
                ...asRecord(extra.serverParams)
            }
        )
    }

    private csrfToken(): string {
        return this.deps.context.token || this.deps.session.token || ''
    }

    private bloksVersion(): string {
        return (
            this.deps.session.deviceSettings.bloksVersioningId ||
            this.deps.context.device.bloksVersioningId ||
            ''
        )
    }

    private waterfallId(): string {
        const session = asJsonRecord(this.deps.session)
        const current = session.waterfallId ?? session.waterfall_id
        if (typeof current === 'string' && current) return current
        const generated = randomUuid()
        session.waterfallId = generated
        return generated
    }

    private rememberEmail(email: string): void {
        if (email) asJsonRecord(this.deps.session).email = email
    }

    private rememberedEmail(): string {
        const session = asJsonRecord(this.deps.session)
        const stored = pickString(session, ['email', 'contactpoint', 'contactPoint'])
        if (stored) return stored
        const username = this.deps.session.username ?? ''
        return username.includes('@') ? username : ''
    }

    private readChallengeCode(): string {
        const last = asJsonRecord(this.deps.context.lastJson)
        const session = asJsonRecord(this.deps.session)
        const candidates = [
            last.code,
            last.security_code,
            last.challenge_code,
            last.signup_code,
            session.challengeCode,
            session.emailCode,
            session.confirmationCode,
            this.deps.context.cookies.challenge_code,
            this.deps.session.cookies.challenge_code
        ]
        for (const value of candidates) {
            if (typeof value === 'string' && value) return value
        }
        return ''
    }

    private cookieHeader(): string {
        return Object.entries(this.deps.context.cookies)
            .filter(([, value]) => Boolean(value))
            .map(([name, value]) => `${name}=${value}`)
            .join('; ')
    }

    private caaState(state?: JsonRecord): MutableCaaState {
        const input = asRecord(state)
        const { session, context } = this.deps
        const result: MutableCaaState = {
            deviceId: pickString(input, ['deviceId', 'device_id']) || session.uuids.androidDeviceId,
            familyDeviceId:
                pickString(input, ['familyDeviceId', 'family_device_id']) || session.uuids.phoneId,
            qeDeviceId: pickString(input, ['qeDeviceId', 'qe_device_id']) || session.uuids.uuid,
            waterfallId: pickString(input, ['waterfallId', 'waterfall_id']) || this.waterfallId(),
            machineId:
                pickString(input, ['machineId', 'machine_id']) || session.mid || context.mid || '',
            flowInfo: pickString(input, ['flowInfo', 'flow_info']) || FLOW_INFO,
            regInfo: '',
            regContext: pickString(input, ['regContext', 'reg_context']) || undefined,
            emailToken: pickString(input, ['emailToken', 'email_token']) || undefined
        }
        result.regInfo =
            pickString(input, ['regInfo', 'reg_info']) ||
            compactJson({
                first_name: null,
                last_name: null,
                full_name: null,
                contactpoint: this.rememberedEmail() || null,
                ar_contactpoint: null,
                contactpoint_type: this.rememberedEmail() ? 'email' : null,
                confirmation_code: null,
                birthday: null,
                encrypted_password: null,
                username: null,
                username_prefill: null,
                device_id: result.deviceId,
                ig4a_qe_device_id: result.qeDeviceId,
                family_device_id: result.familyDeviceId,
                machine_id: result.machineId || null,
                registration_flow_id: generateUuid(),
                caa_reg_flow_source: FLOW_SOURCE,
                is_caa_perf_enabled: true,
                is_preform: true,
                screen_visited: []
            })
        return result
    }

    /** Build the client_input_params/server_params envelope expected by Bloks. */
    private caaParams(
        state: MutableCaaState,
        currentStep: number,
        client: JsonRecord = {},
        server: JsonRecord = {}
    ): JsonRecord {
        const clientInputParams: JsonRecord = {
            aac: compactJson({
                aac_init_timestamp: Math.floor(Date.now() / 1000),
                aacjid: generateUuid(),
                aaccs: ''
            }),
            device_id: state.deviceId,
            family_device_id: state.familyDeviceId,
            machine_id: state.machineId,
            lois_settings: { lois_token: '' },
            cloud_trust_token: null,
            zero_balance_state: '',
            network_bssid: null,
            qe_device_id: state.qeDeviceId,
            ...client
        }
        const merged: JsonRecord = {
            event_request_id: generateUuid(),
            is_from_logged_out: 0,
            layered_homepage_experiment_group: LAYERED_EXPERIMENT_GROUP,
            device_id: state.deviceId,
            login_surface: 'login_home',
            waterfall_id: state.waterfallId,
            INTERNAL__latency_qpl_instance_id: largeInputId(),
            flow_info: state.flowInfo,
            is_platform_login: 0,
            login_entry_point: 'logged_out',
            INTERNAL__latency_qpl_marker_id: 36707139,
            reg_info: state.regInfo,
            family_device_id: state.familyDeviceId,
            offline_experiment_group: OFFLINE_EXPERIMENT_GROUP,
            access_flow_version: 'pre_mt_behavior',
            is_from_logged_in_switcher: 0,
            current_step: currentStep,
            qe_device_id: state.qeDeviceId,
            ...(state.regContext ? { reg_context: state.regContext } : {}),
            ...server
        }
        const serverParams: JsonRecord = {}
        for (const [key, value] of Object.entries(merged)) {
            if (value !== null && value !== undefined) serverParams[key] = value
        }
        return { client_input_params: clientInputParams, server_params: serverParams }
    }

    /** Retain opaque CAA contexts issued by intermediate screens. */
    private updateCaaState(state: MutableCaaState, response: JsonRecord): void {
        const text = compactJson(response)
        const fields: ReadonlyArray<readonly [string, 'emailToken' | 'regContext']> = [
            ['email_token', 'emailToken'],
            ['reg_context', 'regContext']
        ]
        for (const [key, target] of fields) {
            const direct = response[key]
            if (typeof direct === 'string' && direct) {
                state[target] = direct
                continue
            }
            const match = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`).exec(text)
            if (match?.[1]) state[target] = match[1]
        }
    }

    private graphqlApp(
        app: string,
        params: JsonRecord,
        docId: string,
        state: MutableCaaState,
        domain: string = CAA_DOMAIN
    ): Promise<JsonRecord> {
        const friendlyName = `IGBloksAppRootQuery-${app}`
        const variables: JsonRecord = {
            params: {
                params: compactJson({ params: compactJson(params) }),
                bloks_versioning_id: this.bloksVersion(),
                infra_params: { device_id: state.qeDeviceId },
                app_id: app
            },
            bk_context: {
                is_flipper_enabled: false,
                theme_params: [],
                debug_tooling_metadata_token: null
            }
        }
        return post(
            this.deps.api,
            GRAPHQL_WWW_ENDPOINT,
            {
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: friendlyName,
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                variables: compactJson(variables),
                purpose: 'fetch',
                client_doc_id: docId
            },
            {
                url: instagramWebGraphqlUrl(domain),
                signed: false,
                login: true,
                headers: {
                    'X-FB-Friendly-Name': friendlyName,
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    Host: domain,
                    'X-Client-Doc-Id': docId,
                    ...(this.deps.session.authorization
                        ? { Authorization: this.deps.session.authorization }
                        : {})
                }
            }
        )
    }

    private bloksAction(
        action: string,
        params: JsonRecord,
        options: CaaRegOptions = {}
    ): Promise<JsonRecord> {
        const version = options.bloksVersioningId || this.bloksVersion()
        const endpoint = `bloks/async_action/${action}/`
        return post(
            this.deps.api,
            endpoint,
            {
                params: compactJson(params),
                _uuid: this.deps.session.uuids.uuid,
                bk_client_context: compactJson({ bloks_version: version, styles_id: 'instagram' }),
                bloks_versioning_id: version
            },
            {
                signed: false,
                login: true,
                domain: options.domain ?? CAA_DOMAIN,
                headers: { 'X-FB-Friendly-Name': `IgApi: ${endpoint}` }
            }
        )
    }
}

/** Pull the fb_dtsg token out of the homepage's __eqmc JSON fragment. */
const extractFbDtsg = (html: string): string => {
    const start = html.indexOf('__eqmc')
    if (start >= 0) {
        const window = html.slice(start, start + 1000)
        const open = window.indexOf('{')
        if (open >= 0) {
            const close = window.indexOf('</script>', open)
            const raw = close >= 0 ? window.slice(open, close) : window.slice(open)
            const end = raw.lastIndexOf('}')
            const json = end >= 0 ? raw.slice(0, end + 1) : raw
            try {
                const token = asRecord(JSON.parse(json) as unknown).f
                if (typeof token === 'string' && token) return token
            } catch {
                // Fall through to the direct token patterns below.
            }
        }
    }
    const patterns = [
        /"fb_dtsg"\s*:\s*"([^"]+)"/,
        /"DTSGInitialData"[\s\S]{0,400}?"token"\s*:\s*"([^"]+)"/
    ]
    for (const pattern of patterns) {
        const match = pattern.exec(html)
        if (match?.[1]) return match[1]
    }
    return ''
}
