import type { Logger } from '@application/ports/logger.js'
import type {
    IGAuthResult,
    IGLoginLink,
    IGLoginLinkCompletion,
    IGLoginLinkCreateOptions,
    IGLoginLinkSessionInput,
    IGLoginLinkStatus
} from '@domain/types/auth.js'
import { InstagramError } from '@domain/errors.js'
import { generateUuid } from '@shared/utils.js'
import { INSTAGRAM_LOGIN_URL } from '@shared/instagram-links.js'

export interface LoginLinkRecord {
    readonly id: string
    readonly loginUrl: string
    readonly createdAt: string
    readonly expiresAtMs: number
    readonly callbackUrl?: string
    readonly metadata?: Readonly<Record<string, unknown>>
    status: IGLoginLinkStatus | 'completing'
}

export interface LoginLinkServiceDependencies {
    readonly logger: Logger
    /** Completes the link with the integrator-supplied session (login by session id, cookies or settings). */
    applyInput(input: IGLoginLinkSessionInput): Promise<IGAuthResult>
}

/**
 * Owns the assisted login-link store (CRUD + expiration + URL building).
 * Extracted from `AuthCoordinator`; the coordinator only delegates to it and
 * supplies `applyInput`, which is the part that touches the live session.
 */
export class LoginLinkService {
    /** The link store. Records are mutated in place (status transitions). */
    public readonly records = new Map<string, LoginLinkRecord>()

    public constructor(private readonly deps: LoginLinkServiceDependencies) {}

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
    public create(options: IGLoginLinkCreateOptions = {}): IGLoginLink {
        this.cleanupExpired()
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
        this.records.set(id, record)
        return this.toLoginLink(record)
    }

    /**
     * Reads a login link by id.
     *
     * @param id - Login link id.
     * @returns The current link, or `null` when unknown.
     */
    public get(id: string): IGLoginLink | null {
        this.cleanupExpired()
        const record = this.records.get(id)
        return record ? this.toLoginLink(record) : null
    }

    /**
     * Cancels a pending login link.
     *
     * @param id - Login link id.
     * @returns The cancelled link.
     */
    public cancel(id: string): IGLoginLink {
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
    public async complete(
        id: string,
        input: IGLoginLinkSessionInput
    ): Promise<IGLoginLinkCompletion> {
        this.cleanupExpired()
        const record = this.records.get(id)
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
            const auth = await this.deps.applyInput(input)
            record.status = 'completed'
            this.deps.logger.info('login link completed', { loginLinkId: id, userId: auth.userId })
            return { link: this.toLoginLink(record), auth }
        } catch (error) {
            if (record.status === 'completing') record.status = 'pending'
            throw error
        }
    }

    private requireLoginLink(id: string): LoginLinkRecord {
        this.cleanupExpired()
        const record = this.records.get(id)
        if (!record) throw new InstagramError('Login link not found', { loginLinkId: id })
        if (record.status === 'pending' && record.expiresAtMs <= Date.now()) {
            record.status = 'expired'
        }
        return record
    }

    private cleanupExpired(): void {
        const now = Date.now()
        for (const record of this.records.values()) {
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
}
