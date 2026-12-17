import { randomBytes } from 'node:crypto'
import type { SessionData } from '@domain/types/session.js'
import type { IGCaptchaHandler } from '@domain/types/auth.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort, PrivateRequestOptions } from '@application/ports/private-api.js'
import {
    CaptchaChallengeRequired,
    ChallengeError,
    ChallengeRedirection,
    ChallengeRequired,
    ChallengeSelfieCaptcha,
    ChallengeUnknownStep,
    FeedbackRequired,
    InstagramError,
    LegacyForceSetNewPasswordForm,
    RecaptchaChallengeForm,
    SelectContactPointRecoveryForm,
    SignupSpamError,
    SubmitPhoneNumberForm
} from '@domain/errors.js'
import { safeMerge } from '@shared/url-guard.js'
import { isRecord, type JsonRecord } from '@utils/record.js'
import { withSessionDefaults } from './content-shared.js'

/** Dependencies for the signup, checkpoint and account-recovery helpers. */
export interface SignupCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger?: Logger
}

const PWD_PREFIX = '#PWD_INSTAGRAM'

/** Normalize a checkpoint URL to the `/v1/challenge/...` route prefix. */
const challengePath = (challengeUrl: string): string => {
    const trimmed = challengeUrl.trim()
    let path = trimmed
    if (/^https?:\/\//i.test(trimmed)) {
        try {
            path = new URL(trimmed).pathname
        } catch {
            path = trimmed
        }
    }
    path = path
        .replace(/^\/+/, '')
        .replace(/^api\//, '')
        .replace(/^v1\//, '')
    if (!path.startsWith('challenge/')) path = `challenge/${path}`
    return `/v1/${path.endsWith('/') ? path : `${path}/`}`
}

/** Keep an encrypted password as-is and wrap a plain value in the v4 envelope. */
const envelopePassword = (value: string): string => {
    if (value.startsWith(PWD_PREFIX)) return value
    const timestamp = Math.floor(Date.now() / 1000)
    return `${PWD_PREFIX}:4:${timestamp}:${Buffer.from(value, 'utf8').toString('base64')}`
}

/** Contact-point choice in checkpoint forms (`0` = SMS, `1` = email). */
export type ChallengeChoice = 'sms' | 'email'

const CHALLENGE_CHOICE_VALUE: Readonly<Record<ChallengeChoice, number>> = {
    sms: 0,
    email: 1
}

/** Options for the dedicated `accountsCreate` account-creation call. */
export interface AccountsCreateOptions {
    readonly username: string
    readonly password: string
    readonly email?: string
    readonly signupCode?: string
    readonly phoneNumber?: string
    readonly phoneCode?: string
    readonly fullName?: string
    readonly year?: number
    readonly month?: number
    readonly day?: number
    /** Extra wire fields merged into the payload (caller-owned). */
    readonly extra?: JsonRecord
}

/** Handlers/inputs a signup or checkpoint challenge flow may need. */
export interface ChallengeFlowOptions {
    readonly phoneNumber?: string
    readonly username?: string
    /** Seconds to wait between code-handler attempts. Defaults to `0`. */
    readonly waitSeconds?: number
    /** Code-handler attempts before giving up. Defaults to `10`. */
    readonly attempts?: number
    /** Supplies an SMS/email security code; return empty to keep waiting. */
    readonly codeHandler?: (
        username: string,
        choice: ChallengeChoice
    ) => Promise<string | null | undefined> | string | null | undefined
    /** Supplies a captcha solution token for captcha challenge steps. */
    readonly captchaHandler?: IGCaptchaHandler
    /** Injectable delay, mainly for tests. */
    readonly sleep?: (ms: number) => Promise<void>
}

/** Options for `challengeResolveSimple`. */
export interface ChallengeResolveSimpleOptions extends ChallengeFlowOptions {
    /** Direct security code, when already known. */
    readonly code?: string
    /** Real date of birth for the `add_birthday` step; never fabricated. */
    readonly birthday?: { readonly year: number; readonly month: number; readonly day: number }
    /** New password for the `change_password` step. */
    readonly newPassword?: string
    /** Supplies a new password for the `change_password` step. */
    readonly changePasswordHandler?: (
        username: string
    ) => Promise<string | null | undefined> | string | null | undefined
}

/** Options for `challengeResolveContactForm`. */
export interface ChallengeContactFormOptions extends ChallengeFlowOptions {
    readonly choice?: ChallengeChoice
    readonly email?: string
}

const sleepMs = (ms: number): Promise<void> =>
    ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()

/** Human-readable messages embedded in a challenge `extraData` payload. */
const extractChallengeMessages = (challenge: JsonRecord): string[] => {
    const extra = isRecord(challenge.extraData) ? challenge.extraData : {}
    const content = Array.isArray(extra.content) ? extra.content : []
    const messages: string[] = []
    for (const item of content) {
        if (!isRecord(item)) continue
        const value = item.title ?? item.text
        if (typeof value === 'string' && value) {
            messages.push(value.endsWith('.') ? value : `${value}.`)
        }
    }
    return messages
}

/** Normalize a server-supplied challenge api path to a `/v1/...` route. */
const challengeApiPath = (apiPath: unknown, fieldName = 'api_path'): string => {
    if (typeof apiPath !== 'string' || !apiPath.trim()) {
        throw new InstagramError(`Malformed challenge data: missing ${fieldName}`)
    }
    let path = apiPath.trim()
    if (/^https?:\/\//i.test(path)) {
        try {
            path = new URL(path).pathname
        } catch {
            throw new InstagramError(`Malformed challenge data: invalid ${fieldName}`)
        }
    }
    path = path
        .replace(/^\/+/, '')
        .replace(/^api\//, '')
        .replace(/^v1\//, '')
    if (path.includes('..')) {
        throw new InstagramError(`Malformed challenge data: invalid ${fieldName}`)
    }
    return `/v1/${path.endsWith('/') ? path : `${path}/`}`
}

/**
 * Account creation, checkpoint resolution and password recovery.
 * Extracted from `AuthExtraCoordinator` (kept as a deprecated facade).
 * The interactive multi-step signup flow lives in `SignupFlowCoordinator`;
 * this coordinator owns the raw account-create/recovery endpoints.
 */
export class SignupCoordinator {
    public constructor(private readonly deps: SignupCoordinatorDependencies) {}

    /**
     * Emulate the requests an Android client sends before authentication.
     * Each step is best effort; the raw JSON bodies are merged in call order.
     */
    public async preLoginFlow(): Promise<JsonRecord> {
        const { api, session, logger } = this.deps
        const uuid = session.uuids.uuid
        const steps: ReadonlyArray<{
            readonly endpoint: string
            readonly data: JsonRecord
            readonly options: PrivateRequestOptions
        }> = [
            {
                endpoint: 'accounts/read_msisdn_header/',
                data: {
                    device_id: uuid,
                    mobile_subno_usage: 'default',
                    phone_id: session.uuids.phoneId
                },
                options: { login: true, headers: { 'X-DEVICE-ID': uuid } }
            },
            {
                endpoint: 'accounts/mobile_login_set/',
                data: {
                    phone_id: session.uuids.phoneId,
                    guid: uuid,
                    login_attempt_count: '0'
                },
                options: { login: true }
            },
            {
                endpoint: 'accounts/contact_point_prefill/',
                data: { phone_id: session.uuids.phoneId, usage: 'prefill' },
                options: { login: true }
            },
            {
                endpoint: 'launcher/sync/',
                data: { id: uuid, server_config_retrieval: '1' },
                options: { login: true }
            },
            {
                endpoint: 'qe/sync/',
                data: { id: uuid, server_config_retrieval: '1' },
                options: { login: true }
            }
        ]

        const result: JsonRecord = {}
        for (const step of steps) {
            try {
                const response = await api.request(
                    step.endpoint,
                    withSessionDefaults(session, step.data),
                    step.options
                )
                safeMerge(result, isRecord(response) ? response : {})
            } catch (error) {
                logger?.warn('pre-login step failed', {
                    endpoint: step.endpoint,
                    error: (error as Error).message
                })
            }
        }
        return result
    }

    /** Ask Instagram to send the signup verification code for a phone number. */
    public sendSignupCode(phoneNumber: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        return api.request(
            'accounts/send_signup_sms_code/',
            withSessionDefaults(session, {
                phone_id: session.uuids.phoneId,
                phone_number: phoneNumber.replace(/ /g, '+'),
                guid: session.uuids.uuid,
                android_build_type: 'release',
                waterfall_id: session.uuids.requestId || session.uuids.uuid
            }),
            { login: true }
        )
    }

    /** Submit a phone (or email) signup using the account-create endpoints. */
    public signup(
        phoneNumber: string,
        code: string,
        username: string,
        password: string,
        email?: string
    ): Promise<JsonRecord> {
        const { api, session } = this.deps
        const data: JsonRecord = withSessionDefaults(session, {
            tos_version: 'row',
            suggestedUsername: '',
            sn_result: '',
            do_not_auto_login_if_credentials_match: 'false',
            phone_id: session.uuids.phoneId,
            enc_password: envelopePassword(password),
            username,
            first_name: username,
            adid: session.uuids.advertisingId,
            guid: session.uuids.uuid,
            waterfall_id: session.uuids.requestId || session.uuids.uuid,
            one_tap_opt_in: 'true',
            phone_number: phoneNumber.replace(/ /g, '+'),
            verification_code: code,
            force_sign_up_code: '',
            has_sms_consent: 'true'
        })

        if (email) {
            safeMerge(data, {
                email,
                force_sign_up_code: code,
                sn_nonce: '',
                qs_stamp: ''
            })
            return api.request('accounts/create/', data, { login: true })
        }
        return api.request('accounts/create_validated/', data, { login: true })
    }

    /** Submit fields to a checkpoint route supplied by Instagram. */
    public challengeResolve(challengeUrl: string, fields: JsonRecord = {}): Promise<JsonRecord> {
        const { api, session } = this.deps
        const hasFields = Object.keys(fields).length > 0
        return api.request(challengePath(challengeUrl), withSessionDefaults(session, fields), {
            login: true,
            method: hasFields ? 'POST' : 'GET'
        })
    }

    /** Restart a checkpoint at its reset route. */
    public challengeReset(challengeUrl: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        const path = challengePath(challengeUrl)
        const resetPath = path.includes('/challenge/reset/')
            ? path
            : path.replace('/challenge/', '/challenge/reset/')
        return api.request(resetPath, withSessionDefaults(session), { login: true, method: 'POST' })
    }

    /**
     * Dedicated account creation (`accounts/create/` for email,
     * `accounts/create_validated/` for phone), with the full legacy payload.
     * A spam-feedback rejection is rethrown as `SignupSpamError`.
     */
    public async accountsCreate(options: AccountsCreateOptions): Promise<JsonRecord> {
        const { api, session } = this.deps
        const email = options.email ?? ''
        const phoneNumber = options.phoneNumber ?? ''
        if (!email && !phoneNumber) {
            throw new InstagramError('Use email or phoneNumber for signup')
        }
        const data: JsonRecord = {
            jazoest: String(22300 + Math.floor(Math.random() * 100)),
            tos_version: 'row',
            suggestedUsername: '',
            sn_result: '',
            do_not_auto_login_if_credentials_match: 'false',
            phone_id: session.uuids.phoneId,
            enc_password: envelopePassword(options.password),
            username: options.username,
            first_name: options.fullName ?? '',
            adid: session.uuids.advertisingId,
            guid: session.uuids.uuid,
            ...(options.day !== undefined ? { day: options.day } : {}),
            ...(options.month !== undefined ? { month: options.month } : {}),
            ...(options.year !== undefined ? { year: options.year } : {}),
            device_id: session.uuids.androidDeviceId,
            _uuid: session.uuids.uuid,
            waterfall_id: session.uuids.requestId || session.uuids.uuid,
            one_tap_opt_in: 'true',
            ...(options.extra ?? {})
        }
        let endpoint: string
        let domain: string | undefined
        if (email && !phoneNumber) {
            endpoint = 'accounts/create/'
            domain = 'www.instagram.com'
            safeMerge(data, {
                email,
                force_sign_up_code: options.signupCode ?? '',
                qs_stamp: '',
                sn_nonce: `${email}|${Math.floor(Date.now() / 1000)}|${randomBytes(24).toString('base64')}`
            })
        } else {
            endpoint = 'accounts/create_validated/'
            safeMerge(data, {
                phone_number: phoneNumber,
                verification_code: options.phoneCode ?? '',
                force_sign_up_code: '',
                has_sms_consent: 'true'
            })
            if (data.logged_in_user_id) data.is_secondary_account_creation = 'true'
        }
        try {
            return await api.request(endpoint, data, {
                login: true,
                ...(domain ? { domain } : {})
            })
        } catch (error) {
            if (error instanceof FeedbackRequired && error.data.spam) {
                throw new SignupSpamError(
                    'Instagram rejected the legacy signup flow as spam. Modern app signup uses additional device trust checks that this client does not currently generate.',
                    error.data,
                    error.status,
                    error.response
                )
            }
            throw error
        }
    }

    /** Fetch the current signup-challenge state (`api_path` + context). */
    public challengeApi(data: JsonRecord): Promise<JsonRecord> {
        const { api, session } = this.deps
        return api.request(challengeApiPath(data.api_path), {
            method: 'GET',
            login: true,
            params: {
                guid: session.uuids.uuid,
                device_id: session.uuids.androidDeviceId,
                challenge_context:
                    typeof data.challenge_context === 'string' ? data.challenge_context : ''
            }
        })
    }

    /**
     * Resolve a signup captcha step: ask the captcha handler for a token and
     * submit it as `g-recaptcha-response` to the challenge route.
     */
    public async challengeCaptcha(
        challengeData: JsonRecord,
        captchaHandler?: IGCaptchaHandler
    ): Promise<JsonRecord> {
        const fields = isRecord(challengeData.fields) ? challengeData.fields : {}
        const siteKey = typeof fields.sitekey === 'string' ? fields.sitekey : ''
        const apiPath = challengeData.api_path
        if (!siteKey || typeof apiPath !== 'string' || !apiPath) {
            throw new InstagramError(
                'Malformed captcha challenge data (missing sitekey or api_path).'
            )
        }
        if (!captchaHandler) {
            throw new CaptchaChallengeRequired(
                'Captcha solution was required but no captcha handler is configured.',
                { challenge: challengeData }
            )
        }
        let token: string | null | undefined
        try {
            token = await captchaHandler({
                type:
                    typeof challengeData.challengeType === 'string'
                        ? challengeData.challengeType
                        : 'recaptcha',
                challenge: {
                    ...challengeData,
                    sitekey: siteKey,
                    page_url: 'https://www.instagram.com/accounts/emailsignup/'
                }
            })
        } catch (error) {
            if (error instanceof CaptchaChallengeRequired) throw error
            throw new InstagramError(
                `Captcha resolution process failed: ${(error as Error).message}`
            )
        }
        if (!token) {
            throw new CaptchaChallengeRequired(
                'Captcha handler ran but did not return a valid token string.',
                { challenge: challengeData }
            )
        }
        return this.deps.api.request(
            challengeApiPath(apiPath),
            { 'g-recaptcha-response': token },
            { login: true, signed: false }
        )
    }

    /** Submit a phone number to a signup SMS-captcha challenge step. */
    public challengeSubmitPhoneNumber(data: JsonRecord, phoneNumber: string): Promise<JsonRecord> {
        const navigation = isRecord(data.navigation) ? data.navigation : {}
        return this.deps.api.request(
            challengeApiPath(navigation.forward, 'navigation.forward'),
            {
                phone_number: phoneNumber,
                challenge_context:
                    typeof data.challenge_context === 'string' ? data.challenge_context : ''
            },
            { login: true, signed: false }
        )
    }

    /** Submit the SMS security code to a signup SMS-captcha challenge step. */
    public challengeVerifySmsCaptcha(data: JsonRecord, securityCode: string): Promise<JsonRecord> {
        const navigation = isRecord(data.navigation) ? data.navigation : {}
        return this.deps.api.request(
            challengeApiPath(navigation.forward, 'navigation.forward'),
            {
                security_code: securityCode,
                challenge_context:
                    typeof data.challenge_context === 'string' ? data.challenge_context : ''
            },
            { login: true, signed: false }
        )
    }

    /**
     * Drive a signup challenge to completion: captcha, phone submission and
     * SMS-code steps are handled in a bounded loop (10 steps). Codes and
     * captcha tokens come from the supplied handlers; pacing between code
     * attempts is caller-controlled (`waitSeconds`, default `0`).
     */
    public async challengeFlow(
        initialData: JsonRecord,
        options: ChallengeFlowOptions = {}
    ): Promise<boolean> {
        let data = await this.challengeApi(initialData)
        const waitSeconds = options.waitSeconds ?? 0
        const attempts = options.attempts ?? 10
        const sleep = options.sleep ?? sleepMs
        const username = options.username ?? this.deps.session.username ?? ''
        for (let step = 0; step < 10; step += 1) {
            if (data.status === 'ok') return true
            if (data.message === 'challenge_required' && isRecord(data.challenge)) {
                data = await this.challengeCaptcha(data.challenge, options.captchaHandler)
                continue
            }
            if (data.challengeType === 'SubmitPhoneNumberForm') {
                if (!options.phoneNumber) {
                    throw new InstagramError('phoneNumber is required for signup SMS challenge')
                }
                data = await this.challengeSubmitPhoneNumber(data, options.phoneNumber)
                continue
            }
            if (data.challengeType === 'VerifySMSCodeFormForSMSCaptcha') {
                let securityCode = ''
                for (let attempt = 0; attempt < attempts; attempt += 1) {
                    securityCode = (await options.codeHandler?.(username, 'sms')) || ''
                    if (securityCode) break
                    if (waitSeconds) await sleep(waitSeconds * (attempt + 1) * 1000)
                }
                if (!securityCode) {
                    throw new ChallengeRequired('SMS code required for signup challenge')
                }
                data = await this.challengeVerifySmsCaptcha(data, securityCode)
                continue
            }
            throw new InstagramError(
                `Unsupported signup challenge step: ${String(data.challengeType ?? data.message ?? 'unknown')}`
            )
        }
        throw new InstagramError('Signup challenge flow did not complete')
    }

    /**
     * Classify a checkpoint result: verify-code forms are returned for the
     * caller to continue; contact-point recovery, recaptcha, phone
     * submission and redirection raise their typed errors; anything else
     * with a `challengeType` raises `ChallengeError`.
     */
    public handleChallengeResult(challenge: JsonRecord): JsonRecord {
        let current = challenge
        if (isRecord(challenge.challenge)) {
            current = challenge.challenge
        } else if ('challenge' in challenge) {
            throw new ChallengeError('Malformed nested challenge payload received.')
        }
        const challengeType = typeof current.challengeType === 'string' ? current.challengeType : ''
        if (challengeType === 'SelectContactPointRecoveryForm') {
            const messages = extractChallengeMessages(current)
            if (Array.isArray(current.errors)) {
                for (const entry of current.errors) {
                    if (typeof entry === 'string') messages.push(entry)
                }
            }
            throw new SelectContactPointRecoveryForm(messages.join(' '), {
                challenge: current
            })
        }
        if (challengeType === 'RecaptchaChallengeForm') {
            const errors = Array.isArray(current.errors)
                ? current.errors.filter((entry): entry is string => typeof entry === 'string')
                : []
            throw new RecaptchaChallengeForm(errors.join('. '), { challenge: current })
        }
        if (
            challengeType === 'VerifyEmailCodeForm' ||
            challengeType === 'VerifySMSCodeForm' ||
            challengeType === 'VerifySMSCodeFormForSMSCaptcha'
        ) {
            return current
        }
        if (challengeType === 'SubmitPhoneNumberForm') {
            throw new SubmitPhoneNumberForm('Submit phone number', { challenge: current })
        }
        if (challengeType) {
            const messages = [
                `Unsupported challenge type: ${challengeType}.`,
                ...extractChallengeMessages(current)
            ]
            if (Array.isArray(current.errors)) {
                for (const entry of current.errors) {
                    if (typeof entry === 'string') messages.push(entry)
                }
            }
            messages.push('(Please manual login)')
            throw new ChallengeError(messages.join(' '), { challenge: current })
        }
        if (current.type === 'CHALLENGE_REDIRECTION') {
            throw new ChallengeRedirection('Challenge redirection', { challenge: current })
        }
        return current
    }

    /**
     * Legacy forced-new-password form: there is no safe automated path, so
     * this always raises `LegacyForceSetNewPasswordForm` with the server
     * messages, directing the user to change the password in the app.
     */
    public challengeResolveNewPasswordForm(result: JsonRecord): never {
        const messages = [
            'Log into your Instagram account from smartphone and change password!',
            ...extractChallengeMessages(result)
        ]
        throw new LegacyForceSetNewPasswordForm(messages.join(' '), { challenge: result })
    }

    /** Submit fields to a checkpoint route and retain the result as last JSON. */
    private async sendChallenge(challengeUrl: string, fields: JsonRecord): Promise<JsonRecord> {
        const response = await this.deps.api.request(challengePath(challengeUrl), {
            data: withSessionDefaults(this.deps.session, fields),
            login: true,
            method: 'POST'
        })
        this.deps.context.lastJson = response
        return response
    }

    /** Ask the code handler (bounded attempts) or fail with a clear error. */
    private async challengeCode(
        options: ChallengeFlowOptions,
        choice: ChallengeChoice
    ): Promise<string> {
        const attempts = options.attempts ?? 10
        const waitSeconds = options.waitSeconds ?? 0
        const sleep = options.sleep ?? sleepMs
        const username = options.username ?? this.deps.session.username ?? ''
        for (let attempt = 0; attempt < attempts; attempt += 1) {
            const code = (await options.codeHandler?.(username, choice)) || ''
            if (code) return code
            if (waitSeconds && attempt + 1 < attempts) await sleep(waitSeconds * 1000)
        }
        throw new ChallengeRequired(
            'Challenge code required. Provide it via codeHandler or retry after manual verification.'
        )
    }

    /** Take a Bloks redirect checkpoint through the take-challenge app. */
    private async takeBloksChallenge(
        challengeContext: string,
        choice?: number
    ): Promise<JsonRecord> {
        const { api, context, session } = this.deps
        const version =
            session.deviceSettings.bloksVersioningId || context.device.bloksVersioningId || ''
        const response = await api.request(
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/',
            {
                _uuid: session.uuids.uuid,
                has_follow_up_screens: '0',
                bk_client_context: JSON.stringify({
                    bloks_version: version,
                    styles_id: 'instagram'
                }),
                bloks_versioning_id: version,
                challenge_context: challengeContext,
                ...(choice !== undefined ? { choice: String(choice) } : {})
            },
            { login: true, signed: false }
        )
        context.lastJson = response
        return response
    }

    /**
     * Resolve the simple `step_name` checkpoint forms using the last JSON
     * payload retained on the request context. Codes, phone number, date of
     * birth and new password must be supplied through `options` — nothing
     * is fabricated. Unknown steps raise `ChallengeUnknownStep`.
     */
    public async challengeResolveSimple(
        challengeUrl: string,
        options: ChallengeResolveSimpleOptions = {},
        depth = 0
    ): Promise<boolean> {
        if (depth > 4) throw new ChallengeError('Challenge resolution did not advance')
        const last = this.deps.context.lastJson
        const stepName = typeof last.step_name === 'string' ? last.step_name : ''
        const username = options.username ?? this.deps.session.username ?? ''

        if (
            stepName === 'delta_login_review' ||
            stepName === 'delta_acknowledge_approved' ||
            stepName === 'scraping_warning'
        ) {
            await this.sendChallenge(challengeUrl, { choice: '0' })
            return true
        }
        if (stepName === 'add_birthday') {
            if (!options.birthday) {
                throw new ChallengeRequired(
                    'Date of birth required to continue add_birthday challenge. Provide options.birthday with the real date.'
                )
            }
            await this.sendChallenge(challengeUrl, {
                birthday_year: String(options.birthday.year),
                birthday_month: String(options.birthday.month),
                birthday_day: String(options.birthday.day)
            })
            return true
        }
        if (
            stepName === 'verify_email' ||
            stepName === 'verify_email_code' ||
            stepName === 'verify_phone' ||
            stepName === 'verify_phone_code' ||
            stepName === 'verify_sms' ||
            stepName === 'verify_sms_code' ||
            stepName === 'select_verify_method' ||
            stepName === 'select_contact_point_recovery'
        ) {
            let choice: ChallengeChoice =
                stepName.includes('phone') || stepName.includes('sms') ? 'sms' : 'email'
            if (
                stepName === 'select_verify_method' ||
                stepName === 'select_contact_point_recovery'
            ) {
                const stepData = isRecord(last.step_data) ? last.step_data : {}
                if ('email' in stepData) choice = 'email'
                else if ('phone_number' in stepData) choice = 'sms'
                else {
                    throw new ChallengeError(
                        'ChallengeResolve: choice "email" or "phone_number" (sms) not available to this account'
                    )
                }
                await this.sendChallenge(challengeUrl, {
                    choice: String(CHALLENGE_CHOICE_VALUE[choice])
                })
            }
            const code = options.code || (await this.challengeCode(options, choice))
            const response = await this.sendChallenge(challengeUrl, { security_code: code })
            if (response.action === 'close' && response.status === 'ok') return true
            if (stepName === 'select_contact_point_recovery') {
                if (response.step_name !== 'review_contact_point_change') {
                    throw new ChallengeError(
                        `Unexpected final challenge step after contact point recovery: ${String(response.step_name ?? 'unknown')}`
                    )
                }
                await this.sendChallenge(challengeUrl, { choice: 0 })
                return true
            }
            throw new ChallengeError(
                'Challenge code was not accepted (expected action=close, status=ok)'
            )
        }
        if (stepName === 'submit_phone') {
            if (!options.phoneNumber) {
                throw new ChallengeRequired(
                    'Phone number required to continue submit_phone challenge. Provide options.phoneNumber or complete the flow manually.'
                )
            }
            const response = await this.sendChallenge(challengeUrl, {
                phone_number: options.phoneNumber
            })
            if (response.step_name === stepName) {
                throw new ChallengeError('submit_phone challenge did not advance after submission')
            }
            return this.challengeResolveSimple(challengeUrl, options, depth + 1)
        }
        if (last.bloks_action === 'com.bloks.www.ig.challenge.redirect.async') {
            if (
                last.challenge_type_enum_str === 'PASSWORD_RESET' ||
                stepName === 'change_password'
            ) {
                return this.resolveChangePasswordStep(options, username)
            }
            const challengeContext =
                typeof last.challenge_context === 'string' ? last.challenge_context : ''
            if (!challengeContext) {
                throw new ChallengeRequired(
                    'Manual verification required via Bloks redirect checkpoint. Confirm in the official app or web flow, then retry.'
                )
            }
            const result = await this.takeBloksChallenge(challengeContext, 0)
            if (result.status !== 'ok') {
                throw new ChallengeRequired(
                    'Manual verification required via Bloks redirect checkpoint. Confirm in the official app or web flow, then retry.'
                )
            }
            if (result.action === 'close' || result.type === 'CHALLENGE_REDIRECTION') return true
            if (result.bloks_action === 'com.bloks.www.ig.challenge.redirect.async') {
                throw new ChallengeRequired(
                    'Manual verification required via Bloks redirect checkpoint. Confirm in the official app or web flow, then retry.'
                )
            }
            if (typeof result.step_name === 'string' && result.step_name) {
                return this.challengeResolveSimple(challengeUrl, options, depth + 1)
            }
            return true
        }
        if (stepName === 'change_password') {
            return this.resolveChangePasswordStep(options, username)
        }
        if (stepName === 'ufac_www_bloks') {
            throw new ChallengeRequired(
                'Manual verification required via UFAC web checkpoint. Resolve it in the official app or web flow and then retry.'
            )
        }
        if (stepName === 'selfie_captcha') {
            throw new ChallengeSelfieCaptcha('Selfie captcha required', { ...last })
        }
        if (stepName === '') {
            if (last.action === 'close' && last.status === 'ok') return true
            throw new ChallengeError('Challenge did not close (expected action=close, status=ok)')
        }
        throw new ChallengeUnknownStep(
            `ChallengeResolve: unknown step_name "${stepName}" in challenge resolver`
        )
    }

    /** Change-password checkpoint step via the take-challenge app. */
    private async resolveChangePasswordStep(
        options: ChallengeResolveSimpleOptions,
        username: string
    ): Promise<boolean> {
        const last = this.deps.context.lastJson
        const challengeContext =
            typeof last.challenge_context === 'string' ? last.challenge_context : ''
        if (!challengeContext) {
            throw new ChallengeRequired(
                'Password change required, but no challenge context was returned. Complete the flow manually.'
            )
        }
        const newPassword =
            options.newPassword || (await options.changePasswordHandler?.(username)) || ''
        if (!newPassword) {
            throw new ChallengeRequired(
                'Password change required. Provide options.newPassword or changePasswordHandler, or complete the flow manually.'
            )
        }
        const enc = envelopePassword(newPassword)
        const { api, context, session } = this.deps
        const version =
            session.deviceSettings.bloksVersioningId || context.device.bloksVersioningId || ''
        const response = await api.request(
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/',
            {
                _uuid: session.uuids.uuid,
                has_follow_up_screens: '0',
                bk_client_context: JSON.stringify({
                    bloks_version: version,
                    styles_id: 'instagram'
                }),
                bloks_versioning_id: version,
                challenge_context: challengeContext,
                enc_new_password1: enc,
                enc_new_password2: enc
            },
            { login: true, signed: false }
        )
        context.lastJson = response
        return response.status === 'ok'
    }

    /**
     * Resolve the web contact-point recovery form: pick email (falling back
     * to SMS when the server rejects the choice), submit the security code,
     * verify the account details the server presents, and approve.
     * Codes come from `options.codeHandler`; nothing is fabricated.
     */
    public async challengeResolveContactForm(
        challengeUrl: string,
        options: ChallengeContactFormOptions = {}
    ): Promise<boolean> {
        const { api, context, session } = this.deps
        const path = challengePath(challengeUrl)
        const headers = {
            'x-requested-with': 'XMLHttpRequest',
            'x-ig-www-claim': '0',
            ...(context.cookies.csrftoken ? { 'x-csrftoken': context.cookies.csrftoken } : {})
        }
        const postForm = async (target: string, fields: JsonRecord): Promise<JsonRecord> => {
            const response = await api.request(target, {
                data: fields,
                login: true,
                signed: false,
                method: 'POST',
                headers
            })
            context.lastJson = response
            return response
        }

        // Render the form first, like a browser navigation would.
        await api.request(path, { login: true, method: 'GET', signed: false, headers })

        let choice: ChallengeChoice = options.choice ?? 'email'
        let result = await postForm(path, { choice: CHALLENGE_CHOICE_VALUE[choice] })
        for (let retry = 0; retry < 8; retry += 1) {
            try {
                result = this.handleChallengeResult(result)
                break
            } catch (error) {
                if (error instanceof SelectContactPointRecoveryForm) {
                    if (choice === 'sms') throw error
                    choice = 'sms'
                    result = await postForm(path, { choice: CHALLENGE_CHOICE_VALUE[choice] })
                    continue
                }
                if (error instanceof SubmitPhoneNumberForm) {
                    const challenge = isRecord(error.data.challenge) ? error.data.challenge : {}
                    const fields = isRecord(challenge.fields) ? challenge.fields : {}
                    result = await postForm(path, {
                        phone_number:
                            options.phoneNumber ??
                            (typeof fields.phone_number === 'string' ? fields.phone_number : ''),
                        challenge_context:
                            typeof challenge.challenge_context === 'string'
                                ? challenge.challenge_context
                                : ''
                    })
                    result = isRecord(result.challenge) ? result.challenge : result
                    break
                }
                if (error instanceof ChallengeRedirection) return true
                throw error
            }
        }
        const verifyTypes = [
            'VerifyEmailCodeForm',
            'VerifySMSCodeForm',
            'VerifySMSCodeFormForSMSCaptcha'
        ]
        if (!verifyTypes.includes(String(result.challengeType ?? ''))) {
            throw new ChallengeError(
                `Unexpected contact-form challenge step after verification selection: ${String(result.challengeType ?? 'unknown')}`
            )
        }
        for (let retryCode = 0; retryCode < 5; retryCode += 1) {
            const code = await this.challengeCode(options, choice)
            result = await postForm(path, { security_code: code })
            result = isRecord(result.challenge) ? result.challenge : result
            const errors = Array.isArray(result.errors) ? result.errors : []
            const firstError = typeof errors[0] === 'string' ? errors[0] : ''
            if (!firstError.includes('Please check the code we sent you and try again')) break
            if (retryCode === 4) {
                throw new ChallengeError('Security code was rejected after repeated attempts')
            }
        }
        if (result.challengeType === 'LegacyForceSetNewPasswordForm') {
            this.challengeResolveNewPasswordForm(result)
        }
        if (result.challengeType !== 'ReviewContactPointChangeForm') {
            throw new ChallengeError(
                `Unexpected contact-form challenge step after security code submission: ${String(result.challengeType ?? 'unknown')}`
            )
        }
        const details: string[] = []
        const extraData = isRecord(result.extraData) ? result.extraData : {}
        const content = Array.isArray(extraData.content) ? extraData.content : []
        for (const item of content) {
            if (!isRecord(item)) continue
            const entries = Array.isArray(item.labeled_list_entries)
                ? item.labeled_list_entries
                : []
            for (const entry of entries) {
                if (!isRecord(entry)) continue
                const value = entry.list_item_text
                if (typeof value !== 'string' || !value) continue
                details.push(value.includes('@') ? value : value.replace(/[\s-]/g, ''))
            }
        }
        const known = [options.username ?? session.username, options.email, options.phoneNumber]
        for (const detail of known) {
            if (detail && details.length > 0 && !details.includes(detail)) {
                throw new ChallengeError(
                    'ChallengeResolve: account details presented by the server do not match the known identity'
                )
            }
        }
        const navigation = isRecord(result.navigation) ? result.navigation : {}
        const forward = typeof navigation.forward === 'string' ? navigation.forward : ''
        if (!forward) {
            throw new ChallengeError(
                'Contact-form challenge response did not provide a forward navigation target.'
            )
        }
        const ajaxSeed = `#PWD_INSTAGRAM_BROWSER:0:${Math.floor(Date.now() / 1000)}:`
        const final = await postForm(challengePath(forward), {
            choice: 0,
            enc_new_password1: ajaxSeed,
            new_password1: '',
            enc_new_password2: ajaxSeed,
            new_password2: ''
        })
        if (final.type !== 'CHALLENGE_REDIRECTION' || final.status !== 'ok') {
            throw new ChallengeError('Unexpected final response after contact-form approval')
        }
        return true
    }

    /** Request a password-recovery message for an email address or phone number. */
    public forgotPassword(emailOrPhone: string, recaptchaChallengeField = ''): Promise<JsonRecord> {
        const { api, session } = this.deps
        return api.request(
            'accounts/account_recovery_send_ajax/',
            withSessionDefaults(session, {
                email_or_username: emailOrPhone,
                recaptcha_challenge_field: recaptchaChallengeField
            }),
            { login: true, headers: { 'x-requested-with': 'XMLHttpRequest' } }
        )
    }

    /**
     * Alias for `forgotPassword()` using the password-reset naming.
     *
     * @param identifier - Email or phone number that receives the reset.
     * @param recaptchaChallengeField - Optional recaptcha challenge token.
     * @returns The private reset response.
     */
    public sendPasswordReset(
        identifier: string,
        recaptchaChallengeField = ''
    ): Promise<JsonRecord> {
        return this.forgotPassword(identifier, recaptchaChallengeField)
    }

    /**
     * Alias for `forgotPassword()` without a recaptcha challenge.
     *
     * @param username - Username that receives the reset.
     * @returns The private reset response.
     */
    public resetPasswordByUsername(username: string): Promise<JsonRecord> {
        return this.forgotPassword(username, '')
    }

    /** Change the password using the encrypted-value fields expected by the API. */
    public changePassword(oldPassword: string, newPassword: string): Promise<JsonRecord> {
        const { api, context, session } = this.deps
        const encrypted = envelopePassword(newPassword)
        return api.request(
            'accounts/change_password/',
            withSessionDefaults(session, {
                _uid: session.userId ?? context.userId ?? '0',
                _csrftoken: context.token,
                enc_old_password: envelopePassword(oldPassword),
                enc_new_password1: encrypted,
                enc_new_password2: encrypted
            }),
            { login: true }
        )
    }
}
