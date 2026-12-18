/** Resolved authentication state returned by login and session helpers. */
export interface IGAuthResult {
    /** Instagram user id. */
    readonly userId: string
    /** Username when known, otherwise `null`. */
    readonly username: string | null
    /** Instagram `sessionid` cookie value. */
    readonly sessionId: string
}

/** Options for password login when the account uses a second factor. */
export interface IGPasswordLoginOptions {
    /** Preferred channel: `EMAIL`, `SMS` or `AFAD` (approve on another device). */
    readonly twoFactorMethod?: 'EMAIL' | 'SMS' | 'AFAD' | (string & {})
    /**
     * Optional handler invoked when the legacy login raises a challenge that
     * can be resolved with a code. Returning a code submits it once through
     * the challenge route; returning `null`/`undefined` keeps the original
     * `ChallengeRequired` error. Automatic challenge resolution stays off
     * unless this handler is provided.
     */
    readonly challengeCodeHandler?: IGChallengeCodeHandler
    /**
     * Optional handler invoked when a captcha challenge (`RecaptchaChallengeForm`,
     * `ChallengeSelfieCaptcha` or `CaptchaChallengeRequired`) interrupts the
     * login. Returning a token retries the CAA login once with the token
     * attached; returning `null`/`undefined` keeps the original error.
     * Captcha handling stays off unless this handler is provided.
     */
    readonly captchaHandler?: IGCaptchaHandler
    /**
     * Optional handler for a challenge raised by the post-login warm-up.
     * Returning a code submits it once and retries the warm-up; returning
     * `null`/`undefined` leaves the challenge unresolved. It stays off
     * unless this handler (or the client-level default) is provided, and
     * no code is ever fabricated by the library.
     */
    readonly postLoginChallengeHandler?: IGChallengeCodeHandler
    /** Run the post-login warm-up after password login. Defaults to true. */
    readonly postLoginFlow?: boolean
}

/** Details handed to a challenge-code handler. Carries no secrets. */
export interface IGChallengeRequest {
    /** Challenge route, when the server exposed one. */
    readonly challengeUrl?: string
    /** Raw challenge payload as returned by the server, if any. */
    readonly challenge?: Readonly<Record<string, unknown>>
    /** Username the login was attempted with. */
    readonly username?: string
}

/** Resolves a login challenge with a code supplied by the integrator. */
export type IGChallengeCodeHandler = (
    challenge: IGChallengeRequest
) => Promise<string | null | undefined>

/** Details handed to a captcha handler. Carries no secrets. */
export interface IGCaptchaChallenge {
    /** Challenge kind, when known (`recaptcha`, `selfie_captcha`, ...). */
    readonly type?: string
    /** Challenge route, when the server exposed one. */
    readonly challengeUrl?: string
    /** Raw challenge payload as returned by the server, if any. */
    readonly challenge?: Readonly<Record<string, unknown>>
}

/** Supplies a captcha solution token, or `null` to leave the error untouched. */
export type IGCaptchaHandler = (challenge: IGCaptchaChallenge) => Promise<string | null | undefined>

/** Input accepted to complete a login link/session. */
export type IGLoginLinkSessionInput =
    | string
    | {
          /** Instagram `sessionid` cookie value. */
          readonly sessionId?: string
          /** Raw `instagram.com` cookies. */
          readonly cookies?: Readonly<Record<string, string>>
          /** Exported settings object or its JSON string. */
          readonly settings?: string | Record<string, unknown>
      }

export interface IGLoginLinkCreateOptions {
    /** Link lifetime in milliseconds. Defaults to 10 minutes. */
    readonly expiresInMs?: number
    /** Base URL the user is redirected to. Defaults to the Instagram login page. */
    readonly loginUrl?: string
    /** Integrator callback URL; when set it is appended as the `callback` query. */
    readonly callbackUrl?: string
    /** Opaque integrator metadata (never sent to Instagram). */
    readonly metadata?: Readonly<Record<string, unknown>>
}

export type IGLoginLinkStatus = 'pending' | 'completed' | 'expired' | 'cancelled'

export interface IGLoginLink {
    readonly id: string
    readonly url: string
    readonly loginUrl: string
    readonly status: IGLoginLinkStatus
    readonly createdAt: string
    readonly expiresAt: string
    readonly callbackUrl?: string
    readonly metadata?: Readonly<Record<string, unknown>>
}

export interface IGLoginLinkCompletion {
    readonly link: IGLoginLink
    readonly auth: IGAuthResult
}
