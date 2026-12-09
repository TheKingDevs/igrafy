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
}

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
