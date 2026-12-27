import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    AccountSuspended,
    BadCredentials,
    BadPassword,
    ChallengeRequired,
    ChallengeSelfieCaptcha,
    CheckpointRequired,
    ClientForbiddenError,
    ClientLoginRequired,
    ClientNotFoundError,
    ClientStatusFail,
    ClientRequestTimeout,
    ClientThrottledError,
    ClientUnauthorizedError,
    ClientUnknownError,
    ConsentRequired,
    DirectMessageRequestsDisabled,
    ERROR_RESPONSE_RULES,
    FeedbackRequired,
    GeoBlockRequired,
    InstagramError,
    InvalidNonce,
    LoginRequired,
    MediaUnavailable,
    NeedsUpgradeError,
    PleaseWaitFewMinutes,
    PrivateAccount,
    ProxyAddressIsBlocked,
    RateLimitError,
    RecaptchaChallengeForm,
    SelectContactPointRecoveryForm,
    SentryBlock,
    SignupSpamError,
    TwoFactorRequired,
    UnknownError,
    errorFromResponse,
    parseRetryAfterSeconds,
    type ErrorData
} from '@domain/errors.js'

describe('errorFromResponse', () => {
    it('maps needs_upgrade to its own error type', () => {
        const error = errorFromResponse(400, {
            message: 'Your version of Instagram is out of date.',
            error_type: 'needs_upgrade',
            status: 'fail'
        })

        assert.ok(error instanceof NeedsUpgradeError)
        assert.ok(error instanceof UnknownError)
        assert.equal(error.data.error_type, 'needs_upgrade')
    })

    it('keeps generic HTTP 400 failures as UnknownError', () => {
        const error = errorFromResponse(400, { message: 'random failure', status: 'fail' })

        assert.ok(error instanceof UnknownError)
        assert.ok(!(error instanceof NeedsUpgradeError))
    })

    it('exposes a declarative rule table whose rows all map to InstagramError subclasses', () => {
        assert.ok(ERROR_RESPONSE_RULES.length > 0)
        for (const rule of ERROR_RESPONSE_RULES) {
            assert.ok(
                Object.prototype.isPrototypeOf.call(InstagramError.prototype, rule.error.prototype),
                `${rule.error.name} must extend InstagramError`
            )
        }
    })
})

interface ErrorMappingCase {
    readonly name: string
    readonly status: number
    readonly data: ErrorData
    readonly expected: new (...args: never[]) => InstagramError
    readonly expectedMessage?: string
}

/**
 * One case per row of ERROR_RESPONSE_RULES (plus the per-status fallbacks),
 * so a new table row without a test — or a behaviour change in an existing
 * row — fails here first.
 */
const mappingCases: readonly ErrorMappingCase[] = [
    {
        name: 'please-wait matches on any status',
        status: 429,
        data: { message: 'Please wait a few minutes before you try again.' },
        expected: PleaseWaitFewMinutes
    },
    {
        name: 'two_factor_info payload',
        status: 400,
        data: { message: '', two_factor_info: { two_factor_identifier: 'x' } },
        expected: TwoFactorRequired,
        expectedMessage: 'Two-factor authentication required'
    },
    {
        name: 'two_factor_required error_type',
        status: 400,
        data: { message: '2fa needed', error_type: 'two_factor_required' },
        expected: TwoFactorRequired,
        expectedMessage: '2fa needed'
    },
    {
        name: 'challenge_required with suspended url',
        status: 400,
        data: {
            message: 'challenge_required',
            challenge: { url: 'https://i.instagram.com/suspended/abc', type: 'nonce' }
        },
        expected: AccountSuspended
    },
    {
        name: 'challenge_required selfie_captcha',
        status: 400,
        data: { message: 'challenge_required', challenge: { type: 'selfie_captcha' } },
        expected: ChallengeSelfieCaptcha
    },
    {
        name: 'challenge_required recaptcha',
        status: 400,
        data: { message: 'challenge_required', challenge: { type: 'recaptcha' } },
        expected: RecaptchaChallengeForm
    },
    {
        name: 'challenge_required select_contact_point_recovery',
        status: 400,
        data: {
            message: 'challenge_required',
            challenge: { type: 'select_contact_point_recovery' }
        },
        expected: SelectContactPointRecoveryForm
    },
    {
        name: 'challenge_required without a known type',
        status: 400,
        data: { message: 'challenge_required', challenge: { type: 'nonce' } },
        expected: ChallengeRequired
    },
    {
        name: 'feedback_required mentioning signup',
        status: 400,
        data: { message: 'feedback_required', feedback_message: 'Signup spam suspected' },
        expected: SignupSpamError,
        expectedMessage: 'feedback_required: Signup spam suspected'
    },
    {
        name: 'feedback_required without signup',
        status: 400,
        data: { message: 'feedback_required', feedback_message: 'Try again later' },
        expected: FeedbackRequired,
        expectedMessage: 'feedback_required: Try again later'
    },
    {
        name: 'consent_required',
        status: 400,
        data: { message: 'consent_required' },
        expected: ConsentRequired
    },
    {
        name: 'geoblock_required',
        status: 400,
        data: { message: 'geoblock_required' },
        expected: GeoBlockRequired
    },
    {
        name: 'checkpoint_required',
        status: 400,
        data: { message: 'checkpoint_required' },
        expected: CheckpointRequired
    },
    {
        name: 'sentry_block error_type',
        status: 400,
        data: { message: 'blocked', error_type: 'sentry_block' },
        expected: SentryBlock
    },
    {
        name: 'rate_limit_error error_type',
        status: 400,
        data: { message: 'slow down', error_type: 'rate_limit_error' },
        expected: RateLimitError
    },
    {
        name: 'bad_password error_type',
        status: 400,
        data: { message: 'wrong password', error_type: 'bad_password' },
        expected: BadPassword
    },
    {
        name: 'needs_upgrade error_type',
        status: 400,
        data: { message: 'out of date', error_type: 'needs_upgrade' },
        expected: NeedsUpgradeError
    },
    {
        name: 'invalid_nonce error_type',
        status: 400,
        data: { message: 'bad nonce', error_type: 'invalid_nonce' },
        expected: InvalidNonce
    },
    {
        name: 'proxy_address_is_blocked error_type',
        status: 400,
        data: { message: 'blocked ip', error_type: 'proxy_address_is_blocked' },
        expected: ProxyAddressIsBlocked
    },
    {
        name: 'direct message request disabled',
        status: 400,
        data: { message: 'This user does not accept direct message requests.' },
        expected: DirectMessageRequestsDisabled
    },
    {
        name: 'not authorized to view user (private account)',
        status: 400,
        data: { message: 'Not authorized to view user.' },
        expected: PrivateAccount
    },
    {
        name: 'media is unavailable',
        status: 400,
        data: { message: 'Media is unavailable.' },
        expected: MediaUnavailable
    },
    {
        name: 'media has been deleted',
        status: 400,
        data: { message: 'Sorry, this media has been deleted.' },
        expected: MediaUnavailable
    },
    {
        name: 'username entered keeps the credential message',
        status: 400,
        data: { message: 'The username you entered does not appear to belong to an account.' },
        expected: BadCredentials,
        expectedMessage: 'The username you entered does not appear to belong to an account.'
    },
    {
        name: '401 login_required',
        status: 401,
        data: { message: 'login_required' },
        expected: ClientLoginRequired
    },
    {
        name: '401 client_login_required error_type',
        status: 401,
        data: { message: '', error_type: 'client_login_required' },
        expected: ClientLoginRequired,
        expectedMessage: 'Login required'
    },
    {
        name: '401 generic',
        status: 401,
        data: { message: 'bad token' },
        expected: ClientUnauthorizedError
    },
    {
        name: '403 login_required',
        status: 403,
        data: { message: 'login_required' },
        expected: LoginRequired
    },
    {
        name: '403 generic',
        status: 403,
        data: { message: 'forbidden' },
        expected: ClientForbiddenError
    },
    {
        name: '404 fallback',
        status: 404,
        data: { message: 'nope' },
        expected: ClientNotFoundError
    },
    {
        name: '408 fallback',
        status: 408,
        data: { message: 'slow' },
        expected: ClientRequestTimeout
    },
    {
        name: '429 fallback',
        status: 429,
        data: { message: 'too many' },
        expected: ClientThrottledError
    },
    {
        name: 'unknown status fallback',
        status: 500,
        data: { message: 'server broke' },
        expected: ClientUnknownError
    },
    {
        name: '400 generic fallback',
        status: 400,
        data: { message: 'random failure', status: 'fail' },
        expected: ClientStatusFail
    }
]

describe('errorFromResponse table rows', () => {
    for (const mappingCase of mappingCases) {
        it(mappingCase.name, () => {
            const error = errorFromResponse(mappingCase.status, mappingCase.data)

            assert.ok(
                error instanceof mappingCase.expected,
                `expected ${mappingCase.expected.name}, got ${error.constructor.name}`
            )
            assert.equal(error.status, mappingCase.status)
            assert.equal(error.data, mappingCase.data)
            if (mappingCase.expectedMessage !== undefined) {
                assert.equal(error.message, mappingCase.expectedMessage)
            }
        })
    }
})

describe('ClientThrottledError retryAfter', () => {
    it('exposes delta-seconds from the Retry-After header', () => {
        const response = new Response(null, {
            status: 429,
            headers: { 'retry-after': '120' }
        })
        const error = errorFromResponse(429, { message: 'too many' }, response)
        assert.ok(error instanceof ClientThrottledError)
        assert.equal(error.retryAfter, 120)
    })

    it('is null without a header, as on the credential-send 429', () => {
        const error = errorFromResponse(
            429,
            { message: 'too many' },
            new Response(null, { status: 429 })
        )
        assert.ok(error instanceof ClientThrottledError)
        assert.equal(error.retryAfter, null)
        assert.equal(new ClientThrottledError('slow down').retryAfter, null)
    })

    it('parses the HTTP-date form and rejects garbage', () => {
        const now = Date.parse('Sun, 27 Dec 2026 20:00:00 GMT')
        assert.equal(parseRetryAfterSeconds('Sun, 27 Dec 2026 20:30:00 GMT', now), 1800)
        assert.equal(parseRetryAfterSeconds('Sun, 27 Dec 2026 19:00:00 GMT', now), 0)
        assert.equal(parseRetryAfterSeconds('0', now), 0)
        assert.equal(parseRetryAfterSeconds('-5', now), null)
        assert.equal(parseRetryAfterSeconds('soon', now), null)
        assert.equal(parseRetryAfterSeconds(null, now), null)
        assert.equal(parseRetryAfterSeconds(undefined, now), null)
    })
})
