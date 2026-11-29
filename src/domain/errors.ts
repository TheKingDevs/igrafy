/** Error hierarchy mirroring reference implementation exceptions with raw payload retention. */
export interface ErrorData {
    message?: string
    error_type?: string
    status?: string
    [key: string]: unknown
}

export class InstagramError extends Error {
    public readonly data: ErrorData
    public readonly status?: number
    public readonly code?: number
    public readonly errorType?: string
    public readonly response?: Response

    public constructor(
        message: string,
        data: ErrorData = {},
        status?: number,
        response?: Response
    ) {
        super(message || data.message || 'Instagram error')
        this.name = new.target.name
        this.data = data
        this.status = status
        this.code = Number(data.code ?? status) || undefined
        this.errorType = data.error_type === undefined ? undefined : String(data.error_type)
        this.response = response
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
export class ClientStatusFail extends ClientError {}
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
export class ClientThrottledError extends ClientError {}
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

/** Map a failed private-API response to the closest reference implementation exception. */
export const errorFromResponse = (
    status: number,
    data: ErrorData,
    response?: Response
): InstagramError => {
    const message = String(data.message ?? '')
    const errorType = String(data.error_type ?? '')

    if (message.includes('Please wait a few minutes')) {
        return new PleaseWaitFewMinutes(message, data, status, response)
    }

    switch (status) {
        case 400: {
            if (data.two_factor_info || errorType === 'two_factor_required') {
                return new TwoFactorRequired(
                    message || 'Two-factor authentication required',
                    data,
                    status,
                    response
                )
            }
            if (message === 'challenge_required') {
                const challenge = (data.challenge ?? {}) as { url?: string; type?: string }
                if (String(challenge.url ?? '').includes('/suspended/')) {
                    return new AccountSuspended(message, data, status, response)
                }
                if (challenge.type === 'selfie_captcha') {
                    return new ChallengeSelfieCaptcha(message, data, status, response)
                }
                if (challenge.type === 'recaptcha') {
                    return new RecaptchaChallengeForm(message, data, status, response)
                }
                if (challenge.type === 'select_contact_point_recovery') {
                    return new SelectContactPointRecoveryForm(message, data, status, response)
                }
                return new ChallengeRequired(message, data, status, response)
            }
            if (message === 'feedback_required') {
                const feedback = String(data.feedback_message ?? '')
                if (feedback.toLowerCase().includes('signup')) {
                    return new SignupSpamError(`${message}: ${feedback}`, data, status, response)
                }
                return new FeedbackRequired(`${message}: ${feedback}`, data, status, response)
            }
            if (message === 'consent_required')
                return new ConsentRequired(message, data, status, response)
            if (message === 'geoblock_required')
                return new GeoBlockRequired(message, data, status, response)
            if (message === 'checkpoint_required')
                return new CheckpointRequired(message, data, status, response)
            if (errorType === 'sentry_block')
                return new SentryBlock(message, data, status, response)
            if (errorType === 'rate_limit_error')
                return new RateLimitError(message, data, status, response)
            if (errorType === 'bad_password')
                return new BadPassword(message, data, status, response)
            if (errorType === 'needs_upgrade')
                return new NeedsUpgradeError(message, data, status, response)
            if (errorType === 'invalid_nonce')
                return new InvalidNonce(message, data, status, response)
            if (errorType === 'proxy_address_is_blocked') {
                return new ProxyAddressIsBlocked(message, data, status, response)
            }
            if (message.includes('direct message request')) {
                return new DirectMessageRequestsDisabled(message, data, status, response)
            }
            if (message.includes('Not authorized to view user')) {
                return new PrivateAccount(message, data, status, response)
            }
            if (message.includes('Media is unavailable') || message.includes('has been deleted')) {
                return new MediaUnavailable(message, data, status, response)
            }
            if (message.includes('The username you entered')) {
                return new BadCredentials(
                    'Instagram blocked this IP address; use a quality proxy',
                    data,
                    status,
                    response
                )
            }
            return new UnknownError(message || 'Unknown Instagram error', data, status, response)
        }
        case 401:
            if (message === 'login_required' || errorType === 'client_login_required') {
                return new ClientLoginRequired(message || 'Login required', data, status, response)
            }
            return new ClientUnauthorizedError(message || 'Unauthorized', data, status, response)
        case 403:
            if (message === 'login_required')
                return new LoginRequired(message, data, status, response)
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
