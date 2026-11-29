import { CaptchaChallengeRequired, ClientError } from '../domain/errors.js'

/** Port of reference implementation/mixins/captcha.py with an injected solver. */
export type CaptchaHandler = (details: CaptchaDetails) => string | Promise<string>

export interface CaptchaDetails {
    readonly site_key?: string | null
    readonly page_url?: string | null
    readonly challenge_type?: string | null
    readonly raw_challenge_json?: unknown
    readonly [key: string]: unknown
}

const handlers = new WeakMap<object, CaptchaHandler>()

export const setCaptchaHandler = (
    owner: object,
    handler: CaptchaHandler | null | undefined
): void => {
    if (handler) handlers.set(owner, handler)
    else handlers.delete(owner)
}

export const captchaResolve = async (
    owner: object,
    challengeDetails: CaptchaDetails = {}
): Promise<string> => {
    const handler = handlers.get(owner)
    if (!handler) {
        throw new CaptchaChallengeRequired(
            'No captcha handler is configured. Use setCaptchaHandler() to set one.',
            challengeDetails
        )
    }
    const details: CaptchaDetails = {
        site_key: challengeDetails.site_key ?? null,
        page_url: challengeDetails.page_url ?? null,
        challenge_type: challengeDetails.challenge_type ?? null,
        raw_challenge_json: challengeDetails.raw_challenge_json ?? null
    }
    try {
        const token = await handler(details)
        if (typeof token !== 'string' || token.length === 0) {
            throw new CaptchaChallengeRequired(
                'Captcha handler ran but did not return a valid token string.',
                challengeDetails
            )
        }
        return token
    } catch (error) {
        if (error instanceof CaptchaChallengeRequired) throw error
        if (error instanceof ClientError) throw error
        const message = error instanceof Error ? error.message : String(error)
        throw new CaptchaChallengeRequired(
            `Captcha handler raised an unexpected exception: ${message}`,
            challengeDetails
        )
    }
}
