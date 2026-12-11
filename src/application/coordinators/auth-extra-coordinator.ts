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
        const normalized = path.trim().replace(/^\/+/, '')
        const endpoint = normalized.startsWith('bloks/')
            ? normalized
            : `bloks/apps/${normalized}${normalized.endsWith('/') ? '' : '/'}`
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
