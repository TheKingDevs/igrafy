import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort, PrivateRequestOptions } from '@application/ports/private-api.js'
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
