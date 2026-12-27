/** Error hierarchy mirroring reference implementation exceptions with raw payload retention. */
export interface ErrorData {
    message?: string
    error_type?: string
    status?: string
    [key: string]: unknown
}

/**
 * Optional context attached to an error. Only allow-listed, non-secret
 * fields may go here (outcome markers, reasons, statuses) — never tokens,
 * cookies, passwords or response bodies.
 */
export interface InstagramErrorExtras {
    readonly caaInitialOutcome?: Readonly<Record<string, unknown>>
}

export class InstagramError extends Error {
    public readonly data: ErrorData
    public readonly status?: number
    public readonly code?: number
    public readonly errorType?: string
    public readonly response?: Response
    /**
     * Sanitized summary of the first CAA attempt, retained when a later
     * fallback also fails so the initial outcome is not lost. Set by the
     * login flow; `undefined` when no CAA attempt ran.
     */
    public caaInitialOutcome?: Readonly<Record<string, unknown>>

    public constructor(
        message: string,
        data: ErrorData = {},
        status?: number,
        response?: Response,
        extras: InstagramErrorExtras = {}
    ) {
        super(message || data.message || 'Instagram error')
        this.name = new.target.name
        this.data = data
        this.status = status
        this.code = Number(data.code ?? status) || undefined
        this.errorType = data.error_type === undefined ? undefined : String(data.error_type)
        this.response = response
        this.caaInitialOutcome = extras.caaInitialOutcome
        Object.setPrototypeOf(this, new.target.prototype)
        Error.captureStackTrace?.(this, new.target)
    }
}

export class ClientError extends InstagramError {}
export class SecondaryAccountError extends ClientError {
    public readonly stage: string
    public readonly creationMayHaveSucceeded: boolean

    public constructor(stage: string, creationMayHaveSucceeded = false) {
        const suffix = creationMayHaveSucceeded
            ? ' Creation may have succeeded; verify the account before trying again.'
            : ''
        super(`Additional-profile flow stopped at ${stage}.${suffix}`)
        this.stage = stage
        this.creationMayHaveSucceeded = creationMayHaveSucceeded
    }
}
export class CrosspostingDestinationError extends ClientError {}
export class ClientUnknownError extends ClientError {}
export class WrongCursorError extends ClientError {}
export class ClientErrorWithTitle extends ClientError {}
export class ResetPasswordError extends ClientError {}
export class GenericRequestError extends ClientError {}
export class ClientGraphqlError extends ClientError {}
export class ClientJSONDecodeError extends ClientError {}
export class ClientConnectionError extends ClientError {}
export class ClientBadRequestError extends ClientError {}
export class ClientUnauthorizedError extends ClientError {}
export class ClientForbiddenError extends ClientError {}
export class ClientNotFoundError extends ClientError {}
/**
 * Parse a `Retry-After` header value into whole seconds to wait.
 * Accepts the delta-seconds and HTTP-date forms; anything else (absent,
 * negative, unparseable) yields `null` instead of a guessed delay.
 */
export const parseRetryAfterSeconds = (
    value: string | null | undefined,
    nowMs: number = Date.now()
): number | null => {
    if (!value) return null
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) return Number(trimmed)
    // HTTP-date always carries a day/month name; without one Date.parse
    // happily reads junk like "-5" as a date.
    if (!/[A-Za-z]{3}/.test(trimmed)) return null
    const date = Date.parse(trimmed)
    if (!Number.isFinite(date)) return null
    return Math.max(0, Math.ceil((date - nowMs) / 1000))
}

/**
 * HTTP 429. `retryAfter` carries the server-declared wait in seconds
 * when the response sent a valid `Retry-After` header, and is `null`
 * otherwise — notably the credential-send 429 sends no header, so
 * callers must apply their own cooldown instead of retrying blindly.
 */
export class ClientThrottledError extends ClientError {
    public readonly retryAfter: number | null

    public constructor(
        message: string,
        data: ErrorData = {},
        status?: number,
        response?: Response,
        extras: InstagramErrorExtras = {}
    ) {
        super(message, data, status, response, extras)
        this.retryAfter = parseRetryAfterSeconds(response?.headers.get('retry-after'))
    }
}
export class ClientRequestTimeout extends ClientError {}
export class ClientIncompleteReadError extends ClientError {}
export class ClientLoginRequired extends ClientError {}
export class ReloginAttemptExceeded extends ClientError {}
export class PreLoginRequired extends ClientError {}
export class AccountSuspended extends ClientError {}
export class TermsUnblock extends ClientError {}
export class TermsAccept extends ClientError {}
export class AboutUsError extends ClientError {}
export class RelatedProfileRequired extends ClientError {}
export class ProxyError extends ClientError {}
export class ConnectProxyError extends ProxyError {}
export class AuthRequiredProxyError extends ProxyError {}
export class UnsupportedError extends ClientError {}
export class UnsupportedSettingValue extends UnsupportedError {}
export class EmailInvalidError extends ClientError {}
export class EmailNotAvailableError extends ClientError {}
export class EmailVerificationSendError extends ClientError {}
export class AgeEligibilityError extends ClientError {}
export class IsRegulatedC18Error extends ClientBadRequestError {}
export class CaptchaChallengeRequired extends ClientError {
    public readonly challengeDetails: Readonly<Record<string, unknown>>

    public constructor(
        message = 'Captcha challenge required, but no solver configured or available.',
        challengeDetails: Record<string, unknown> = {}
    ) {
        super(message)
        this.challengeDetails = challengeDetails
    }
}

export class PrivateError extends ClientError {}
export class NotFoundError extends PrivateError {}
export class UnknownError extends PrivateError {}
/** Unmatched `status: fail` body; still an unknown private failure. */
export class ClientStatusFail extends UnknownError {}
export class ClientNeedsUpgradeError extends UnknownError {}
/** Legacy TypeScript name kept for existing consumers. */
export class NeedsUpgradeError extends ClientNeedsUpgradeError {}
export class FeedbackRequired extends PrivateError {}
export class SignupSpamError extends FeedbackRequired {}
export class ChallengeError extends PrivateError {}
export class ChallengeRedirection extends ChallengeError {}
export class ChallengeRequired extends ChallengeError {}
export class ChallengeSelfieCaptcha extends ChallengeError {}
export class ChallengeUnknownStep extends ChallengeError {}
export class SelectContactPointRecoveryForm extends ChallengeError {}
export class RecaptchaChallengeForm extends ChallengeError {}
export class SubmitPhoneNumberForm extends ChallengeError {}
export class LegacyForceSetNewPasswordForm extends ChallengeError {}
export class LoginRequired extends PrivateError {}
export class SentryBlock extends PrivateError {}
export class RateLimitError extends PrivateError {}
export class ProxyAddressIsBlocked extends PrivateError {}
export class BadPassword extends PrivateError {}
export class BadCredentials extends PrivateError {}
export class PleaseWaitFewMinutes extends PrivateError {}
export class AccountEditError extends PrivateError {}
export class AccountContactPointRequired extends AccountEditError {}
export class TrackNotFound extends NotFoundError {}
export class MediaError extends PrivateError {}
export class MediaNotFound extends NotFoundError {}
export class StoryNotFound extends MediaNotFound {}
export class UserError extends PrivateError {}
export class UserNotFound extends NotFoundError {}
export class CollectionError extends PrivateError {}
export class CollectionNotFound extends NotFoundError {}
export class DirectError extends PrivateError {}
export class DirectThreadNotFound extends NotFoundError {}
export class DirectMessageNotFound extends NotFoundError {}
export class DirectMessageRequestsDisabled extends DirectError {}
export class VideoTooLongException extends PrivateError {}
export class VideoNotDownload extends PrivateError {}
export class VideoNotUpload extends PrivateError {}
export class VideoConfigureError extends VideoNotUpload {}
export class VideoConfigureStoryError extends VideoConfigureError {}
export class PhotoNotUpload extends PrivateError {}
export class PhotoConfigureError extends PhotoNotUpload {}
export class PhotoConfigureStoryError extends PhotoConfigureError {}
export class IGTVNotUpload extends PrivateError {}
export class IGTVConfigureError extends IGTVNotUpload {}
export class ClipNotUpload extends PrivateError {}
export class ClipConfigureError extends ClipNotUpload {}
export class AlbumNotDownload extends PrivateError {}
export class AlbumUnknownFormat extends PrivateError {}
export class AlbumConfigureError extends PrivateError {}
export class HashtagError extends PrivateError {}
export class HashtagNotFound extends NotFoundError {}
export class HashtagPageWarning extends HashtagError {}
export class LocationError extends PrivateError {}
export class LocationNotFound extends NotFoundError {}
export class TwoFactorRequired extends PrivateError {}
export class HighlightNotFound extends NotFoundError {}
export class InvalidNonce extends PrivateError {}
export class NoteNotFound extends NotFoundError {}
export class ConsentRequired extends PrivateError {}
export class GeoBlockRequired extends PrivateError {}
export class CheckpointRequired extends PrivateError {}
export class PrivateAccount extends PrivateError {}
export class InvalidTargetUser extends PrivateError {}
export class InvalidMediaId extends PrivateError {}
export class MediaUnavailable extends PrivateError {}
export class CommentUnavailable extends PrivateError {}
export class CommentNotFound extends NotFoundError {}
export class CommentsDisabled extends PrivateError {}
export class ShareDecodeError extends PrivateError {}
export class ValidationError extends Error {
    public constructor(message: string) {
        super(message)
        this.name = new.target.name
        Object.setPrototypeOf(this, new.target.prototype)
    }
}

/** Constructor shape shared by every error class mapped from a failed response. */
export type ErrorResponseConstructor = new (
    message: string,
    data: ErrorData,
    status?: number,
    response?: Response
) => InstagramError

/**
 * One declarative row of the private-API error mapping.
 *
 * Rows are evaluated in order by {@link errorFromResponse}; the first row
 * whose constraints all hold wins. `status: '*'` matches any HTTP status.
 * `message` is an exact match when a string and a substring/expression test
 * when a RegExp. `match` covers payload-dependent cases (challenge payloads,
 * `two_factor_info`, feedback text) that a plain string comparison cannot
 * express. `buildMessage` rewrites the message only when the reference
 * behaviour does so (feedback suffix, fixed proxy message, defaults).
 */
export interface ErrorResponseRule {
    readonly status: number | '*'
    readonly errorType?: string
    readonly message?: string | RegExp
    readonly match?: (data: ErrorData, message: string, errorType: string) => boolean
    readonly buildMessage?: (message: string, data: ErrorData) => string
    readonly error: ErrorResponseConstructor
}

const challengeField = (data: ErrorData, key: string): string => {
    const challenge = data.challenge
    if (!challenge || typeof challenge !== 'object') return ''
    return String((challenge as Record<string, unknown>)[key] ?? '')
}

const feedbackMessage = (data: ErrorData): string => String(data.feedback_message ?? '')

/**
 * Declarative mapping from failed private-API responses to error classes.
 * Keep rows in precedence order: the global "please wait" row first, then
 * the HTTP 400 payload rows in the same order the previous switch used,
 * then the 401/403 login rows. Unmatched statuses fall through to the
 * per-status fallbacks in {@link errorFromResponse}.
 */
export const ERROR_RESPONSE_RULES: readonly ErrorResponseRule[] = [
    {
        status: '*',
        message: /Please wait a few minutes/,
        error: PleaseWaitFewMinutes
    },
    {
        status: 400,
        match: (data, _message, errorType) =>
            Boolean(data.two_factor_info) || errorType === 'two_factor_required',
        buildMessage: (message) => message || 'Two-factor authentication required',
        error: TwoFactorRequired
    },
    {
        status: 400,
        message: 'challenge_required',
        match: (data) => challengeField(data, 'url').includes('/suspended/'),
        error: AccountSuspended
    },
    {
        status: 400,
        message: 'challenge_required',
        match: (data) => challengeField(data, 'type') === 'selfie_captcha',
        error: ChallengeSelfieCaptcha
    },
    {
        status: 400,
        message: 'challenge_required',
        match: (data) => challengeField(data, 'type') === 'recaptcha',
        error: RecaptchaChallengeForm
    },
    {
        status: 400,
        message: 'challenge_required',
        match: (data) => challengeField(data, 'type') === 'select_contact_point_recovery',
        error: SelectContactPointRecoveryForm
    },
    { status: 400, message: 'challenge_required', error: ChallengeRequired },
    {
        status: 400,
        message: 'feedback_required',
        match: (data) => feedbackMessage(data).toLowerCase().includes('signup'),
        buildMessage: (message, data) => `${message}: ${feedbackMessage(data)}`,
        error: SignupSpamError
    },
    {
        status: 400,
        message: 'feedback_required',
        buildMessage: (message, data) => `${message}: ${feedbackMessage(data)}`,
        error: FeedbackRequired
    },
    { status: 400, message: 'consent_required', error: ConsentRequired },
    { status: 400, message: 'geoblock_required', error: GeoBlockRequired },
    { status: 400, message: 'checkpoint_required', error: CheckpointRequired },
    { status: 400, errorType: 'sentry_block', error: SentryBlock },
    { status: 400, errorType: 'rate_limit_error', error: RateLimitError },
    { status: 400, errorType: 'bad_password', error: BadPassword },
    { status: 400, errorType: 'needs_upgrade', error: NeedsUpgradeError },
    { status: 400, errorType: 'invalid_nonce', error: InvalidNonce },
    { status: 400, errorType: 'proxy_address_is_blocked', error: ProxyAddressIsBlocked },
    {
        status: '*',
        message:
            /direct message request|direct messaging is disabled|direct.*disabled|disabled.*direct/i,
        error: DirectMessageRequestsDisabled
    },
    {
        status: '*',
        message: /invalid target user/i,
        error: InvalidTargetUser
    },
    { status: '*', errorType: 'invalid_target_user', error: InvalidTargetUser },
    {
        status: '*',
        message: /invalid media_id|media_id is invalid/i,
        error: InvalidMediaId
    },
    { status: '*', errorType: 'invalid_media_id', error: InvalidMediaId },
    {
        status: '*',
        message: /video is too long|video_too_long|videotoolong/i,
        error: VideoTooLongException
    },
    { status: '*', errorType: 'video_too_long', error: VideoTooLongException },
    {
        // A blocked egress address is not a credential problem: keep the
        // two outcomes distinct so callers do not prompt for a new password
        // when the network identity is what was rejected.
        status: '*',
        message: /blocked this ip|ip address.*blocked|proxy.*blocked|address is blocked/i,
        error: ProxyAddressIsBlocked
    },
    {
        // Challenge payloads are sometimes masked behind 404/403; they are
        // never "not found" and must keep their typed identity.
        status: '*',
        message: 'challenge_required',
        error: ChallengeRequired
    },
    {
        status: 400,
        message: /Not authorized to view user/,
        error: PrivateAccount
    },
    {
        status: 400,
        message: /Media is unavailable|has been deleted/,
        error: MediaUnavailable
    },
    {
        status: 400,
        message: /The username you entered/,
        error: BadCredentials
    },
    {
        status: 401,
        match: (_data, message, errorType) =>
            message === 'login_required' || errorType === 'client_login_required',
        buildMessage: (message) => message || 'Login required',
        error: ClientLoginRequired
    },
    { status: 403, message: 'login_required', error: LoginRequired }
]

/** Map a failed private-API response to the closest reference implementation exception. */
export const errorFromResponse = (
    status: number,
    data: ErrorData,
    response?: Response
): InstagramError => {
    const message = String(data.message ?? '')
    const errorType = String(data.error_type ?? '')
    // `status: fail` bodies often arrive with HTTP 200; their payload rules
    // are the 400 rules, while the error keeps the real HTTP status.
    const matchStatus = status === 200 && data.status === 'fail' ? 400 : status

    for (const rule of ERROR_RESPONSE_RULES) {
        if (rule.status !== '*' && rule.status !== matchStatus) continue
        if (rule.errorType !== undefined && rule.errorType !== errorType) continue
        if (typeof rule.message === 'string' && rule.message !== message) continue
        if (rule.message instanceof RegExp && !rule.message.test(message)) continue
        if (rule.match && !rule.match(data, message, errorType)) continue
        return new rule.error(rule.buildMessage?.(message, data) ?? message, data, status, response)
    }

    if (data.status === 'fail') {
        return new ClientStatusFail(message || 'Request failed', data, status, response)
    }
    if (data.error_title) {
        return new ClientErrorWithTitle(String(data.error_title), data, status, response)
    }
    switch (status) {
        case 400:
            return new UnknownError(message || 'Unknown Instagram error', data, status, response)
        case 401:
            return new ClientUnauthorizedError(message || 'Unauthorized', data, status, response)
        case 403:
            return new ClientForbiddenError(message, data, status, response)
        case 404:
            return new ClientNotFoundError(message || 'Endpoint not found', data, status, response)
        case 408:
            return new ClientRequestTimeout(message || 'Request timeout', data, status, response)
        case 429:
            return new ClientThrottledError(message || 'Too many requests', data, status, response)
        default:
            return new ClientUnknownError(message || `HTTP ${status}`, data, status, response)
    }
}

/** Normalize unknown thrown values before emitting or rethrowing them. */
export const toError = (value: unknown): Error => {
    if (value instanceof Error) return value
    return new Error(typeof value === 'string' ? value : JSON.stringify(value))
}
