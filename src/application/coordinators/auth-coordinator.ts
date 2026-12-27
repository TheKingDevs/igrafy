import { createHash } from 'node:crypto'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { waitPacingDelay, type RequestContext } from '@infra/http/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import type {
    IGAuthResult,
    IGCaptchaChallenge,
    IGCaptchaHandler,
    IGChallengeCodeHandler,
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
import {
    buildAuthorizationHeader,
    generateAndroidDeviceId,
    generateJazoest,
    generateUuid
} from '@shared/utils.js'
import { isRecord } from '@utils/record.js'
import { encryptPassword, type PasswordApi } from '@infra/auth/password.js'
import {
    buildUserAgent,
    IG_APP_SETTINGS,
    IG_DEFAULT_APP_VERSION,
    IG_SUPPORTED_CAPABILITIES
} from '@infra/config/constants.js'
import { AuthFlowCoordinator } from './auth-flow-coordinator.js'
import type {
    CaaTwoFactorApprovalOptions,
    CaaTwoFactorSelection,
    CaaTwoFactorSubmitResult,
    UsdidRegistrationOutcome
} from './auth-flow-coordinator.js'
import { LoginLinkService } from './login-link-service.js'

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

/** App profile accepted by `setApp`: a known version or explicit fields. */
export type IGAppProfile =
    | string
    | {
          readonly appVersion?: string
          readonly versionCode?: string
          readonly bloksVersioningId?: string
      }

/** Options for `setApp`. */
export interface SetAppOptions {
    /** Deterministic seed used to pick a known app profile. */
    readonly seed?: string
    /** Fill missing app fields from the default profile when incomplete. */
    readonly hydrateIncompleteProfile?: boolean
}

/**
 * Retry/transport tuning accepted by `setRetryConfig`. Only fields this
 * client can actually honor are applied; unknown transport names are
 * rejected instead of being silently ignored.
 */
export interface SetRetryConfigOptions {
    /** Per-request abort deadline in milliseconds; `0` disables it. */
    readonly requestTimeout?: number
    /** Retry budget for public web requests only. */
    readonly publicRequestRetriesCount?: number
    /** Retry budget for private idempotent requests only. */
    readonly privateRequestRetriesCount?: number
    /** Recorded for settings round-trips; pacing stays caller-controlled. */
    readonly publicRequestRetriesTimeout?: number
    readonly sessionRetryTotal?: number
    readonly sessionRetryBackoffFactor?: number
    readonly sessionRetryStatuses?: readonly number[]
    /** Only the built-in pinned transport exists; anything else is rejected. */
    readonly publicTransport?: string
    readonly publicTransportImpersonate?: string
    readonly privateTransport?: string
}

/** Options for `getTimelineFeed`. */
export interface TimelineFeedOptions {
    readonly reason?: 'pull_to_refresh' | 'cold_start_fetch' | 'auto_refresh' | (string & {})
    readonly maxId?: string
    readonly seenPosts?: string | readonly string[]
    readonly feedViewInfo?: string | readonly Record<string, unknown>[]
}

/** Details accepted by `captchaResolve`; extra fields are passed through. */
export interface CaptchaResolveDetails extends IGCaptchaChallenge {
    readonly siteKey?: string
    readonly pageUrl?: string
    readonly challengeType?: string
    readonly rawChallengeJson?: Readonly<Record<string, unknown>>
}

export type { UsdidRegistrationOutcome }

/**
 * Canonical `sessionid` cookie form.
 *
 * The cookie as issued separates its segments with `%3A` (the form
 * Cookie-Editor and DevTools show). Tools that URL-decode the value hand
 * over the same session with literal `:` separators instead. Both name
 * the same session; the cookie jar and the authorization data must carry
 * one form only, the issued one, or the same account persists as two
 * different sessions depending on where the value was copied from.
 * Only the segment separators are touched: any other `%` sequence in the
 * value is preserved verbatim. Idempotent.
 */
export const normalizeSessionId = (sessionId: string): string =>
    sessionId.trim().replace(/%3a|:/gi, '%3A')

/** Application service for Instagram authentication and session lifecycle. */
export class AuthCoordinator {
    private readonly loginLinkService: LoginLinkService
    private flow?: AuthFlowCoordinator
    private captchaHandler?: IGCaptchaHandler
    private timelineSeenPosts: string[] = []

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

    /** Persist session-mutating setters without blocking their sync API. */
    private persistSoon(): void {
        try {
            void this.deps.persist().catch(() => undefined)
        } catch {
            // Persistence is best-effort here; the in-memory session stands.
        }
    }

    /**
     * Shared CAA flow, kept alive so a pending second factor can be resumed.
     * This is the same instance `login()` drives and `client.authFlow`
     * exposes: state retained by a pending login (picker parameters, the
     * selected channel's submit context, the approval action) is visible
     * through every entry point, never split across instances.
     */
    public get authFlow(): AuthFlowCoordinator {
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

    /**
     * Submit the code for the second factor selected with
     * `selectTwoFactorMethod()` in the pending CAA login. Runs on the
     * same flow instance the login retained its state in; a successful
     * submission persists the session. Without a usable pending submit
     * context the result names the gate instead of emitting a request.
     */
    public async submitTwoFactorCode(code: string): Promise<CaaTwoFactorSubmitResult> {
        const result = await this.authFlow.caaSubmitSelectedTwoFactorCode(code)
        if (result.logged_in) await this.deps.persist()
        return result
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
        if (!username || !password) throw new InstagramError('Username and password are required')
        if (session.userId && session.cookies.sessionid) {
            if (session.username && !sameUsername(session.username, username)) {
                // A different account must never inherit the previous
                // identity's cookies, user id or IG-U-* header state.
                this.clearIdentity()
            } else {
                const existing = await this.validateStoredSession()
                if (existing && (!existing.username || sameUsername(existing.username, username))) {
                    return existing
                }
                if (existing) this.clearIdentity()
            }
        } else if (session.userId || session.cookies.sessionid) {
            this.clearIdentity()
        }

        const clientData: Record<string, unknown> = {}
        if (verificationCode) clientData.verification_code = verificationCode
        if (options.twoFactorMethod) clientData.two_factor_method = options.twoFactorMethod

        // A captcha challenge interrupts either leg of the flow; with a
        // handler configured, retry the CAA attempt once with the token.
        const captchaHandler = options.captchaHandler ?? this.captchaHandler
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
                if (!captchaRetried && isCaptchaError(error) && captchaHandler !== undefined) {
                    const token = await captchaHandler(captchaChallengeFrom(error))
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
        const { session } = this.deps
        if (
            (session.userId || session.cookies.sessionid) &&
            session.username &&
            !sameUsername(session.username, username)
        ) {
            this.clearIdentity()
        }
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
            // A preflight exception (for example device registration over
            // HTTP) still carries its sanitized outcome into the summary.
            const usdid = sanitizeUsdidOutcome(flow.lastUsdidRegistrationOutcome())
            const stage = flow.lastCaaPreflightStage()
            const caaStage = flow.lastCaaStage()
            if (usdid || stage || caaStage) {
                caaOutcome = {
                    ...(caaOutcome ?? {}),
                    ...(stage ? { preflight_stage: stage } : {}),
                    ...(caaStage ? { caa_stage: caaStage } : {}),
                    ...flow.caaDiagnosticFlags(),
                    ...(usdid ? { usdid } : {})
                }
            }
            const data = (error as { data?: unknown }).data
            if (!this.hasCaaFallback(data)) {
                attachCaaOutcome(error, caaOutcome)
                throw error
            }
            fallbackRequested = true
        }

        // Sanitized profile actually presented on the wire, so an
        // out-of-date rejection can be told apart from a stale persisted
        // profile without capturing headers or bodies.
        const { appVersion, versionCode } = this.deps.session.deviceSettings
        caaOutcome = {
            ...(caaOutcome ?? {}),
            ...(/^[0-9.]{1,32}$/.test(appVersion) ? { app_version: appVersion } : {}),
            ...(/^[0-9]{1,16}$/.test(versionCode) ? { version_code: versionCode } : {})
        }

        const success = caaResult ? await this.finishCaaLogin(username, caaResult) : null
        if (success) return success

        if (caaResult && !verificationCode) {
            this.throwIfTwoFactorRequired(caaResult, caaOutcome)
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
            // Name the leg that produced the final error so a legacy
            // rejection is never read as a CAA rejection (or vice versa).
            attachCaaOutcome(error, { ...(caaOutcome ?? {}), final_leg: 'legacy' })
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
                if (retry) this.throwIfTwoFactorRequired(retry, caaOutcome)
                // The retry also issued no session: retain its sanitized
                // send shape beside the initial one before rethrowing the
                // legacy error, so both legs are attributable.
                const retrySend = retry ? caaSendSummary(retry.result) : undefined
                attachCaaOutcome(error, {
                    ...(caaOutcome ?? {}),
                    final_leg: 'legacy',
                    ...(retrySend ? { retry_send: retrySend } : {})
                })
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
        // Extractable session material beats any fallback marker the
        // same payload may reference: an authorization header is a
        // complete session even when no sessionid cookie was issued.
        if (session.userId && (session.cookies.sessionid || session.authorization)) {
            this.deps.logger.info('login successful', { userId: session.userId, flow: 'caa' })
            await this.deps.persist()
            return this.credentials()
        }
        return null
    }

    /**
     * Raise `TwoFactorRequired` when the CAA result carries a second
     * factor. A navigation step rejected with a bare 404 after the
     * credentials request asked for a second factor still counts: the
     * error names the step and carries only sanitized markers (methods,
     * screen, HTTP status, context presence) in its diagnostic outcome.
     */
    private throwIfTwoFactorRequired(
        caaResult: Record<string, unknown>,
        caaOutcome?: Record<string, unknown>
    ): void {
        const twoStepContext = caaResult.two_step_verification_context
        const twoStep = isRecord(caaResult.two_step) ? caaResult.two_step : {}
        const methods = Array.isArray(twoStep.methods)
            ? twoStep.methods.filter(
                  (method): method is string =>
                      method === 'EMAIL' || method === 'SMS' || method === 'AFAD'
              )
            : []
        const required =
            twoStep.required === true ||
            (typeof twoStepContext === 'string' && twoStepContext) ||
            methods.length > 0
        if (required) {
            throw new TwoFactorRequired(
                'Two-factor authentication code required',
                {
                    message: 'two_factor_required',
                    two_step_verification_context:
                        typeof twoStepContext === 'string' ? twoStepContext : '',
                    reason: caaResult.reason ?? '',
                    two_step: twoStep,
                    screen: twoStep.screen ?? '',
                    methods,
                    number_match: twoStep.number_match ?? '',
                    ...(typeof twoStep.step === 'string' ? { step: twoStep.step } : {}),
                    ...(typeof twoStep.http_status === 'number'
                        ? { http_status: twoStep.http_status }
                        : {}),
                    ...(typeof twoStep.context_present === 'boolean'
                        ? { context_present: twoStep.context_present }
                        : {}),
                    ...(typeof twoStep.gate === 'string' ? { gate: twoStep.gate } : {}),
                    ...(isRecord(twoStep.presence) ? { presence: twoStep.presence } : {}),
                    ...(isRecord(twoStep.approval_poll)
                        ? { approval_poll: twoStep.approval_poll }
                        : {})
                },
                undefined,
                undefined,
                { caaInitialOutcome: caaOutcome }
            )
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

        let response = await api.request('accounts/login/', payload, { login: true })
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
                { login: true }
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

    /** Sanitized device-registration outcome of the last CAA preflight. */
    public lastUsdidRegistrationOutcome(): UsdidRegistrationOutcome | undefined {
        return this.flow?.lastUsdidRegistrationOutcome()
    }

    /**
     * Current `Authorization` header value, rebuilt from the stored
     * authorization data when needed. Empty when not authenticated.
     * Sensitive: never log the return value.
     */
    public authorization(): string {
        const { context, session } = this.deps
        if (session.authorization) return session.authorization
        if (context.authorization) return context.authorization
        const data = session.authorizationData ?? context.authorizationData
        return data ? buildAuthorizationHeader(data) : ''
    }

    /** Copy of the current cookie jar. Sensitive: never log the result. */
    public cookieDict(): Record<string, string> {
        return { ...this.deps.session.cookies, ...this.deps.context.cookies }
    }

    /** CSRF token currently attached to private requests. */
    public token(): string {
        return this.deps.context.token || this.deps.session.token || ''
    }

    /** Rank token (`{userId}_{uuid}`) used by search/feed ranking params. */
    public rankToken(): string {
        const userId = this.deps.session.userId ?? this.deps.context.userId ?? '0'
        return `${userId}_${this.deps.session.uuids.uuid}`
    }

    /** Device identity subset (manufacturer/model/Android version). */
    public device(): {
        manufacturer: string
        model: string
        androidVersion: number
        androidRelease: string
    } {
        const device = this.deps.session.deviceSettings
        return {
            manufacturer: device.manufacturer,
            model: device.model,
            androidVersion: device.androidVersion,
            androidRelease: device.androidRelease
        }
    }

    /**
     * Serializable settings snapshot (session plus request-context fields),
     * in the same shape `importSettings`/`setSettings` accept. Contains
     * session credentials: store it like a password.
     */
    public getSettings(): Record<string, unknown> {
        const { context, session } = this.deps
        const snapshot = JSON.parse(JSON.stringify(session)) as Record<string, unknown>
        // Ephemeral login-attempt state is never exported or persisted.
        delete snapshot.caaAac
        delete snapshot.caa_aac
        delete snapshot.caaWaterfallId
        delete snapshot.caa_waterfall_id
        snapshot.country = context.country
        snapshot.countryCode = context.countryCode
        snapshot.locale = context.locale
        snapshot.timezoneOffset = context.timezoneOffset
        if (context.timezoneName !== undefined) snapshot.timezoneName = context.timezoneName
        if (context.pushDisabled !== undefined) snapshot.pushDisabled = context.pushDisabled
        if (context.publicUserAgent !== undefined) {
            snapshot.publicUserAgent = context.publicUserAgent
        }
        if (context.publicGraphqlUserAgent !== undefined) {
            snapshot.publicGraphqlUserAgent = context.publicGraphqlUserAgent
        }
        snapshot.requestTimeout = context.requestTimeout
        snapshot.retries = context.retries
        return snapshot
    }

    /** Replace the current settings from an object or JSON string. */
    public async setSettings(settings: string | Record<string, unknown>): Promise<boolean> {
        await this.deps.importSettings(settings)
        const data = typeof settings === 'string' ? undefined : settings
        if (data) {
            this.applyContextSettings(data)
            await this.deps.persist()
        }
        return true
    }

    /** Load settings from a JSON file previously written by `dumpSettings`. */
    public async loadSettings(path: string): Promise<Record<string, unknown>> {
        const text = await readFile(path, 'utf8')
        let parsed: unknown
        try {
            parsed = JSON.parse(text) as unknown
        } catch (error) {
            throw new InstagramError('Invalid settings JSON', {
                message: (error as Error).message
            })
        }
        if (!isRecord(parsed)) throw new InstagramError('Invalid settings JSON')
        await this.setSettings(parsed)
        return this.getSettings()
    }

    /**
     * Write `getSettings()` to a JSON file with owner-only permissions
     * (0600), since the snapshot contains session credentials.
     */
    public async dumpSettings(path: string): Promise<boolean> {
        await writeFile(path, `${JSON.stringify(this.getSettings(), null, 4)}\n`, { mode: 0o600 })
        await chmod(path, 0o600).catch(() => undefined)
        return true
    }

    /** Mirror context-only settings fields that session import does not own. */
    private applyContextSettings(data: Record<string, unknown>): void {
        const { context, session } = this.deps
        const record = session as Record<string, unknown>
        if (typeof data.timezoneName === 'string') {
            context.timezoneName = data.timezoneName
            record.timezoneName = data.timezoneName
        }
        if (typeof data.pushDisabled === 'boolean') {
            context.pushDisabled = data.pushDisabled
            record.pushDisabled = data.pushDisabled
        }
        if (typeof data.publicUserAgent === 'string') {
            context.publicUserAgent = data.publicUserAgent
            record.publicUserAgent = data.publicUserAgent
        }
        if (typeof data.publicGraphqlUserAgent === 'string') {
            context.publicGraphqlUserAgent = data.publicGraphqlUserAgent
            record.publicGraphqlUserAgent = data.publicGraphqlUserAgent
        }
        if (typeof data.requestTimeout === 'number') context.requestTimeout = data.requestTimeout
        if (typeof data.retries === 'number') context.retries = data.retries
    }

    /**
     * Re-authenticate with the stored identity. A still-valid stored session
     * is returned as-is; otherwise the password must be supplied again —
     * passwords are never persisted, so there is nothing to replay silently.
     */
    public async relogin(
        password?: string,
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        const { session } = this.deps
        if (session.userId && session.cookies.sessionid) {
            const existing = await this.validateStoredSession()
            if (existing) return existing
        }
        const username = session.username ?? ''
        if (!username || !password) {
            throw new InstagramError(
                'relogin requires the account password: the stored session is no longer valid and passwords are not persisted'
            )
        }
        return this.login(username, password, '', options)
    }

    /** Sync the launcher configuration (`launcher/sync/`). */
    public syncLauncher(login = false): Promise<Record<string, unknown>> {
        const { api, context, session } = this.deps
        const data: Record<string, unknown> = {
            id: session.uuids.uuid,
            server_config_retrieval: '1'
        }
        if (!login) {
            data._uid = session.userId ?? context.userId ?? '0'
            data._uuid = session.uuids.uuid
            data._csrftoken = this.token()
        }
        return api.request('launcher/sync/', data, { login })
    }

    /** Ask for contact-point prefill candidates (`accounts/contact_point_prefill/`). */
    public setContactPointPrefill(usage = 'prefill'): Promise<Record<string, unknown>> {
        const { api, session } = this.deps
        return api.request(
            'accounts/contact_point_prefill/',
            { phone_id: session.uuids.phoneId, usage },
            { login: true }
        )
    }

    /**
     * Post-login warm-up the Android app performs: reels tray, then the
     * timeline feed. Returns `true` only when both calls succeed.
     *
     * A random post-login pacing delay (`postLoginDelayRange`, falling
     * back to `delayRange`) runs before the warm-up. When the warm-up
     * raises a challenge and `options.challengeCodeHandler` is configured,
     * the handler's code is submitted once and the warm-up is retried;
     * without a handler (or when it declines) the challenge propagates.
     * No challenge code is ever fabricated.
     */
    public async loginFlow(
        options: { readonly challengeCodeHandler?: IGChallengeCodeHandler } = {}
    ): Promise<boolean> {
        await waitPacingDelay(
            this.deps.context,
            this.deps.context.postLoginDelayRange ?? this.deps.context.delayRange
        )
        try {
            return await this.loginFlowOnce()
        } catch (error) {
            if (
                error instanceof ChallengeRequired &&
                options.challengeCodeHandler !== undefined &&
                this.deps.resolveChallenge !== undefined
            ) {
                const challengeUrl = challengeUrlFrom(error)
                if (challengeUrl) {
                    const code = await options.challengeCodeHandler(
                        challengeRequestFrom(error, this.deps.session.username ?? '')
                    )
                    if (code) {
                        const response = await this.deps.resolveChallenge(challengeUrl, {
                            security_code: code
                        })
                        if (isRecord(response.logged_in_user)) {
                            this.applyLoginResponse(response, this.deps.session.username ?? '')
                        }
                        await this.deps.persist()
                        return this.loginFlowOnce()
                    }
                }
            }
            throw error
        }
    }

    private async loginFlowOnce(): Promise<boolean> {
        const { api, context, session } = this.deps
        const tray = await api.request('feed/reels_tray/', {
            supported_capabilities_new: IG_SUPPORTED_CAPABILITIES,
            reason: 'cold_start',
            timezone_offset: String(context.timezoneOffset),
            tray_session_id: session.uuids.traySessionId,
            request_id: session.uuids.requestId,
            page_size: 50,
            reel_tray_impressions: {},
            _uuid: session.uuids.uuid
        })
        const timeline = await this.getTimelineFeed({ reason: 'cold_start_fetch' })
        return tray.status === 'ok' && timeline.status === 'ok'
    }

    /**
     * Fetch the home timeline feed (`feed/timeline/`). The payload is sent
     * as a raw JSON body, matching the Android client. When paginating with
     * `maxId` and no explicit `seenPosts`, ids remembered from earlier
     * responses in this process are reused.
     */
    public async getTimelineFeed(
        options: TimelineFeedOptions = {}
    ): Promise<Record<string, unknown>> {
        const { api, context, session } = this.deps
        const reason = options.reason ?? 'pull_to_refresh'
        const nowMs = String(Date.now())
        const seenPosts =
            options.seenPosts ?? (options.maxId ? [...this.timelineSeenPosts] : undefined)
        const seenValue =
            typeof seenPosts === 'string' ? seenPosts : (seenPosts ?? []).filter(Boolean).join(',')
        const feedViewInfo =
            options.feedViewInfo === undefined
                ? seenValue
                    ? JSON.stringify(
                          seenValue.split(',').map((mediaId) => ({
                              media_id: mediaId,
                              version: 24,
                              media_pct: 1.0,
                              time_info: { '10': 1, '25': 1, '50': 1, '75': 1 },
                              latest_timestamp: Date.now()
                          }))
                      )
                    : '[]'
                : typeof options.feedViewInfo === 'string'
                  ? options.feedViewInfo
                  : JSON.stringify(options.feedViewInfo)
        const data: Record<string, unknown> = {
            app_start_time: nowMs,
            has_camera_permission: '1',
            feed_view_info: feedViewInfo,
            client_recorded_request_time_ms: nowMs,
            client_seen_store_media_list: '',
            client_view_state_media_list: '[]',
            device_timezone_name: context.timezoneName ?? '',
            feed_reshare_info: '',
            phone_id: session.uuids.phoneId,
            reason,
            battery_level: 100,
            timezone_offset: String(context.timezoneOffset),
            device_id: session.uuids.uuid,
            include_attribution_ui_data: 'true',
            push_disabled: context.pushDisabled ? 'true' : 'false',
            request_id: session.uuids.requestId,
            request_build_time: nowMs,
            _uuid: session.uuids.uuid,
            is_charging: 0,
            is_dark_mode: 1,
            will_sound_on: 0,
            session_id: session.uuids.clientSessionId,
            session_level_signals: JSON.stringify({
                time_since_current_surface_session_start: 0,
                time_since_fg_session_start: 0,
                time_since_last_background: 0,
                num_ad_seen_current_surface_current_session: 0,
                app_entry: 'normal',
                last_surfaces_visited_current_session: [],
                video_play_count: 0,
                video_pause_count: 0,
                video_dwell_time_sum: 0,
                video_dwell_time_max: 0,
                video_view_count: 0,
                video_intentional_audio_on: 0,
                video_intentional_audio_off: 0,
                video_audio_on_count: 0,
                feed_to_reels_iv_entry: 0,
                time_since_last_ad_click: -1,
                time_since_last_ad_like: -1,
                time_since_last_organic_like: -1,
                time_since_last_like: -1,
                time_since_last_organic_business_profile_visit: -1,
                time_since_last_ad_imp: -1,
                time_since_last_search: -1,
                time_since_last_organic_engagement_event: -1,
                time_since_last_ad_profile_visit: -1,
                time_since_last_ad_cta: -1,
                time_since_last_ad_caption_more_click: -1,
                time_since_last_ad_comment_button: -1
            }),
            bloks_versioning_id: session.deviceSettings.bloksVersioningId,
            is_pull_to_refresh:
                reason === 'pull_to_refresh' || reason === 'auto_refresh' ? '1' : '0'
        }
        if (options.maxId) {
            data.max_id = options.maxId
            data.reason = 'pagination'
            data.organic_realtime_information = '[]'
            data.pagination_source = 'feed_recs'
            data.triggered_by_visible_spinner = 'false'
        }
        if (seenValue) data.seen_posts = seenValue
        const result = await api.request('feed/timeline/', {
            body: JSON.stringify(data),
            method: 'POST',
            signed: false,
            headers: {
                'X-Ads-Opt-Out': '0',
                'X-DEVICE-ID': session.uuids.uuid,
                'X-CM-Bandwidth-KBPS': '-1.000',
                'X-CM-Latency': '1',
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
            }
        })
        this.rememberTimelineSeenPosts(result)
        return result
    }

    /** Remember media ids from a timeline response for the next page. */
    private rememberTimelineSeenPosts(response: Record<string, unknown>): void {
        const items = Array.isArray(response.feed_items)
            ? response.feed_items
            : Array.isArray(response.items)
              ? response.items
              : []
        const known = new Set(this.timelineSeenPosts)
        for (const item of items) {
            if (!isRecord(item)) continue
            const media = isRecord(item.media) ? item.media : item
            const id = media.id ?? media.pk
            if (typeof id === 'string' && id && !known.has(id)) {
                known.add(id)
                this.timelineSeenPosts.push(id)
            }
        }
        this.timelineSeenPosts = this.timelineSeenPosts.slice(-200)
    }

    /**
     * Apply an app profile (version, version code, Bloks versioning id) to
     * the device settings and rebuild the user agent. With no argument the
     * current version is re-applied when known, otherwise the default
     * profile is used; `seed` picks a known profile deterministically.
     */
    public setApp(app?: IGAppProfile, options: SetAppOptions = {}): boolean {
        const profiles = Object.values(IG_APP_SETTINGS)
        let chosen: { appVersion: string; versionCode: string; bloksVersioningId: string }
        if (typeof app === 'string') {
            const matched = (IG_APP_SETTINGS as Record<string, typeof chosen>)[app]
            if (!matched) throw new InstagramError(`Unknown app_version: ${app}`)
            chosen = matched
        } else if (app && typeof app === 'object') {
            const current = this.deps.session.deviceSettings
            const appVersion = app.appVersion ?? current.appVersion
            const known = (IG_APP_SETTINGS as Record<string, typeof chosen>)[appVersion]
            const versionChanged = appVersion !== current.appVersion
            chosen = {
                appVersion,
                // A changed version brings its coherent pair when known;
                // an unknown version clears the pair rather than keeping
                // values minted for a different app version.
                versionCode:
                    app.versionCode ??
                    (versionChanged ? (known?.versionCode ?? '') : current.versionCode),
                bloksVersioningId:
                    app.bloksVersioningId ??
                    (versionChanged ? (known?.bloksVersioningId ?? '') : current.bloksVersioningId)
            }
        } else if (options.seed) {
            const digest = createHash('sha256').update(options.seed).digest('hex')
            chosen = profiles[Number(BigInt(`0x${digest}`) % BigInt(profiles.length))]
        } else {
            const currentVersion = this.deps.session.deviceSettings.appVersion
            const matched = (IG_APP_SETTINGS as Record<string, typeof chosen>)[currentVersion]
            const incomplete = !(
                this.deps.session.deviceSettings.appVersion &&
                this.deps.session.deviceSettings.versionCode &&
                this.deps.session.deviceSettings.bloksVersioningId
            )
            chosen =
                matched && !(options.hydrateIncompleteProfile && incomplete)
                    ? matched
                    : IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION]
        }
        const { context, session } = this.deps
        session.deviceSettings = { ...session.deviceSettings, ...chosen }
        context.device = session.deviceSettings
        const userAgent = buildUserAgent(session.deviceSettings, context.locale)
        context.userAgent = userAgent
        session.userAgent = userAgent
        this.persistSoon()
        return true
    }

    /**
     * Set the private-API user agent. An empty value rebuilds it from the
     * device settings and locale. `reset` also regenerates every device
     * identifier, like a fresh install.
     */
    public setUserAgent(userAgent = '', reset = false): boolean {
        const { context, session } = this.deps
        const value = userAgent || buildUserAgent(session.deviceSettings, context.locale)
        context.userAgent = value
        session.userAgent = value
        if (reset) {
            session.uuids = {
                phoneId: generateUuid(),
                uuid: generateUuid(),
                clientSessionId: `UFS-${generateUuid()}-1`,
                advertisingId: generateUuid(),
                androidDeviceId: generateAndroidDeviceId(),
                requestId: generateUuid(),
                traySessionId: `UFS-${generateUuid()}-1`
            }
            context.uuids = session.uuids
            // The device identity was registered for the old phone id.
            this.clearUsdidIdentity()
        }
        this.persistSoon()
        return true
    }

    /**
     * Apply retry/transport tuning. Request timeout and the retry budget
     * take effect immediately; the remaining counters are recorded on the
     * session for settings round-trips. Transport names other than the
     * built-in pinned transport are rejected rather than ignored.
     */
    public setRetryConfig(options: SetRetryConfigOptions = {}): boolean {
        for (const transport of [options.publicTransport, options.privateTransport]) {
            if (transport !== undefined && transport !== 'pinned') {
                throw new InstagramError(
                    `Unsupported transport '${transport}': this client only ships the pinned transport; inject a custom fetchImpl for other transports`
                )
            }
        }
        if (options.publicTransportImpersonate !== undefined) {
            throw new InstagramError(
                'TLS impersonation is not supported by the pinned transport; inject a custom fetchImpl instead'
            )
        }
        const { context, session } = this.deps
        const record = session as Record<string, unknown>
        if (options.requestTimeout !== undefined) {
            if (!Number.isFinite(options.requestTimeout) || options.requestTimeout < 0) {
                throw new TypeError('requestTimeout must be a non-negative number of milliseconds')
            }
            context.requestTimeout = options.requestTimeout
            record.requestTimeout = options.requestTimeout
        }
        if (options.publicRequestRetriesCount !== undefined) {
            if (
                !Number.isInteger(options.publicRequestRetriesCount) ||
                options.publicRequestRetriesCount < 0 ||
                options.publicRequestRetriesCount > 10
            ) {
                throw new TypeError('publicRequestRetriesCount must be an integer between 0 and 10')
            }
            context.publicRetries = options.publicRequestRetriesCount
            record.publicRetries = options.publicRequestRetriesCount
        }
        if (options.privateRequestRetriesCount !== undefined) {
            if (
                !Number.isInteger(options.privateRequestRetriesCount) ||
                options.privateRequestRetriesCount < 0 ||
                options.privateRequestRetriesCount > 10
            ) {
                throw new TypeError(
                    'privateRequestRetriesCount must be an integer between 0 and 10'
                )
            }
            context.retries = options.privateRequestRetriesCount
            record.retries = options.privateRequestRetriesCount
        }
        if (options.publicRequestRetriesTimeout !== undefined) {
            record.publicRequestRetriesTimeout = options.publicRequestRetriesTimeout
        }
        if (
            options.sessionRetryTotal !== undefined ||
            options.sessionRetryBackoffFactor !== undefined ||
            options.sessionRetryStatuses !== undefined
        ) {
            if (
                options.sessionRetryTotal !== undefined &&
                (!Number.isInteger(options.sessionRetryTotal) || options.sessionRetryTotal < 0)
            ) {
                throw new TypeError('sessionRetryTotal must be a non-negative integer')
            }
            if (
                options.sessionRetryBackoffFactor !== undefined &&
                (!Number.isFinite(options.sessionRetryBackoffFactor) ||
                    options.sessionRetryBackoffFactor < 0)
            ) {
                throw new TypeError('sessionRetryBackoffFactor must be a non-negative number')
            }
            if (
                options.sessionRetryStatuses !== undefined &&
                options.sessionRetryStatuses.some(
                    (status) => !Number.isInteger(status) || status < 100 || status > 599
                )
            ) {
                throw new TypeError('sessionRetryStatuses must contain HTTP status codes')
            }
            // Honored by the private transport, not just recorded: total
            // caps the private budget, statuses replace the retryable set
            // and the backoff factor scales the base delay. The public
            // budget is a separate knob and is never conflated with these.
            context.sessionRetry = {
                ...context.sessionRetry,
                ...(options.sessionRetryTotal !== undefined
                    ? { total: options.sessionRetryTotal }
                    : {}),
                ...(options.sessionRetryBackoffFactor !== undefined
                    ? { backoffFactor: options.sessionRetryBackoffFactor }
                    : {}),
                ...(options.sessionRetryStatuses !== undefined
                    ? { statuses: [...options.sessionRetryStatuses] }
                    : {})
            }
            if (options.sessionRetryTotal !== undefined) {
                record.sessionRetryTotal = options.sessionRetryTotal
            }
            if (options.sessionRetryBackoffFactor !== undefined) {
                record.sessionRetryBackoffFactor = options.sessionRetryBackoffFactor
            }
            if (options.sessionRetryStatuses !== undefined) {
                record.sessionRetryStatuses = [...options.sessionRetryStatuses]
            }
        }
        this.persistSoon()
        return true
    }

    /**
     * TLS verification is always on for the built-in pinned transport and
     * cannot be weakened through this setter: `true` confirms the default,
     * anything else is rejected with a clear error. A custom `fetchImpl`
     * owns its own TLS configuration (agent/dispatcher) — configure
     * verification there, explicitly, at injection time.
     */
    public setTlsVerify(verify: boolean | string): boolean {
        if (verify === true) return true
        throw new InstagramError(
            'TLS verification cannot be disabled or redirected on the pinned transport; inject a custom fetchImpl with its own TLS configuration if you really need different verification'
        )
    }

    /** Set the numeric country code mirrored into settings and context. */
    public setCountryCode(countryCode = 1): boolean {
        if (!Number.isInteger(countryCode) || countryCode <= 0) {
            throw new TypeError('countryCode must be a positive integer')
        }
        this.deps.context.countryCode = countryCode
        ;(this.deps.session as Record<string, unknown>).countryCode = countryCode
        this.persistSoon()
        return true
    }

    /** Set the IANA timezone name reported to the API. */
    public setTimezoneName(timezoneName = ''): boolean {
        this.deps.context.timezoneName = timezoneName
        ;(this.deps.session as Record<string, unknown>).timezoneName = timezoneName
        this.persistSoon()
        return true
    }

    /** Report push notifications as disabled (or re-enable reporting). */
    public setPushDisabled(disabled = true): boolean {
        this.deps.context.pushDisabled = disabled
        ;(this.deps.session as Record<string, unknown>).pushDisabled = disabled
        this.persistSoon()
        return true
    }

    /** Set the `IG-U-RUR` region hint mirrored into session and context. */
    public setIgURur(value: string): boolean {
        let clean = value
        while (clean.startsWith('"')) clean = clean.slice(1)
        while (clean.endsWith('"')) clean = clean.slice(0, -1)
        this.deps.context.igURur = clean
        this.deps.session.igURur = clean
        this.persistSoon()
        return true
    }

    /** Set the `X-IG-WWW-Claim` value mirrored into session and context. */
    public setIgWwwClaim(value: string): boolean {
        this.deps.context.igWwwClaim = value
        this.deps.session.igWwwClaim = value
        this.persistSoon()
        return true
    }

    /**
     * Install (or clear, with `null`) the default captcha handler used by
     * password login when no per-call handler is supplied.
     */
    public setCaptchaHandler(handler: IGCaptchaHandler | null): void {
        this.captchaHandler = handler ?? undefined
    }

    /**
     * Resolve a captcha challenge through the configured handler.
     *
     * @returns The solution token.
     * @throws CaptchaChallengeRequired when no handler is configured, the
     * handler returns no token, or the handler itself fails.
     */
    public async captchaResolve(details: CaptchaResolveDetails = {}): Promise<string> {
        if (!this.captchaHandler) {
            throw new CaptchaChallengeRequired(
                'No captcha handler is configured. Use setCaptchaHandler() to set one.',
                { ...details }
            )
        }
        let token: string | null | undefined
        try {
            token = await this.captchaHandler({
                ...((details.type ?? details.challengeType)
                    ? { type: details.type ?? details.challengeType }
                    : {}),
                ...(details.challengeUrl ? { challengeUrl: details.challengeUrl } : {}),
                challenge: {
                    ...(details.challenge ?? {}),
                    ...(details.siteKey ? { sitekey: details.siteKey } : {}),
                    ...(details.pageUrl ? { page_url: details.pageUrl } : {}),
                    ...(details.rawChallengeJson
                        ? { raw_challenge_json: details.rawChallengeJson }
                        : {})
                }
            })
        } catch (error) {
            if (error instanceof CaptchaChallengeRequired) throw error
            throw new CaptchaChallengeRequired(
                `Captcha handler raised an unexpected exception: ${(error as Error).message}`,
                { ...details }
            )
        }
        if (typeof token !== 'string' || !token) {
            throw new CaptchaChallengeRequired(
                'Captcha handler ran but did not return a valid token string.',
                { ...details }
            )
        }
        return token
    }

    public async loginBySessionId(rawSessionId: string): Promise<IGAuthResult> {
        if (typeof rawSessionId !== 'string' || rawSessionId.trim().length <= 30) {
            throw new InstagramError('Invalid sessionid')
        }
        const sessionId = normalizeSessionId(rawSessionId)
        const match = /^\d+/.exec(sessionId)
        if (!match) throw new InstagramError('Invalid sessionid')

        const { api, context, session } = this.deps
        this.clearIdentity()
        session.cookies = { sessionid: sessionId, ds_user_id: match[0] }
        session.cookieScopes = {}
        context.cookieScopes = session.cookieScopes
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
        const { api, session } = this.deps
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

        this.clearIdentity()
        // Device identity and second-factor state must not survive logout.
        this.clearUsdidIdentity()
        session.attestationChallengeNonce = undefined
        session.attestationKeyNonce = undefined
        session.twoStepVerificationContext = undefined
        await this.deps.clearPersistence()
    }

    /**
     * Drop every trace of the current account identity: cookies and their
     * scopes, user id/username, authorization, token, mid, region hint and
     * www-claim (the state behind the `IG-U-*` headers). Device identity
     * is kept; it belongs to the device, not the account.
     */
    private clearIdentity(): void {
        const { context, session } = this.deps
        session.cookies = {}
        session.cookieScopes = {}
        session.userId = undefined
        session.username = undefined
        session.fbnsAuth = undefined
        session.twoStepVerificationContext = undefined
        this.clearAuthorization()
        context.cookies = session.cookies
        context.cookieScopes = session.cookieScopes
        context.userId = undefined
        this.flow?.clearEphemeralState()
    }

    /** Drop the registered device identity and its signed header. */
    private clearUsdidIdentity(): void {
        const { context, session } = this.deps
        session.usdidPrivateKey = undefined
        session.usdid = undefined
        session.usdidKid = undefined
        session.usdidRegistered = undefined
        session.usdidHeader = undefined
        session.usdidHeaderExpiresAt = undefined
        context.usdidHeader = undefined
        context.usdidHeaderExpiresAt = undefined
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
            const rawSessionId = session.cookies.sessionid
            if (!rawSessionId)
                throw new InstagramError('Imported settings do not contain sessionid')
            const sessionId = normalizeSessionId(rawSessionId)
            session.cookies.sessionid = sessionId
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
            // sending its cookies or identity headers: discard the whole
            // identity so the password login below starts clean.
            this.clearIdentity()
            this.deps.logger.warn('stored session is invalid', { error: (error as Error).message })
            return null
        }
    }

    private applyLoginResponse(response: Record<string, unknown>, fallbackUsername: string): void {
        const { context, session } = this.deps
        const user = isRecord(response.logged_in_user) ? response.logged_in_user : {}
        const userId = user.pk ?? response.userId ?? session.cookies.ds_user_id
        if (userId !== undefined && session.userId && String(userId) !== session.userId) {
            session.mid = undefined
            session.igURur = undefined
            session.igWwwClaim = undefined
            context.mid = undefined
            context.igURur = undefined
            context.igWwwClaim = undefined
        }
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

const normalizeUsername = (value: string): string => value.trim().replace(/^@/, '').toLowerCase()

const sameUsername = (left: string, right: string): boolean =>
    normalizeUsername(left) === normalizeUsername(right)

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
/**
 * Rebuild the approval-wait diagnostic from allow-listed scalars only:
 * closed outcome/step/action kind, counts and presence booleans. Any
 * endpoint, parameter or context value injected into the object is
 * dropped instead of riding along into the error.
 */
const sanitizeApprovalPoll = (value: unknown): Record<string, unknown> | undefined => {
    if (!isRecord(value)) return undefined
    const out: Record<string, unknown> = {}
    if (
        value.outcome === 'pending' ||
        value.outcome === 'approved' ||
        value.outcome === 'denied' ||
        value.outcome === 'expired' ||
        value.outcome === 'challenge' ||
        value.outcome === 'screen_changed' ||
        value.outcome === 'poll_action_missing' ||
        value.outcome === 'poll_action_ambiguous' ||
        value.outcome === 'timeout' ||
        value.outcome === 'rejected'
    ) {
        out.outcome = value.outcome
    }
    if (value.step === 'approve_from_another_device' || value.step === 'approve_poll') {
        out.step = value.step
    }
    for (const key of ['polls', 'candidate_count', 'async_action_count'] as const) {
        if (typeof value[key] === 'number' && Number.isFinite(value[key])) {
            out[key] = value[key]
        }
    }
    for (const key of [
        'action_present',
        'candidate_usable',
        'ambiguous',
        'params_refreshed'
    ] as const) {
        if (typeof value[key] === 'boolean') out[key] = value[key]
    }
    if (Array.isArray(value.candidate_kinds)) {
        const kinds: string[] = []
        for (const kind of value.candidate_kinds) {
            if (
                (kind === 'approve_async' ||
                    kind === 'approve_poll' ||
                    kind === 'approve_continue' ||
                    kind === 'two_step_async' ||
                    kind === 'continue_async') &&
                !kinds.includes(kind)
            ) {
                kinds.push(kind)
            }
        }
        out.candidate_kinds = kinds
    }
    if (
        value.action_kind === 'approve_async' ||
        value.action_kind === 'approve_poll' ||
        value.action_kind === 'approve_continue' ||
        value.action_kind === 'two_step_async' ||
        value.action_kind === 'continue_async' ||
        value.action_kind === 'none' ||
        value.action_kind === 'ambiguous'
    ) {
        out.action_kind = value.action_kind
    }
    if (
        value.action_suffix === 'approve_device_async' ||
        value.action_suffix === 'number_match_async' ||
        value.action_suffix === 'poll_async' ||
        value.action_suffix === 'check_async' ||
        value.action_suffix === 'status_async' ||
        value.action_suffix === 'wait_async' ||
        value.action_suffix === 'continue_async' ||
        value.action_suffix === 'timer_async' ||
        value.action_suffix === 'refresh_async' ||
        value.action_suffix === 'reload_async' ||
        value.action_suffix === 'fetch_async' ||
        value.action_suffix === 'update_async' ||
        value.action_suffix === 'navigation_async' ||
        value.action_suffix === 'generic_dot_async' ||
        value.action_suffix === 'generic_underscore_async' ||
        value.action_suffix === 'generic_async' ||
        value.action_suffix === 'none' ||
        value.action_suffix === 'ambiguous'
    ) {
        out.action_suffix = value.action_suffix
    }
    if (isRecord(value.param_presence)) {
        const paramPresence: Record<string, boolean> = {}
        for (const key of [
            'context_data_present',
            'screen_id_present',
            'aac_present',
            'device_id_present',
            'expression_params_present'
        ] as const) {
            if (typeof value.param_presence[key] === 'boolean') {
                paramPresence[key] = value.param_presence[key]
            }
        }
        if (Object.keys(paramPresence).length > 0) out.param_presence = paramPresence
    }
    if (isRecord(value.presence)) {
        const presence: Record<string, boolean> = {}
        for (const key of [
            'approve_anchor_present',
            'number_match_present',
            'async_action_present',
            'poll_action_present',
            'continue_action_present',
            'timer_present',
            'challenge_anchor_present',
            'login_payload_present',
            'param_map_present',
            'context_data_literal_present'
        ] as const) {
            if (typeof value.presence[key] === 'boolean') {
                presence[key] = value.presence[key]
            }
        }
        if (Object.keys(presence).length > 0) out.presence = presence
    }
    return Object.keys(out).length > 0 ? out : undefined
}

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
    if (
        twoStep.screen === 'challenge_picker' ||
        twoStep.screen === 'code_entry' ||
        twoStep.screen === 'approve_from_another_device' ||
        twoStep.screen === 'approval_denied' ||
        twoStep.screen === 'approval_expired' ||
        twoStep.screen === 'approval_challenge' ||
        twoStep.screen === 'approval_screen_changed' ||
        twoStep.screen === 'unavailable'
    ) {
        summary.screen = twoStep.screen
    }
    if (Array.isArray(twoStep.methods)) {
        summary.methods = twoStep.methods.filter(
            (method): method is string =>
                method === 'EMAIL' || method === 'SMS' || method === 'AFAD'
        )
    }
    if (
        twoStep.step === 'entrypoint' ||
        twoStep.step === 'code_entry' ||
        twoStep.step === 'try_another_way' ||
        twoStep.step === 'challenge_picker' ||
        twoStep.step === 'challenge_picker_async' ||
        twoStep.step === 'approve_from_another_device' ||
        twoStep.step === 'approve_poll' ||
        twoStep.step === 'code_entry_async'
    ) {
        summary.step = twoStep.step
    }
    if (typeof twoStep.http_status === 'number' && Number.isFinite(twoStep.http_status)) {
        summary.http_status = twoStep.http_status
    }
    if (typeof twoStep.context_present === 'boolean') {
        summary.context_present = twoStep.context_present
    }
    if (
        twoStep.gate === 'entry_context' ||
        twoStep.gate === 'code_entry_context' ||
        twoStep.gate === 'submit_context' ||
        twoStep.gate === 'picker_params' ||
        twoStep.gate === 'picker_async_params' ||
        twoStep.gate === 'approval_poll_action' ||
        twoStep.gate === 'direct_approval_only'
    ) {
        summary.gate = twoStep.gate
    }
    const approvalPoll = sanitizeApprovalPoll(twoStep.approval_poll)
    if (approvalPoll) summary.approval_poll = approvalPoll
    // Presence flags of the screen where navigation stopped: rebuilt
    // boolean by boolean so no payload value can ride along.
    if (isRecord(twoStep.presence)) {
        const presence: Record<string, boolean> = {}
        for (const key of [
            'code_entry_anchor_present',
            'code_entry_async_anchor_present',
            'challenge_picker_anchor_present',
            'approve_anchor_present',
            'param_map_present',
            'context_data_literal_present'
        ] as const) {
            if (typeof twoStep.presence[key] === 'boolean') {
                presence[key] = twoStep.presence[key]
            }
        }
        if (Object.keys(presence).length > 0) summary.presence = presence
    }
    // Device-registration diagnostic: rebuilt field by field from the
    // allow-list so injected extras never ride along into the error.
    if (
        value.preflight_stage === 'usdid' ||
        value.preflight_stage === 'aac' ||
        value.preflight_stage === 'attestation'
    ) {
        summary.preflight_stage = value.preflight_stage
    }
    if (
        value.caa_stage === 'usdid' ||
        value.caa_stage === 'process' ||
        value.caa_stage === 'attestation' ||
        value.caa_stage === 'oauth' ||
        value.caa_stage === 'send' ||
        value.caa_stage === 'two_factor'
    ) {
        summary.caa_stage = value.caa_stage
    }
    for (const key of [
        'aac_present',
        'attestation_nonce_present',
        'bloks_versioning_id_present'
    ] as const) {
        if (typeof value[key] === 'boolean') summary[key] = value[key]
    }
    const usdid = sanitizeUsdidOutcome(value.usdid)
    if (usdid) summary.usdid = usdid
    // Sanitized shape of the credentials (`send_login_request`) response:
    // presence flags and closed enums only, never values, bodies or ids.
    // This is what distinguishes a fallback instruction from a challenge,
    // a second factor or an error dialog when no session was issued.
    const send = caaSendSummary(value.result)
    if (send) summary.send = send
    return Object.keys(summary).length > 0 ? summary : undefined
}

/**
 * Closed-enum summary of a CAA credentials response. The scan is bounded
 * and only records which known markers, anchors and fields were present;
 * no string value from the payload is retained beyond allow-listed
 * marker names (`CAA_<NAME>:<suffix>` with a strict shape).
 */
const caaSendSummary = (value: unknown): Record<string, unknown> | undefined => {
    if (!isRecord(value)) return undefined
    const markers = new Set<string>()
    const presence = {
        status_ok: false,
        status_fail: false,
        challenge_present: false,
        checkpoint_present: false,
        two_factor_present: false,
        bloks_payload_present: false,
        entrypoint_anchor_present: false,
        code_entry_anchor_present: false,
        picker_anchor_present: false,
        approve_anchor_present: false,
        login_success_anchor_present: false,
        error_anchor_present: false,
        // Session-field presence by name only: distinguishes an
        // executed success branch (material issued) from a success
        // anchor that is merely referenced beside a fallback marker.
        login_response_present: false,
        authorization_present: false,
        sessionid_present: false,
        ds_user_id_present: false,
        logged_in_user_present: false
    }
    let errorType: string | undefined
    let budget = 4000
    const visit = (node: unknown, depth: number): void => {
        if (budget-- <= 0 || depth > 12) return
        if (typeof node === 'string') {
            if (/^CAA_[A-Z][A-Z0-9_]{1,48}:[a-z][a-z0-9_]{0,48}$/.test(node)) markers.add(node)
            if (node.includes('two_step_verification.entrypoint')) {
                presence.entrypoint_anchor_present = true
            }
            if (node.includes('two_step_verification.code_entry')) {
                presence.code_entry_anchor_present = true
            }
            if (node.includes('challenge_picker')) presence.picker_anchor_present = true
            if (node.includes('approve_from_another_device')) {
                presence.approve_anchor_present = true
            }
            if (node.includes('login_success') || node.includes('two_fac_redirect')) {
                presence.login_success_anchor_present = true
            }
            if (node.includes('CAA_LOGIN_OCL_ERROR')) presence.error_anchor_present = true
            if (node.includes('login_response')) presence.login_response_present = true
            if (node.toLowerCase().includes('ig-set-authorization')) {
                presence.authorization_present = true
            }
            if (node.includes('sessionid')) presence.sessionid_present = true
            if (node.includes('ds_user_id')) presence.ds_user_id_present = true
            if (node.includes('logged_in_user')) presence.logged_in_user_present = true
            return
        }
        if (Array.isArray(node)) {
            for (const item of node) visit(item, depth + 1)
            return
        }
        if (!isRecord(node)) return
        for (const [key, item] of Object.entries(node)) {
            if (key === 'status' && item === 'ok') presence.status_ok = true
            if (key === 'status' && item === 'fail') presence.status_fail = true
            if (key === 'challenge' && item) presence.challenge_present = true
            if ((key === 'checkpoint' || key === 'checkpoint_url') && item) {
                presence.checkpoint_present = true
            }
            if (
                (key === 'two_factor_required' && item === true) ||
                key === 'two_factor_info' ||
                (key === 'two_step_verification_context' && typeof item === 'string' && item !== '')
            ) {
                presence.two_factor_present = true
            }
            if (key === 'bloks_payload' || key === 'layout') {
                presence.bloks_payload_present = true
            }
            if (key === 'login_response') presence.login_response_present = true
            if (key.toLowerCase() === 'ig-set-authorization' && item) {
                presence.authorization_present = true
            }
            if (key === 'sessionid' && item) presence.sessionid_present = true
            if (key === 'ds_user_id' && item) presence.ds_user_id_present = true
            if (key === 'logged_in_user' && item) presence.logged_in_user_present = true
            if (
                key === 'error_type' &&
                typeof item === 'string' &&
                /^[a-z][a-z0-9_]{1,48}$/.test(item)
            ) {
                errorType = item
            }
            visit(item, depth + 1)
        }
    }
    visit(value, 0)
    const summary: Record<string, unknown> = { ...presence }
    if (errorType) summary.error_type = errorType
    const sorted = [...markers].sort().slice(0, 8)
    if (sorted.length > 0) summary.markers = sorted
    summary.fallback_marker_present = sorted.some((marker) =>
        marker.startsWith('CAA_LOGIN_FALLBACK:')
    )
    return summary
}

/** Rebuild a device-registration outcome from allow-listed scalars only. */
const sanitizeUsdidOutcome = (value: unknown): Record<string, unknown> | undefined => {
    if (!isRecord(value)) return undefined
    const outcome: Record<string, unknown> = {}
    if (typeof value.attempted === 'boolean') outcome.attempted = value.attempted
    if (typeof value.registered === 'boolean') outcome.registered = value.registered
    if (typeof value.alreadyRegistered === 'boolean') {
        outcome.alreadyRegistered = value.alreadyRegistered
    }
    if (typeof value.graphqlErrorCode === 'number' && Number.isFinite(value.graphqlErrorCode)) {
        outcome.graphqlErrorCode = value.graphqlErrorCode
    }
    if (typeof value.errorType === 'string' && /^[a-z0-9_.-]{1,64}$/.test(value.errorType)) {
        outcome.errorType = value.errorType
    }
    if (typeof value.httpStatus === 'number' && Number.isFinite(value.httpStatus)) {
        outcome.httpStatus = value.httpStatus
    }
    return Object.keys(outcome).length > 0 ? outcome : undefined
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
