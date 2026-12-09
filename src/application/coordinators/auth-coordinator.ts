import type { Logger } from '@application/ports/logger.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { PrivateApi } from '@infra/http/private-api.js'
import type { SessionData } from '@domain/types/session.js'
import type {
    IGAuthResult,
    IGLoginLink,
    IGLoginLinkCompletion,
    IGLoginLinkCreateOptions,
    IGLoginLinkSessionInput,
    IGLoginLinkStatus,
    IGPasswordLoginOptions
} from '@domain/types/auth.js'
import { ChallengeRequired, InstagramError, TwoFactorRequired } from '@domain/errors.js'
import { buildAuthorizationHeader, generateJazoest, generateUuid } from '@shared/utils.js'
import { encryptPassword } from '@infra/auth/password.js'
import {
    INSTAGRAM_LOGIN_URL,
    INSTAGRAM_WWW_ORIGIN,
    INSTAGRAM_WWW_URL
} from '@shared/instagram-links.js'
import { AuthFlowCoordinator } from './auth-flow-coordinator.js'
import type { CaaTwoFactorApprovalOptions, CaaTwoFactorSelection } from './auth-flow-coordinator.js'

const BROWSER_HEADERS: Readonly<Record<string, string>> = Object.freeze({
    Origin: INSTAGRAM_WWW_ORIGIN,
    Referer: INSTAGRAM_WWW_URL,
    'Sec-Fetch-Site': 'same-site',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Dest': 'empty'
})

export interface AuthCoordinatorDependencies {
    readonly api: PrivateApi
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger: Logger
    persist(): Promise<void>
    clearPersistence(): Promise<void>
    importSettings(settings: string | Record<string, unknown>): Promise<void>
}

interface LoginLinkRecord {
    readonly id: string
    readonly loginUrl: string
    readonly createdAt: string
    readonly expiresAtMs: number
    readonly callbackUrl?: string
    readonly metadata?: Readonly<Record<string, unknown>>
    status: IGLoginLinkStatus | 'completing'
}

/** Application service for Instagram authentication and session lifecycle. */
export class AuthCoordinator {
    private readonly loginLinks = new Map<string, LoginLinkRecord>()
    private flow?: AuthFlowCoordinator

    public constructor(private readonly deps: AuthCoordinatorDependencies) {}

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

    public async login(
        username: string,
        password: string,
        verificationCode = '',
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        const { context, session } = this.deps
        if (session.userId && session.cookies.sessionid) {
            const existing = await this.validateStoredSession()
            if (existing) return existing
        }
        if (!username || !password) throw new InstagramError('Username and password are required')

        const flow = this.authFlow
        let caaResult: Record<string, unknown> | undefined
        let fallbackRequested = false
        const clientData: Record<string, unknown> = {}
        if (verificationCode) clientData.verification_code = verificationCode
        if (options.twoFactorMethod) clientData.two_factor_method = options.twoFactorMethod
        try {
            caaResult = await flow.caaLogin(username, password, clientData)
        } catch (error) {
            const data = (error as { data?: unknown }).data
            if (!this.hasCaaFallback(data)) throw error
            fallbackRequested = true
        }

        if (caaResult?.logged_in === true) {
            session.token = session.cookies.csrftoken ?? context.token
            context.token = session.token
            if (!session.username) session.username = username
            if (session.userId && session.cookies.sessionid) {
                this.deps.logger.info('login successful', { userId: session.userId, flow: 'caa' })
                await this.deps.persist()
                return this.credentials()
            }
        }

        if (caaResult && !verificationCode) {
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

        if (fallbackRequested || (caaResult && this.hasCaaFallback(caaResult))) {
            return this.legacyLogin(username, password, verificationCode)
        }
        if (caaResult) {
            const reason = String(caaResult.reason ?? 'CAA login did not return a session')
            throw new InstagramError(reason, {
                message: reason,
                caa_actions: this.caaActions(caaResult)
            })
        }
        return this.legacyLogin(username, password, verificationCode)
    }

    /** Sign in through the legacy accounts endpoint when CAA explicitly redirects. */
    private async legacyLogin(
        username: string,
        password: string,
        verificationCode: string
    ): Promise<IGAuthResult> {
        const { api, context, session } = this.deps
        const encPassword = await encryptPassword(api, password)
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
        session.token = ''
        session.authorization = undefined
        session.authorizationData = undefined
        session.fbnsAuth = undefined
        context.cookies = session.cookies
        context.userId = undefined
        context.token = ''
        context.authorization = undefined
        context.authorizationData = undefined
        await this.deps.clearPersistence()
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
        this.cleanupExpiredLoginLinks()
        const id = generateUuid()
        const expiresInMs = Math.max(30_000, Math.trunc(options.expiresInMs ?? 10 * 60_000))
        const createdAt = new Date()
        const expiresAtMs = createdAt.getTime() + expiresInMs
        const loginUrl = this.normalizeLoginUrl(options.loginUrl)
        const callbackUrl = this.normalizeCallbackUrl(options.callbackUrl)
        const record: LoginLinkRecord = {
            id,
            loginUrl,
            createdAt: createdAt.toISOString(),
            expiresAtMs,
            callbackUrl,
            metadata: options.metadata,
            status: 'pending'
        }
        this.loginLinks.set(id, record)
        return this.toLoginLink(record)
    }

    /**
     * Reads a login link by id.
     *
     * @param id - Login link id.
     * @returns The current link, or `null` when unknown.
     */
    public getLoginLink(id: string): IGLoginLink | null {
        this.cleanupExpiredLoginLinks()
        const record = this.loginLinks.get(id)
        return record ? this.toLoginLink(record) : null
    }

    /**
     * Cancels a pending login link.
     *
     * @param id - Login link id.
     * @returns The cancelled link.
     */
    public cancelLoginLink(id: string): IGLoginLink {
        const record = this.requireLoginLink(id)
        if (record.status === 'pending' || record.status === 'completing') {
            record.status = 'cancelled'
        }
        return this.toLoginLink(record)
    }

    /**
     * Completes a login link with a sessionId, cookies or exported settings.
     *
     * @param id - Login link id.
     * @param input - Session credentials captured by the integrator.
     * @returns The completed link and the resulting auth state.
     */
    public async completeLoginLink(
        id: string,
        input: IGLoginLinkSessionInput
    ): Promise<IGLoginLinkCompletion> {
        this.cleanupExpiredLoginLinks()
        const record = this.loginLinks.get(id)
        if (!record) throw new InstagramError('Login link not found', { loginLinkId: id })
        if (record.status === 'completed') {
            throw new InstagramError('Login link already completed', { loginLinkId: id })
        }
        if (record.status === 'completing') {
            throw new InstagramError('Login link completion already in progress', {
                loginLinkId: id
            })
        }
        if (record.status !== 'pending') {
            throw new InstagramError(`Login link is ${record.status}`, { loginLinkId: id })
        }

        record.status = 'completing'
        try {
            const auth = await this.applyLoginLinkInput(input)
            record.status = 'completed'
            this.deps.logger.info('login link completed', { loginLinkId: id, userId: auth.userId })
            return { link: this.toLoginLink(record), auth }
        } catch (error) {
            if (record.status === 'completing') record.status = 'pending'
            throw error
        }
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

    private requireLoginLink(id: string): LoginLinkRecord {
        this.cleanupExpiredLoginLinks()
        const record = this.loginLinks.get(id)
        if (!record) throw new InstagramError('Login link not found', { loginLinkId: id })
        if (record.status === 'pending' && record.expiresAtMs <= Date.now()) {
            record.status = 'expired'
        }
        return record
    }

    private cleanupExpiredLoginLinks(): void {
        const now = Date.now()
        for (const record of this.loginLinks.values()) {
            if (record.status === 'pending' && record.expiresAtMs <= now) record.status = 'expired'
        }
    }

    private toLoginLink(record: LoginLinkRecord): IGLoginLink {
        if (record.status === 'pending' && record.expiresAtMs <= Date.now()) {
            record.status = 'expired'
        }
        const status = record.status === 'completing' ? 'pending' : record.status
        const url = this.buildLoginLinkUrl(record)
        return {
            id: record.id,
            url,
            loginUrl: record.loginUrl,
            status,
            createdAt: record.createdAt,
            expiresAt: new Date(record.expiresAtMs).toISOString(),
            ...(record.callbackUrl ? { callbackUrl: record.callbackUrl } : {}),
            ...(record.metadata ? { metadata: record.metadata } : {})
        }
    }

    private buildLoginLinkUrl(record: LoginLinkRecord): string {
        const url = new URL(record.loginUrl)
        url.searchParams.set('igrafy_login_link', record.id)
        if (record.callbackUrl) url.searchParams.set('callback', record.callbackUrl)
        return url.toString()
    }

    private normalizeLoginUrl(value: string | undefined): string {
        const raw = value ?? INSTAGRAM_LOGIN_URL
        let url: URL
        try {
            url = new URL(raw)
        } catch {
            throw new TypeError('loginUrl must be a valid URL')
        }
        if (url.protocol !== 'https:') throw new TypeError('loginUrl must use https')
        return url.toString()
    }

    private normalizeCallbackUrl(value: string | undefined): string | undefined {
        if (value === undefined) return undefined
        let url: URL
        try {
            url = new URL(value)
        } catch {
            throw new TypeError('callbackUrl must be a valid URL')
        }
        if (url.protocol !== 'https:') throw new TypeError('callbackUrl must use https')
        return url.toString()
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const DANGEROUS_RECORD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

const stringRecord = (value: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const [key, entry] of Object.entries(value)) {
        if (DANGEROUS_RECORD_KEYS.has(key)) continue
        if (typeof entry === 'string') out[key] = entry
    }
    return out
}
