import type { Logger } from '../ports/logger.js'
import type { RequestContext } from '../../infrastructure/http/private-api.js'
import type { PrivateApi } from '../../infrastructure/http/private-api.js'
import type { SessionData } from '../../domain/types/session.js'
import type { IGAuthResult } from '../../domain/types/auth.js'
import { ChallengeRequired, InstagramError, TwoFactorRequired } from '../../domain/errors.js'
import { buildAuthorizationHeader, generateJazoest, generateUuid } from '../../shared/utils.js'
import { encryptPassword } from '../../infrastructure/auth/password.js'
import { AuthFlowCoordinator } from './auth-flow-coordinator.js'

const BROWSER_HEADERS: Readonly<Record<string, string>> = Object.freeze({
    Origin: 'https://www.instagram.com',
    Referer: 'https://www.instagram.com/',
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
}

/** Application service for Instagram authentication and session lifecycle. */
export class AuthCoordinator {
    public constructor(private readonly deps: AuthCoordinatorDependencies) {}

    public async login(
        username: string,
        password: string,
        verificationCode = ''
    ): Promise<IGAuthResult> {
        const { api, context, session } = this.deps
        if (session.userId && session.cookies.sessionid) {
            const existing = await this.validateStoredSession()
            if (existing) return existing
        }
        if (!username || !password) throw new InstagramError('Username and password are required')

        const flow = new AuthFlowCoordinator({ api, context, session, logger: this.deps.logger })
        let caaResult: Record<string, unknown> | undefined
        let fallbackRequested = false
        try {
            caaResult = await flow.caaLogin(
                username,
                password,
                verificationCode ? { verification_code: verificationCode } : {}
            )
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
            if (typeof twoStepContext === 'string' && twoStepContext) {
                throw new TwoFactorRequired('Two-factor authentication code required', {
                    message: 'two_factor_required',
                    two_step_verification_context: twoStepContext,
                    reason: caaResult.reason ?? ''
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

    public credentials(): IGAuthResult {
        const { session } = this.deps
        const sessionId = session.cookies.sessionid ?? ''
        if (!session.userId || !sessionId) {
            throw new InstagramError('Authentication required')
        }
        return { userId: session.userId, username: session.username ?? null, sessionId }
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
