import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import type {
    IGAuthResult,
    IGCaptchaChallenge,
    IGChallengeRequest,
    IGLoginLink,
    IGLoginLinkCompletion,
    IGLoginLinkCreateOptions,
    IGLoginLinkSessionInput,
    IGPasswordLoginOptions
} from '@domain/types/auth.js'
import {
    BadPassword,
    CaptchaChallengeRequired,
    ChallengeRequired,
    ChallengeSelfieCaptcha,
    ClientNeedsUpgradeError,
    InstagramError,
    RecaptchaChallengeForm,
    TwoFactorRequired
} from '@domain/errors.js'
import { buildAuthorizationHeader, generateJazoest, generateUuid } from '@shared/utils.js'
import { isRecord } from '@utils/record.js'
import { encryptPassword, type PasswordApi } from '@infra/auth/password.js'
import { INSTAGRAM_WWW_ORIGIN, INSTAGRAM_WWW_URL } from '@shared/instagram-links.js'
import { AuthFlowCoordinator } from './auth-flow-coordinator.js'
import type { CaaTwoFactorApprovalOptions, CaaTwoFactorSelection } from './auth-flow-coordinator.js'
import { LoginLinkService } from './login-link-service.js'

const BROWSER_HEADERS: Readonly<Record<string, string>> = Object.freeze({
    Origin: INSTAGRAM_WWW_ORIGIN,
    Referer: INSTAGRAM_WWW_URL,
    'Sec-Fetch-Site': 'same-site',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Dest': 'empty'
})

export interface AuthCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger: Logger
    persist(): Promise<void>
    clearPersistence(): Promise<void>
    importSettings(settings: string | Record<string, unknown>): Promise<void>
    /**
     * Optional challenge resolver, wired by `IGClient` to the signup
     * coordinator. Without it a challenge code has nowhere to be submitted
     * and `ChallengeRequired` propagates untouched.
     */
    resolveChallenge?(
        challengeUrl: string,
        fields: Record<string, unknown>
    ): Promise<Record<string, unknown>>
}

/** Application service for Instagram authentication and session lifecycle. */
export class AuthCoordinator {
    private readonly loginLinkService: LoginLinkService
    private flow?: AuthFlowCoordinator

    public constructor(private readonly deps: AuthCoordinatorDependencies) {
        this.loginLinkService = new LoginLinkService({
            logger: deps.logger,
            applyInput: (input) => this.applyLoginLinkInput(input)
        })
    }

    /**
     * Legacy test hook: the login-link store owned by `LoginLinkService`.
     * Tests expire a link by mutating its record in place.
     */
    private get loginLinks(): LoginLinkService['records'] {
        return this.loginLinkService.records
    }

    /** Shared CAA flow, kept alive so a pending second factor can be resumed. */
    private get authFlow(): AuthFlowCoordinator {
        this.flow ??= new AuthFlowCoordinator({
            api: this.deps.api,
            context: this.deps.context,
            session: this.deps.session,
            logger: this.deps.logger
        })
        return this.flow
    }

    /** Choose a second factor for the pending CAA login. */
    public selectTwoFactorMethod(method: string): Promise<CaaTwoFactorSelection> {
        return this.authFlow.caaSelectTwoFactor(method)
    }

    /** Wait for a number-matching approval started by a CAA login. */
    public awaitTwoFactorApproval(
        options: CaaTwoFactorApprovalOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.authFlow.caaWaitForTwoFactorApproval(options)
    }

    /**
     * Sign in with a password through the CAA flow first.
     *
     * The CAA attempt runs once; the legacy `accounts/login/` endpoint is
     * only used when CAA explicitly redirects to it. Login requests are
     * never retried automatically on HTTP 429 — a throttle surfaces as
     * `ClientThrottledError` unless the caller opted into
     * `loginThrottleRetry`.
     *
     * @param username - Account username or contact point.
     * @param password - Account password.
     * @param verificationCode - Second-factor or backup code, when known.
     * @param options - Second-factor channel and optional challenge/captcha handlers.
     * @returns The authenticated session.
     */
    public async login(
        username: string,
        password: string,
        verificationCode = '',
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        const { session } = this.deps
        if (session.userId && session.cookies.sessionid) {
            const existing = await this.validateStoredSession()
            if (existing) return existing
        }
        if (!username || !password) throw new InstagramError('Username and password are required')

        const clientData: Record<string, unknown> = {}
        if (verificationCode) clientData.verification_code = verificationCode
        if (options.twoFactorMethod) clientData.two_factor_method = options.twoFactorMethod

        // A captcha challenge interrupts either leg of the flow; with a
        // handler configured, retry the CAA attempt once with the token.
        let captchaRetried = false
        for (;;) {
            try {
                return await this.attemptPasswordLogin(
                    username,
                    password,
                    verificationCode,
                    options,
                    clientData
                )
            } catch (error) {
                if (
                    !captchaRetried &&
                    isCaptchaError(error) &&
                    options.captchaHandler !== undefined
                ) {
                    const token = await options.captchaHandler(captchaChallengeFrom(error))
                    if (token) {
                        captchaRetried = true
                        clientData.captcha_token = token
                        continue
                    }
                }
                throw error
            }
        }
    }

    /**
     * Sign in through the legacy `accounts/login/` endpoint directly,
     * without the CAA flow. `login()` stays the CAA-first entry point; use
     * this only when the CAA flow is unavailable for the account. A
     * challenge raised by the endpoint is still offered to
     * `options.challengeCodeHandler` when one is configured.
     *
     * @param username - Account username or contact point.
     * @param password - Account password.
     * @param verificationCode - Second-factor code, when known.
     * @param options - Optional challenge/captcha handlers.
     * @returns The authenticated session.
     */
    public async loginLegacy(
        username: string,
        password: string,
        verificationCode = '',
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        if (!username || !password) throw new InstagramError('Username and password are required')
        return this.legacyLoginWithChallenge(username, password, verificationCode, options)
    }

    /** One CAA-first password attempt; the captcha retry loop lives in `login()`. */
    private async attemptPasswordLogin(
        username: string,
        password: string,
        verificationCode: string,
        options: IGPasswordLoginOptions,
        clientData: Record<string, unknown>
    ): Promise<IGAuthResult> {
        const flow = this.authFlow
        let caaResult: Record<string, unknown> | undefined
        let caaOutcome: Record<string, unknown> | undefined
        let fallbackRequested = false
        try {
            caaResult = await flow.caaLogin(username, password, clientData)
            caaOutcome = caaOutcomeSummary(caaResult)
        } catch (error) {
            caaOutcome = caaOutcomeSummary(error)
            const data = (error as { data?: unknown }).data
            if (!this.hasCaaFallback(data)) throw error
            fallbackRequested = true
        }

        const success = caaResult ? await this.finishCaaLogin(username, caaResult) : null
        if (success) return success

        if (caaResult && !verificationCode) {
            this.throwIfTwoFactorRequired(caaResult)
        }

        if (fallbackRequested || (caaResult && this.hasCaaFallback(caaResult))) {
            return this.legacyLoginWithFallback(
                username,
                password,
                verificationCode,
                options,
                clientData,
                caaOutcome
            )
        }
        if (caaResult) {
            const reason = String(caaResult.reason ?? 'CAA login did not return a session')
            throw new InstagramError(
                reason,
                { message: reason, caa_actions: this.caaActions(caaResult) },
                undefined,
                undefined,
                { caaInitialOutcome: caaOutcome }
            )
        }
        return this.legacyLoginWithFallback(
            username,
            password,
            verificationCode,
            options,
            clientData,
            caaOutcome
        )
    }

    /**
     * Legacy login with challenge handling and, on `BadPassword` /
     * `needs_upgrade`, one CAA retry with the verification code forwarded.
     * The initial CAA outcome is retained on any error the fallback raises.
     */
    private async legacyLoginWithFallback(
        username: string,
        password: string,
        verificationCode: string,
        options: IGPasswordLoginOptions,
        clientData: Record<string, unknown>,
        caaOutcome: Record<string, unknown> | undefined
    ): Promise<IGAuthResult> {
        try {
            return await this.legacyLoginWithChallenge(
                username,
                password,
                verificationCode,
                options
            )
        } catch (error) {
            attachCaaOutcome(error, caaOutcome)
            if (error instanceof BadPassword || error instanceof ClientNeedsUpgradeError) {
                // The legacy endpoint rejected the credentials, but the CAA
                // flow uses a different password envelope: retry it once
                // with the verification code forwarded before giving up.
                let retry: Record<string, unknown> | undefined
                try {
                    retry = await this.authFlow.caaLogin(username, password, clientData)
                } catch {
                    throw error
                }
                const success = retry ? await this.finishCaaLogin(username, retry) : null
                if (success) return success
                if (retry) this.throwIfTwoFactorRequired(retry)
                throw error
            }
            throw error
        }
    }

    /** Legacy login, offering a raised challenge to the configured handler. */
    private async legacyLoginWithChallenge(
        username: string,
        password: string,
        verificationCode: string,
        options: IGPasswordLoginOptions
    ): Promise<IGAuthResult> {
        try {
            return await this.legacyLogin(username, password, verificationCode)
        } catch (error) {
            if (
                error instanceof ChallengeRequired &&
                options.challengeCodeHandler !== undefined &&
                this.deps.resolveChallenge !== undefined
            ) {
                const challengeUrl = challengeUrlFrom(error)
                if (challengeUrl) {
                    const code = await options.challengeCodeHandler(
                        challengeRequestFrom(error, username)
                    )
                    if (code) {
                        const response = await this.deps.resolveChallenge(challengeUrl, {
                            security_code: code
                        })
                        if (isRecord(response.logged_in_user)) {
                            this.applyLoginResponse(response, username)
                            await this.deps.persist()
                            return this.credentials()
                        }
                    }
                }
            }
            throw error
        }
    }

    /** Persist a successful CAA login, or `null` when no session was issued. */
    private async finishCaaLogin(
        username: string,
        caaResult: Record<string, unknown>
    ): Promise<IGAuthResult | null> {
        const { context, session } = this.deps
        if (caaResult.logged_in !== true) return null
        session.token = session.cookies.csrftoken ?? context.token
        context.token = session.token
        if (!session.username) session.username = username
        if (session.userId && session.cookies.sessionid) {
            this.deps.logger.info('login successful', { userId: session.userId, flow: 'caa' })
            await this.deps.persist()
            return this.credentials()
        }
        return null
    }

    /** Raise `TwoFactorRequired` when the CAA result carries a second factor. */
    private throwIfTwoFactorRequired(caaResult: Record<string, unknown>): void {
        const twoStepContext = caaResult.two_step_verification_context
        const twoStep = isRecord(caaResult.two_step) ? caaResult.two_step : {}
        const methods = Array.isArray(twoStep.methods) ? twoStep.methods : []
        if ((typeof twoStepContext === 'string' && twoStepContext) || methods.length > 0) {
            throw new TwoFactorRequired('Two-factor authentication code required', {
                message: 'two_factor_required',
                two_step_verification_context:
                    typeof twoStepContext === 'string' ? twoStepContext : '',
                reason: caaResult.reason ?? '',
                two_step: twoStep,
                screen: twoStep.screen ?? '',
                methods,
                number_match: twoStep.number_match ?? ''
            })
        }
    }

    /** Sign in through the legacy accounts endpoint when CAA explicitly redirects. */
    private async legacyLogin(
        username: string,
        password: string,
        verificationCode: string
    ): Promise<IGAuthResult> {
        const { api, context, session } = this.deps
        // `encryptPassword` needs the request context (uuids/authorization) that
        // the port deliberately does not expose, so adapt the port to the
        // minimal `PasswordApi` surface instead of depending on `PrivateApi`.
        const passwordApi: PasswordApi = {
            context,
            request: (endpoint, options) => api.request(endpoint, options)
        }
        const encPassword = await encryptPassword(passwordApi, password)
        const payload: Record<string, unknown> = {
            jazoest: generateJazoest(session.uuids.phoneId),
            country_codes: JSON.stringify([
                { country_code: String(context.countryCode || 1), source: ['default'] }
            ]),
            phone_id: session.uuids.phoneId,
            enc_password: encPassword,
            username,
            adid: session.uuids.advertisingId,
            guid: session.uuids.uuid,
            device_id: session.uuids.androidDeviceId,
            google_tokens: '[]',
            login_attempt_count: '0'
        }

        let response = await api.request('accounts/login/', payload, {
            login: true,
            headers: BROWSER_HEADERS
        })
        if (response.two_factor_required === true) {
            const info = isRecord(response.two_factor_info) ? response.two_factor_info : {}
            if (!verificationCode) {
                throw new TwoFactorRequired('Two-factor authentication code required', {
                    message: 'two_factor_required',
                    two_factor_info: info
                })
            }
            response = await api.request(
                'accounts/two_factor_login/',
                {
                    verification_code: verificationCode,
                    phone_id: session.uuids.phoneId,
                    _csrftoken: context.token,
                    two_factor_identifier: info.two_factor_identifier ?? info.two_factor_id ?? '',
                    username,
                    trust_this_device: '0',
                    guid: session.uuids.uuid,
                    device_id: session.uuids.androidDeviceId,
                    waterfall_id: generateUuid(),
                    verification_method: '3'
                },
                { login: true, headers: BROWSER_HEADERS }
            )
        }

        if (response.challenge) {
            throw new ChallengeRequired('challenge_required', {
                message: 'challenge_required',
                challenge: response.challenge
            })
        }
        if (response.status !== 'ok' && !response.logged_in_user) {
            throw new InstagramError(String(response.message ?? 'Login failed'), response)
        }

        this.applyLoginResponse(response, username)
        await this.deps.persist()
        return this.credentials()
    }

    /** Read CAA action markers without exposing opaque payload values. */
    private caaActions(value: unknown): string[] {
        const markers = new Set<string>()
        const visit = (node: unknown): void => {
            if (typeof node === 'string') {
                if (node.startsWith('CAA_') && node.includes(':')) markers.add(node)
            } else if (Array.isArray(node)) {
                for (const item of node) visit(item)
            } else if (isRecord(node)) {
                for (const item of Object.values(node)) visit(item)
            }
        }
        visit(value)
        return [...markers]
    }

    /** Only an explicit server redirect may use the legacy password endpoint. */
    private hasCaaFallback(value: unknown): boolean {
        return this.caaActions(value).some((marker) => marker.startsWith('CAA_LOGIN_FALLBACK:'))
    }

    public async loginBySessionId(sessionId: string): Promise<IGAuthResult> {
        if (typeof sessionId !== 'string' || sessionId.length <= 30) {
            throw new InstagramError('Invalid sessionid')
        }
        const match = /^\d+/.exec(sessionId)
        if (!match) throw new InstagramError('Invalid sessionid')

        const { api, context, session } = this.deps
        session.cookies = { sessionid: sessionId }
        session.authorizationData = {
            ds_user_id: match[0],
            sessionid: sessionId,
            should_use_header_over_cookies: true
        }
        session.userId = match[0]
        context.cookies = session.cookies
        context.userId = match[0]
        context.authorizationData = session.authorizationData
        context.authorization = buildAuthorizationHeader(session.authorizationData)

        let username: string | null = null
        try {
            const response = await api.request(`users/${match[0]}/info/`)
            const user = isRecord(response.user) ? response.user : {}
            if (user.pk !== undefined) session.userId = String(user.pk)
            username = typeof user.username === 'string' ? user.username : null
        } catch (error) {
            this.deps.logger.warn('session validation failed', { error: (error as Error).message })
        }

        session.username = username ?? undefined
        session.authorizationData = {
            ...(session.authorizationData ?? {}),
            ds_user_id: session.userId,
            sessionid: sessionId,
            should_use_header_over_cookies: true
        }
        context.userId = session.userId
        context.authorizationData = session.authorizationData
        context.authorization = buildAuthorizationHeader(session.authorizationData)
        session.cookies.ds_user_id = session.userId
        this.deps.logger.info('logged in with sessionid', { userId: session.userId })
        await this.deps.persist()
        return this.credentials()
    }

    public async logout(): Promise<void> {
        const { api, context, session } = this.deps
        try {
            await api.request(
                'accounts/logout/',
                {
                    _uuid: session.uuids.uuid,
                    _uid: session.userId ?? '0',
                    device_id: session.uuids.androidDeviceId
                },
                { signed: false }
            )
        } catch (error) {
            this.deps.logger.warn('logout request failed', { error: (error as Error).message })
        }

        session.cookies = {}
        session.userId = undefined
        session.username = undefined
        session.fbnsAuth = undefined
        // Device identity and second-factor state must not survive logout.
        session.usdidPrivateKey = undefined
        session.usdid = undefined
        session.caaAac = undefined
        session.twoStepVerificationContext = undefined
        this.clearAuthorization()
        context.cookies = session.cookies
        context.userId = undefined
        await this.deps.clearPersistence()
    }

    /**
     * Drop authorization material (header, token, mid, region hint and
     * www-claim) from the session and the request context. Stale headers
     * from a previous identity must never be sent after the authorization
     * is reset — on logout or when a stored session fails validation.
     */
    private clearAuthorization(): void {
        const { context, session } = this.deps
        session.authorization = undefined
        session.authorizationData = undefined
        session.token = ''
        session.mid = undefined
        session.igURur = undefined
        session.igWwwClaim = undefined
        context.authorization = undefined
        context.authorizationData = undefined
        context.token = ''
        context.mid = undefined
        context.igURur = undefined
        context.igWwwClaim = undefined
    }

    /**
     * Creates a login link for assisted flows (Chrome/WebView/app).
     *
     * The library does not capture cookies from a regular external browser; the
     * integrator must complete the flow by passing sessionId/cookies/settings to
     * `completeLoginLink()`.
     *
     * @param options - Link lifetime, target URL, callback URL and opaque metadata.
     * @returns The created login link.
     */
    public createLoginLink(options: IGLoginLinkCreateOptions = {}): IGLoginLink {
        return this.loginLinkService.create(options)
    }

    /**
     * Reads a login link by id.
     *
     * @param id - Login link id.
     * @returns The current link, or `null` when unknown.
     */
    public getLoginLink(id: string): IGLoginLink | null {
        return this.loginLinkService.get(id)
    }

    /**
     * Cancels a pending login link.
     *
     * @param id - Login link id.
     * @returns The cancelled link.
     */
    public cancelLoginLink(id: string): IGLoginLink {
        return this.loginLinkService.cancel(id)
    }

    /**
     * Completes a login link with a sessionId, cookies or exported settings.
     *
     * @param id - Login link id.
     * @param input - Session credentials captured by the integrator.
     * @returns The completed link and the resulting auth state.
     */
    public completeLoginLink(
        id: string,
        input: IGLoginLinkSessionInput
    ): Promise<IGLoginLinkCompletion> {
        return this.loginLinkService.complete(id, input)
    }

    public credentials(): IGAuthResult {
        const { session } = this.deps
        const sessionId = session.cookies.sessionid ?? ''
        if (!session.userId || !sessionId) {
            throw new InstagramError('Authentication required')
        }
        return { userId: session.userId, username: session.username ?? null, sessionId }
    }

    private async applyLoginLinkInput(input: IGLoginLinkSessionInput): Promise<IGAuthResult> {
        if (typeof input === 'string') return this.loginBySessionId(input)
        if (!isRecord(input)) throw new InstagramError('Invalid login link input')

        if (typeof input.sessionId === 'string' && input.sessionId.length > 0) {
            return this.loginBySessionId(input.sessionId)
        }

        const cookies = isRecord(input.cookies) ? stringRecord(input.cookies) : null
        const sessionIdFromCookies = cookies?.sessionid
        if (typeof sessionIdFromCookies === 'string' && sessionIdFromCookies.length > 0) {
            const auth = await this.loginBySessionId(sessionIdFromCookies)
            if (cookies) {
                const { session, context } = this.deps
                session.cookies = { ...session.cookies, ...cookies }
                context.cookies = session.cookies
                if (typeof cookies.csrftoken === 'string' && cookies.csrftoken) {
                    session.token = cookies.csrftoken
                    context.token = cookies.csrftoken
                }
                await this.deps.persist()
            }
            return auth
        }

        if (input.settings !== undefined) {
            await this.deps.importSettings(input.settings)
            const { session, context } = this.deps
            const sessionId = session.cookies.sessionid
            if (!sessionId) throw new InstagramError('Imported settings do not contain sessionid')
            if (!session.userId) {
                const match = /^\d+/.exec(sessionId)
                if (match) {
                    session.userId = match[0]
                    context.userId = match[0]
                }
            }
            if (session.userId) {
                session.authorizationData = {
                    ...(session.authorizationData ?? {}),
                    ds_user_id: session.userId,
                    sessionid: sessionId,
                    should_use_header_over_cookies: true
                }
                context.authorizationData = session.authorizationData
                context.authorization = buildAuthorizationHeader(session.authorizationData)
            }
            await this.deps.persist()
            return this.credentials()
        }

        throw new InstagramError(
            'Login link input requires sessionId, cookies.sessionid, or settings'
        )
    }

    private async validateStoredSession(): Promise<IGAuthResult | null> {
        const { api, session } = this.deps
        try {
            const response = await api.request(`users/${session.userId}/info/`)
            const user = isRecord(response.user) ? response.user : {}
            if (user.username) session.username = String(user.username)
            if (user.pk !== undefined) session.userId = String(user.pk)
            await this.deps.persist()
            return this.credentials()
        } catch (error) {
            // A stored session that no longer validates must not keep
            // sending its authorization headers: clear them instead of
            // only logging, so the password login below starts clean.
            this.clearAuthorization()
            this.deps.logger.warn('stored session is invalid', { error: (error as Error).message })
            return null
        }
    }

    private applyLoginResponse(response: Record<string, unknown>, fallbackUsername: string): void {
        const { context, session } = this.deps
        const user = isRecord(response.logged_in_user) ? response.logged_in_user : {}
        const userId = user.pk ?? response.userId ?? session.cookies.ds_user_id
        session.userId = userId === undefined ? session.userId : String(userId)
        session.username = typeof user.username === 'string' ? user.username : fallbackUsername
        session.token = session.cookies.csrftoken ?? context.token
        session.authorizationData = {
            ds_user_id: session.userId ?? '0',
            sessionid: session.cookies.sessionid ?? '',
            should_use_header_over_cookies: true
        }
        session.authorization = buildAuthorizationHeader(session.authorizationData)
        context.userId = session.userId
        context.token = session.token
        context.authorizationData = session.authorizationData
        context.authorization = session.authorization
        this.deps.logger.info('login successful', { userId: session.userId })
    }
}

const DANGEROUS_RECORD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

const stringRecord = (value: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const [key, entry] of Object.entries(value)) {
        if (DANGEROUS_RECORD_KEYS.has(key)) continue
        if (typeof entry === 'string') out[key] = entry
    }
    return out
}

/**
 * Sanitized summary of a CAA attempt: outcome markers only, never tokens,
 * cookies, passwords or response bodies. Used to retain the initial CAA
 * evidence on the error a later fallback raises.
 */
const caaOutcomeSummary = (value: unknown): Record<string, unknown> | undefined => {
    if (value instanceof InstagramError) {
        const summary: Record<string, unknown> = {}
        if (value.errorType) summary.error_type = value.errorType
        if (value.status !== undefined) summary.status = value.status
        return Object.keys(summary).length > 0 ? summary : undefined
    }
    if (!isRecord(value)) return undefined
    const summary: Record<string, unknown> = {}
    if (typeof value.logged_in === 'boolean') summary.logged_in = value.logged_in
    if (typeof value.reason === 'string' && value.reason) summary.reason = value.reason
    const twoStep = isRecord(value.two_step) ? value.two_step : {}
    if (typeof twoStep.screen === 'string' && twoStep.screen) summary.screen = twoStep.screen
    if (Array.isArray(twoStep.methods)) {
        summary.methods = twoStep.methods.filter(
            (method): method is string => typeof method === 'string'
        )
    }
    return Object.keys(summary).length > 0 ? summary : undefined
}

/** Retain the initial CAA outcome on a fallback error, when there is one. */
const attachCaaOutcome = (error: unknown, outcome: Record<string, unknown> | undefined): void => {
    if (error instanceof InstagramError && outcome !== undefined) {
        error.caaInitialOutcome = outcome
    }
}

/** Captcha challenges the optional captcha handler can resolve. */
const isCaptchaError = (error: unknown): boolean =>
    error instanceof CaptchaChallengeRequired ||
    error instanceof RecaptchaChallengeForm ||
    error instanceof ChallengeSelfieCaptcha

/** Challenge details handed to the captcha handler; no secrets included. */
const captchaChallengeFrom = (error: unknown): IGCaptchaChallenge => {
    const data = (error as { data?: unknown }).data
    const challenge = isRecord(data) && isRecord(data.challenge) ? data.challenge : undefined
    const type =
        error instanceof RecaptchaChallengeForm
            ? 'recaptcha'
            : error instanceof ChallengeSelfieCaptcha
              ? 'selfie_captcha'
              : undefined
    return {
        ...(type ? { type } : {}),
        ...(typeof challenge?.url === 'string' ? { challengeUrl: challenge.url } : {}),
        ...(challenge ? { challenge } : {})
    }
}

/** Challenge route carried by a `ChallengeRequired` error, if any. */
const challengeUrlFrom = (error: ChallengeRequired): string | undefined => {
    const challenge = error.data.challenge
    if (typeof challenge === 'string') return challenge
    if (isRecord(challenge) && typeof challenge.url === 'string') return challenge.url
    if (isRecord(challenge) && typeof challenge.api_path === 'string') {
        return challenge.api_path
    }
    return undefined
}

/** Challenge details handed to the challenge-code handler. */
const challengeRequestFrom = (error: ChallengeRequired, username: string): IGChallengeRequest => {
    const challenge = isRecord(error.data.challenge) ? error.data.challenge : undefined
    return {
        ...(challengeUrlFrom(error) ? { challengeUrl: challengeUrlFrom(error) } : {}),
        ...(challenge ? { challenge } : {}),
        username
    }
}
