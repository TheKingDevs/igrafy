/** Error hierarchy mirroring aiograpi exceptions with raw payload retention. */
export interface ErrorData {
    message?: string
    error_type?: string
    status?: string
    [key: string]: unknown
}

export class InstagramError extends Error {
    public readonly data: ErrorData
    public readonly status?: number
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
        this.response = response
        Object.setPrototypeOf(this, new.target.prototype)
        Error.captureStackTrace?.(this, new.target)
    }
}

export class ClientError extends InstagramError {}
export class ClientUnknownError extends ClientError {}
export class ClientJSONDecodeError extends ClientError {}
export class ClientConnectionError extends ClientError {}
export class ClientBadRequestError extends ClientError {}
export class ClientUnauthorizedError extends ClientError {}
export class ClientForbiddenError extends ClientError {}
export class ClientNotFoundError extends ClientError {}
export class ClientThrottledError extends ClientError {}
export class ClientRequestTimeout extends ClientError {}
export class ClientStatusFail extends ClientError {}
export class ClientErrorWithTitle extends ClientError {}
export class PreLoginRequired extends ClientError {}

export class PrivateError extends InstagramError {}
export class UnknownError extends PrivateError {}
export class NeedsUpgradeError extends UnknownError {}
export class FeedbackRequired extends PrivateError {}
export class ChallengeError extends PrivateError {}
export class ChallengeRequired extends ChallengeError {}
export class ChallengeUnknownStep extends ChallengeError {}
export class LoginRequired extends PrivateError {}
export class RateLimitError extends PrivateError {}
export class PleaseWaitFewMinutes extends PrivateError {}
export class BadPassword extends PrivateError {}
export class BadCredentials extends PrivateError {}
export class TwoFactorRequired extends PrivateError {}
export class ConsentRequired extends PrivateError {}
export class GeoBlockRequired extends PrivateError {}
export class CheckpointRequired extends PrivateError {}
export class SentryBlock extends PrivateError {}
export class AccountSuspended extends PrivateError {}
export class MediaUnavailable extends PrivateError {}
export class PrivateAccount extends PrivateError {}

export class DirectError extends PrivateError {}
export class DirectThreadNotFound extends DirectError {}
export class DirectMessageNotFound extends DirectError {}
export class DirectMessageRequestsDisabled extends DirectError {}

export class UserNotFound extends PrivateError {}
export class MediaNotFound extends PrivateError {}
export class StoryNotFound extends MediaNotFound {}
export class HashtagNotFound extends PrivateError {}
export class LocationNotFound extends PrivateError {}
export class CollectionNotFound extends PrivateError {}
export class NoteNotFound extends PrivateError {}

/** Map a failed private-API response to the closest aiograpi exception. */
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
                const challenge = (data.challenge ?? {}) as { url?: string }
                if (String(challenge.url ?? '').includes('/suspended/')) {
                    return new AccountSuspended(message, data, status, response)
                }
                return new ChallengeRequired(message, data, status, response)
            }
            if (message === 'feedback_required') {
                return new FeedbackRequired(
                    `${message}: ${String(data.feedback_message ?? '')}`,
                    data,
                    status,
                    response
                )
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
