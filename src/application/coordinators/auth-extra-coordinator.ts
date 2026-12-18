import type { DeviceSettings } from '@domain/types/device.js'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { JsonRecord } from '@utils/record.js'
import { withSessionDefaults } from './content-shared.js'
import { TotpCoordinator } from './totp-coordinator.js'
import { SignupCoordinator } from './signup-coordinator.js'

export { base32Decode, generateTotp } from './totp-coordinator.js'

/** Trim leading/trailing slashes in linear time (no backtracking regex). */
const trimSlashes = (value: string): string => {
    let start = 0
    let end = value.length
    while (start < end && value[start] === '/') start += 1
    while (end > start && value[end - 1] === '/') end -= 1
    return value.slice(start, end)
}

/** Dependencies for the additional authentication and session helpers. */
export interface AuthExtraCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger?: Logger
}

/**
 * Lower-risk authentication and session helpers that do not own the login lifecycle.
 *
 * @deprecated Prefer the domain homes: `TotpCoordinator` (`client.totp`) for
 * TOTP and `SignupCoordinator` (`client.signup`) for signup, checkpoint and
 * password recovery. This class is kept as a facade so `client.authExtra.*`
 * keeps working; the generic session/device helpers (`bloksAction`,
 * `attestation`, `updateLocale`, `updateDevice`) still live here pending a
 * dedicated home.
 */
export class AuthExtraCoordinator {
    private readonly totp = new TotpCoordinator()
    private readonly signupCoordinator: SignupCoordinator

    public constructor(private readonly deps: AuthExtraCoordinatorDependencies) {
        this.signupCoordinator = new SignupCoordinator(deps)
    }

    /** Pure TOTP helper exposed on the coordinator for convenience. */
    public generateTotp(secret: string, timestampSeconds?: number): string {
        return this.totp.generateTotp(secret, timestampSeconds)
    }

    /**
     * Emulate the requests an Android client sends before authentication.
     * Each step is best effort; the raw JSON bodies are merged in call order.
     */
    public preLoginFlow(): Promise<JsonRecord> {
        return this.signupCoordinator.preLoginFlow()
    }

    /** Ask Instagram to send the signup verification code for a phone number. */
    public sendSignupCode(phoneNumber: string): Promise<JsonRecord> {
        return this.signupCoordinator.sendSignupCode(phoneNumber)
    }

    /** Submit a phone (or email) signup using the account-create endpoints. */
    public signup(
        phoneNumber: string,
        code: string,
        username: string,
        password: string,
        email?: string
    ): Promise<JsonRecord> {
        return this.signupCoordinator.signup(phoneNumber, code, username, password, email)
    }

    /** Submit fields to a checkpoint route supplied by Instagram. */
    public challengeResolve(challengeUrl: string, fields: JsonRecord = {}): Promise<JsonRecord> {
        return this.signupCoordinator.challengeResolve(challengeUrl, fields)
    }

    /** Restart a checkpoint at its reset route. */
    public challengeReset(challengeUrl: string): Promise<JsonRecord> {
        return this.signupCoordinator.challengeReset(challengeUrl)
    }

    /** Request a password-recovery message for an email address or phone number. */
    public forgotPassword(emailOrPhone: string, recaptchaChallengeField = ''): Promise<JsonRecord> {
        return this.signupCoordinator.forgotPassword(emailOrPhone, recaptchaChallengeField)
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
        return this.signupCoordinator.sendPasswordReset(identifier, recaptchaChallengeField)
    }

    /**
     * Alias for `forgotPassword()` without a recaptcha challenge.
     *
     * @param username - Username that receives the reset.
     * @returns The private reset response.
     */
    public resetPasswordByUsername(username: string): Promise<JsonRecord> {
        return this.signupCoordinator.resetPasswordByUsername(username)
    }

    /** Change the password using the encrypted-value fields expected by the API. */
    public changePassword(oldPassword: string, newPassword: string): Promise<JsonRecord> {
        return this.signupCoordinator.changePassword(oldPassword, newPassword)
    }

    /** Call a Bloks app action and return the unmodified JSON response. */
    public bloksAction(path: string, data: JsonRecord = {}): Promise<JsonRecord> {
        const { api, session } = this.deps
        const normalized = trimSlashes(path.trim())
        const endpoint = normalized.startsWith('bloks/')
            ? `${normalized}/`
            : `bloks/apps/${normalized}/`
        return api.request(endpoint, withSessionDefaults(session, data), { login: true })
    }

    /** Request the keystore attestation nonce for the supplied device token. */
    public attestation(deviceToken: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        return api.request(
            'attestation/create_android_keystore/',
            withSessionDefaults(session, {
                app_scoped_device_id: session.uuids.uuid,
                key_hash: deviceToken
            }),
            {
                login: true,
                signed: false,
                headers: { 'X-FB-Friendly-Name': 'IgApi: attestation/create_android_keystore/' }
            }
        )
    }

    /** Dedicated account creation; see `SignupCoordinator.accountsCreate`. */
    public accountsCreate(
        options: Parameters<SignupCoordinator['accountsCreate']>[0]
    ): Promise<JsonRecord> {
        return this.signupCoordinator.accountsCreate(options)
    }

    /** Dedicated signup-challenge state fetch. */
    public challengeApi(data: JsonRecord): Promise<JsonRecord> {
        return this.signupCoordinator.challengeApi(data)
    }

    /** Dedicated signup captcha step resolution. */
    public challengeCaptcha(
        data: JsonRecord,
        captchaHandler?: Parameters<SignupCoordinator['challengeCaptcha']>[1]
    ): Promise<JsonRecord> {
        return this.signupCoordinator.challengeCaptcha(data, captchaHandler)
    }

    /** Drive a signup challenge to completion. */
    public challengeFlow(
        data: JsonRecord,
        options?: Parameters<SignupCoordinator['challengeFlow']>[1]
    ): Promise<boolean> {
        return this.signupCoordinator.challengeFlow(data, options)
    }

    /** Submit a phone number to a signup SMS-captcha step. */
    public challengeSubmitPhoneNumber(data: JsonRecord, phoneNumber: string): Promise<JsonRecord> {
        return this.signupCoordinator.challengeSubmitPhoneNumber(data, phoneNumber)
    }

    /** Submit the SMS code to a signup SMS-captcha step. */
    public challengeVerifySmsCaptcha(data: JsonRecord, securityCode: string): Promise<JsonRecord> {
        return this.signupCoordinator.challengeVerifySmsCaptcha(data, securityCode)
    }

    /** Classify a checkpoint result; see `SignupCoordinator.handleChallengeResult`. */
    public handleChallengeResult(challenge: JsonRecord): JsonRecord {
        return this.signupCoordinator.handleChallengeResult(challenge)
    }

    /** Resolve the simple `step_name` checkpoint forms. */
    public challengeResolveSimple(
        challengeUrl: string,
        options?: Parameters<SignupCoordinator['challengeResolveSimple']>[1]
    ): Promise<boolean> {
        return this.signupCoordinator.challengeResolveSimple(challengeUrl, options)
    }

    /** Resolve the web contact-point recovery form. */
    public challengeResolveContactForm(
        challengeUrl: string,
        options?: Parameters<SignupCoordinator['challengeResolveContactForm']>[1]
    ): Promise<boolean> {
        return this.signupCoordinator.challengeResolveContactForm(challengeUrl, options)
    }

    /** Legacy forced-new-password form; always raises with server messages. */
    public challengeResolveNewPasswordForm(result: JsonRecord): never {
        return this.signupCoordinator.challengeResolveNewPasswordForm(result)
    }

    /** Bloks versioning id from session/context, or throw when unconfigured. */
    private bloksVersion(override?: string): string {
        const version =
            override ||
            this.deps.session.deviceSettings.bloksVersioningId ||
            this.deps.context.device.bloksVersioningId ||
            ''
        if (!version) throw new Error('bloksVersioningId is empty (hash is expected)')
        return version
    }

    /** Compact unsigned Bloks payload shared by apps and async actions. */
    private bloksPayload(params: JsonRecord, version: string): JsonRecord {
        return {
            params: JSON.stringify(params),
            _uuid: this.deps.session.uuids.uuid,
            bk_client_context: JSON.stringify({
                bloks_version: version,
                styles_id: 'instagram'
            }),
            bloks_versioning_id: version
        }
    }

    /**
     * Run a Bloks async action (`bloks/async_action/{action}/`) with the
     * compact unsigned payload.
     */
    public bloksAsyncAction(
        action: string,
        params: JsonRecord,
        options: {
            readonly bloksVersioningId?: string
            readonly domain?: string
            readonly headers?: Record<string, string>
            readonly login?: boolean
        } = {}
    ): Promise<JsonRecord> {
        const version = this.bloksVersion(options.bloksVersioningId)
        const normalizedAction = trimSlashes(action)
        return this.deps.api.request(`bloks/async_action/${normalizedAction}/`, {
            data: this.bloksPayload(params, version),
            signed: false,
            login: options.login ?? false,
            ...(options.domain ? { domain: options.domain } : {}),
            headers: {
                'X-FB-Friendly-Name': `IgApi: bloks/async_action/${normalizedAction}/`,
                ...(options.headers ?? {})
            }
        })
    }

    /** Run a Bloks app (`bloks/apps/{app}/`) with the compact unsigned payload. */
    public bloksApp(
        app: string,
        params: JsonRecord,
        options: {
            readonly bloksVersioningId?: string
            readonly domain?: string
            readonly login?: boolean
        } = {}
    ): Promise<JsonRecord> {
        const version = this.bloksVersion(options.bloksVersioningId)
        const normalizedApp = trimSlashes(app)
        return this.deps.api.request(`bloks/apps/${normalizedApp}/`, {
            data: this.bloksPayload(params, version),
            signed: false,
            login: options.login ?? false,
            ...(options.domain ? { domain: options.domain } : {})
        })
    }

    /**
     * Run a Bloks app through the mobile `graphql_www` surface. Params are
     * nested as a JSON string inside another JSON string, as the endpoint
     * expects.
     */
    public bloksGraphqlApp(
        app: string,
        params: JsonRecord,
        clientDocId: string,
        options: {
            readonly bloksVersioningId?: string
            readonly domain?: string
            readonly infraDeviceId?: string
        } = {}
    ): Promise<JsonRecord> {
        const version = this.bloksVersion(options.bloksVersioningId)
        const domain = options.domain ?? 'b.i.instagram.com'
        const friendlyName = `IGBloksAppRootQuery-${app}`
        const variables: JsonRecord = {
            params: {
                params: JSON.stringify({ params: JSON.stringify(params) }),
                bloks_versioning_id: version,
                infra_params: {
                    device_id: options.infraDeviceId || this.deps.session.uuids.uuid
                },
                app_id: app
            },
            bk_context: {
                is_flipper_enabled: false,
                theme_params: [],
                debug_tooling_metadata_token: null
            }
        }
        const data: JsonRecord = {
            method: 'post',
            pretty: 'false',
            format: 'json',
            server_timestamps: 'true',
            locale: 'user',
            fb_api_req_friendly_name: friendlyName,
            enable_canonical_naming: 'true',
            enable_canonical_variable_overrides: 'true',
            enable_canonical_naming_ambiguous_type_prefixing: 'true',
            variables: JSON.stringify(variables),
            purpose: 'fetch',
            client_doc_id: clientDocId
        }
        const body = new URLSearchParams(
            Object.entries(data).map(([key, value]) => [key, String(value)])
        ).toString()
        return this.deps.api.request('/graphql_www', {
            body,
            url: `https://${domain}/graphql_www`,
            method: 'POST',
            signed: false,
            login: true,
            domain,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-FB-Friendly-Name': friendlyName,
                'X-Client-Doc-Id': clientDocId
            }
        })
    }

    /** Take a Bloks checkpoint through the navigation take-challenge app. */
    public bloksChallengeTakeChallenge(
        options: {
            readonly challengeContext?: string
            readonly choice?: number
            readonly hasFollowUpScreens?: number
            readonly extraData?: JsonRecord
            readonly bloksVersioningId?: string
        } = {}
    ): Promise<JsonRecord> {
        const version = this.bloksVersion(options.bloksVersioningId)
        const data: JsonRecord = {
            _uuid: this.deps.session.uuids.uuid,
            has_follow_up_screens: String(options.hasFollowUpScreens ?? 0),
            bk_client_context: JSON.stringify({
                bloks_version: version,
                styles_id: 'instagram'
            }),
            bloks_versioning_id: version,
            ...(options.challengeContext !== undefined
                ? { challenge_context: options.challengeContext }
                : {}),
            ...(options.choice !== undefined ? { choice: String(options.choice) } : {}),
            ...(options.extraData ?? {})
        }
        return this.deps.api.request(
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/',
            { data, signed: false, login: true }
        )
    }

    /** Link a Reels share to a Facebook account through the FXCAL Bloks action. */
    public bloksFxcalLinkReelsShare(
        options: {
            readonly flow?: string
            readonly loggingEvent?: string
            readonly cdsClientValue?: number
            readonly opaqueVerifiedNativeAuthData?: string | null
            readonly nativeAuthData?: readonly JsonRecord[]
            readonly accountType?: number
            readonly bloksVersioningId?: string
        } = {}
    ): Promise<JsonRecord> {
        return this.bloksAsyncAction(
            'com.bloks.www.fxcal.link.async',
            {
                server_params: {
                    flow: options.flow ?? 'ig_fb_reels_composer_rowshare',
                    logging_event: options.loggingEvent ?? 'linking_flow_initiated',
                    cds_client_value: options.cdsClientValue ?? 1,
                    opaque_verified_native_auth_data: options.opaqueVerifiedNativeAuthData ?? null,
                    native_auth_data: options.nativeAuthData ?? [],
                    account_type: options.accountType ?? 0
                }
            },
            { bloksVersioningId: options.bloksVersioningId }
        )
    }

    /**
     * Dedicated Android keystore attestation request; issued nonces are
     * retained on the session.
     */
    public async attestationCreateAndroidKeystore(
        keyHash = '',
        domain?: string
    ): Promise<JsonRecord> {
        const { api, session } = this.deps
        const response = await api.request(
            'attestation/create_android_keystore/',
            withSessionDefaults(session, {
                app_scoped_device_id: session.uuids.uuid,
                key_hash: keyHash
            }),
            {
                login: true,
                signed: false,
                ...(domain ? { domain } : {}),
                headers: { 'X-FB-Friendly-Name': 'IgApi: attestation/create_android_keystore/' }
            }
        )
        const record = session as JsonRecord
        record.attestationChallengeNonce =
            typeof response.challenge_nonce === 'string' ? response.challenge_nonce : ''
        record.attestationKeyNonce =
            typeof response.key_nonce === 'string' ? response.key_nonce : ''
        return response
    }

    /** Mirror the locale setter on both the request context and the saved session. */
    public updateLocale(locale: string): boolean {
        this.deps.context.locale = locale
        this.deps.session.locale = locale
        return true
    }

    /** Merge device settings into the request context and the saved session. */
    public updateDevice(device: Partial<DeviceSettings>): boolean {
        const { context, session } = this.deps
        context.device = { ...context.device, ...device }
        session.deviceSettings = { ...session.deviceSettings, ...device }
        return true
    }
}
