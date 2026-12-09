import { EventEmitter } from 'node:events'
import type { Logger } from '@application/ports/logger.js'
import { sanitizeRecord } from '@shared/url-guard.js'
import type { ThrottleRetryOptions } from '@core/retry.js'
import {
    normalizeRequestOptions,
    type PrivateRequestOptions
} from '@application/ports/private-api.js'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { PrivateApi } from '@infra/http/private-api.js'
import { PublicApi } from '@infra/http/public-api.js'
import { GraphQlApi } from '@infra/http/graphql-api.js'
import { ConsoleLogger } from '@infra/logging/console-logger.js'
import {
    AccountCoordinator,
    AuthCoordinator,
    AuthExtraCoordinator,
    AuthFlowCoordinator,
    CollectionsCoordinator,
    CommentsCoordinator,
    DirectExtraCoordinator,
    DiscoveryCoordinator,
    GeneralCoordinator,
    HighlightsCoordinator,
    InsightsCoordinator,
    InstantsCoordinator,
    MediaExtrasCoordinator,
    MediaUploadCoordinator,
    MessageCoordinator,
    MiscExtrasCoordinator,
    MusicUploadCoordinator,
    NotesCoordinator,
    NotificationsCoordinator,
    PostsCoordinator,
    PresenceCoordinator,
    RealtimeCoordinator,
    RelationshipsCoordinator,
    SignupFlowCoordinator,
    StoriesCoordinator,
    ThreadCoordinator,
    UsersCoordinator
} from '@application/coordinators/index.js'
import {
    MarkOnlineUseCase,
    ReactionEffectUseCase,
    TypingEffectUseCase,
    type MarkOnlineOptions,
    type MarkOnlineResult,
    type ReactionEffectOptions,
    type TypingEffectOptions,
    type TypingEffectResult
} from '@application/use-cases/index.js'
import type { IGClientEventMap } from '@domain/types/events.js'
import type { IGMessage } from '@domain/entities/message.js'
import type { SessionData, SessionStore, SessionUuids } from '@domain/types/session.js'
import type { DeviceSettings } from '@domain/types/device.js'
import type { IGClientOptions } from '@domain/types/client.js'
import type {
    IGMediaInput,
    IGMediaUploadResult,
    IGMusicCardOptions,
    IGReelsAudioCardOptions,
    IGSendMessageContent,
    IGSendMessageOptions,
    IGRecipient,
    IGMessagePublishResult,
    IGStickerUploadResult
} from '@domain/types/message.js'
import type { IGAuthResult, IGPasswordLoginOptions } from '@domain/types/auth.js'
import type {
    IGSelectableThreadTheme,
    IGThreadTheme,
    IGThreadThemeChangeResult
} from '@domain/types/thread-theme.js'
import { InstagramError, toError } from '@domain/errors.js'
import {
    asRecord,
    buildAuthorizationHeader,
    generateAndroidDeviceId,
    generateUuid,
    normalizeDelayRange
} from '@shared/utils.js'
import {
    buildUserAgent,
    IG_API_CONSTANTS,
    IG_DEFAULT_DEVICE,
    IG_FBNS_CONSTANTS,
    IG_REALTIME_CONSTANTS
} from '@infra/config/constants.js'
import { createSessionStore, FileSessionStore, MemorySessionStore } from '@infra/session/index.js'
import { RuploadClient } from '@infra/media/rupload-client.js'
import {
    CutoutStickerClient,
    type CutoutStickerOptions
} from '@infra/media/cutout-sticker-client.js'
import { SocketMqttTransport, type MqttTransport } from '@infra/realtime/transport.js'

export type IGClientState = 'logged_out' | 'logged_in' | 'connected'

interface ResolvedEnvironment {
    readonly options: IGClientOptions
    readonly logger: Logger
    readonly store: SessionStore
    device: DeviceSettings
    locale: string
    country: string
    countryCode: number
    timezoneOffset: number
    userAgent: string
    session: SessionData
    readonly context: RequestContext
}

/** Implementation backing the exported `IGClient` interface. */
class IGClientImpl extends EventEmitter implements IGRealtimeSession {
    private readonly env: ResolvedEnvironment
    private readonly api: PrivateApi
    private readonly publicApiImpl: PublicApi
    private readonly graphqlApiImpl: GraphQlApi
    private readyPromise: Promise<void> | null = null
    private readonly anyListeners = new Set<
        (event: keyof IGClientEventMap | string, payload: unknown) => void
    >()
    private currentState: IGClientState = 'logged_out'
    private proxyDsn?: string

    public readonly auth: AuthCoordinator
    public readonly authExtra: AuthExtraCoordinator
    public readonly authFlow: AuthFlowCoordinator
    public readonly general: GeneralCoordinator
    public readonly message: MessageCoordinator
    public readonly threads: ThreadCoordinator
    public readonly directExtra: DirectExtraCoordinator
    public readonly account: AccountCoordinator
    public readonly users: UsersCoordinator
    public readonly posts: PostsCoordinator
    public readonly comments: CommentsCoordinator
    public readonly collections: CollectionsCoordinator
    public readonly notes: NotesCoordinator
    public readonly stories: StoriesCoordinator
    public readonly highlights: HighlightsCoordinator
    public readonly instants: InstantsCoordinator
    public readonly discovery: DiscoveryCoordinator
    public readonly notifications: NotificationsCoordinator
    public readonly insights: InsightsCoordinator
    public readonly mediaUpload: MediaUploadCoordinator
    public readonly mediaExtras: MediaExtrasCoordinator
    public readonly musicUpload: MusicUploadCoordinator
    public readonly misc: MiscExtrasCoordinator
    public readonly relationships: RelationshipsCoordinator
    public readonly signupFlow: SignupFlowCoordinator
    public readonly realtime: RealtimeCoordinator
    public readonly presence: PresenceCoordinator
    public readonly markOnlineUseCase: MarkOnlineUseCase
    public readonly typingEffectUseCase: TypingEffectUseCase
    public readonly reactionEffectUseCase: ReactionEffectUseCase

    public constructor(options: IGClientOptions = {}, logger: Logger = new ConsoleLogger('warn')) {
        super()
        const device: DeviceSettings = { ...IG_DEFAULT_DEVICE, ...options.device }
        const locale = options.locale ?? 'en_US'
        const uuids = {
            phoneId: generateUuid(),
            uuid: generateUuid(),
            clientSessionId: `UFS-${generateUuid()}-1`,
            advertisingId: generateUuid(),
            androidDeviceId: generateAndroidDeviceId(),
            requestId: generateUuid(),
            traySessionId: `UFS-${generateUuid()}-1`
        }
        const session: SessionData = {
            version: 1,
            cookies: {},
            deviceSettings: device,
            uuids
        }
        const userAgent = buildUserAgent(device, locale)
        const store = options.sessionStore
            ? createSessionStore(options.sessionStore, options.sessionPath)
            : options.sessionPath
              ? new FileSessionStore(options.sessionPath)
              : new MemorySessionStore()
        const context: RequestContext = {
            domain: options.domain ?? IG_API_CONSTANTS.apiDomain,
            locale,
            country: options.country ?? 'US',
            countryCode: options.countryCode ?? 1,
            timezoneOffset: options.timezoneOffset ?? new Date().getTimezoneOffset() * 60,
            userAgent,
            device,
            uuids,
            cookies: session.cookies,
            token: '',
            logger,
            fetchImpl: options.fetchImpl ?? fetch,
            emit: (event, payload) => this.safeEmit(event, payload),
            delayRange: normalizeDelayRange(options.delayRange),
            requestTimeout: options.requestTimeout ?? 0,
            retries: options.retries ?? 2,
            navChain: options.navChain,
            loginThrottleRetry: options.loginThrottleRetry,
            lastJson: {}
        }

        this.env = {
            options,
            logger,
            store,
            device,
            locale,
            country: context.country,
            countryCode: context.countryCode,
            timezoneOffset: context.timezoneOffset,
            userAgent,
            session,
            context
        }
        this.api = new PrivateApi(context)
        this.publicApiImpl = new PublicApi(context)
        this.graphqlApiImpl = new GraphQlApi(context, this.api)
        const uploader = new RuploadClient(context)
        const stickers = new CutoutStickerClient(context, this.api)

        this.auth = new AuthCoordinator({
            api: this.api,
            context,
            session,
            logger,
            persist: () => this.persistSession(),
            clearPersistence: () => store.clear(),
            importSettings: (settings) => this.importSettings(settings)
        })
        this.authExtra = new AuthExtraCoordinator({ api: this.api, context, session, logger })
        this.authFlow = new AuthFlowCoordinator({ api: this.api, context, session, logger })
        this.threads = new ThreadCoordinator({ api: this.api, session, logger })
        this.general = new GeneralCoordinator({ api: this.api, context, session })
        this.directExtra = new DirectExtraCoordinator({ api: this.api, session })
        this.account = new AccountCoordinator({ api: this.api, session })
        this.users = new UsersCoordinator({ api: this.api, session })
        this.posts = new PostsCoordinator({ api: this.api, session })
        this.comments = new CommentsCoordinator({ api: this.api, session })
        this.collections = new CollectionsCoordinator({ api: this.api, session })
        this.notes = new NotesCoordinator({ api: this.api, session })
        this.stories = new StoriesCoordinator({
            api: this.api,
            context,
            session,
            publicApi: this.publicApiImpl
        })
        this.highlights = new HighlightsCoordinator({ api: this.api, session })
        this.instants = new InstantsCoordinator({ api: this.api, session, context })
        this.discovery = new DiscoveryCoordinator({
            api: this.api,
            session,
            publicApi: this.publicApiImpl
        })
        this.notifications = new NotificationsCoordinator({ api: this.api, session })
        this.insights = new InsightsCoordinator({ api: this.api, session })
        this.mediaUpload = new MediaUploadCoordinator({ api: this.api, context, session })
        this.mediaExtras = new MediaExtrasCoordinator({ api: this.api, context, session })
        this.musicUpload = new MusicUploadCoordinator({ api: this.api, context, session })
        this.misc = new MiscExtrasCoordinator({ api: this.api, session })
        this.relationships = new RelationshipsCoordinator({ api: this.api, session })
        this.signupFlow = new SignupFlowCoordinator({ api: this.api, context, session, logger })
        this.message = new MessageCoordinator({
            api: this.api,
            context,
            session,
            logger,
            uploader,
            stickers,
            maxAttempts: options.maxAttempts,
            retryDelayMs: options.retryDelayMs,
            ackTimeoutMs: options.ackTimeoutMs,
            emit: (event, payload) => this.safeEmit(event, payload),
            resolveThreadId: (userIds) => this.resolveThreadId(userIds)
        })
        this.realtime = new RealtimeCoordinator({
            session: this,
            logger,
            createTransport: (kind) => this.createTransport(kind)
        })
        this.presence = new PresenceCoordinator(this.threads, this.realtime)
        this.markOnlineUseCase = new MarkOnlineUseCase(this.realtime, this.presence)
        this.typingEffectUseCase = new TypingEffectUseCase(this.realtime)
        this.reactionEffectUseCase = new ReactionEffectUseCase(this.realtime)
        context.onSessionChanged = () => {
            void this.persistSession()
        }
    }

    public override on<K extends keyof IGClientEventMap>(
        event: K,
        listener: IGClientEventMap[K]
    ): this
    public override on(event: string | symbol, listener: (...args: unknown[]) => void): this
    public override on(event: string | symbol, listener: (...args: unknown[]) => void): this {
        return super.on(event, listener)
    }

    public override once<K extends keyof IGClientEventMap>(
        event: K,
        listener: IGClientEventMap[K]
    ): this
    public override once(event: string | symbol, listener: (...args: unknown[]) => void): this
    public override once(event: string | symbol, listener: (...args: unknown[]) => void): this {
        return super.once(event, listener)
    }

    public override off<K extends keyof IGClientEventMap>(
        event: K,
        listener: IGClientEventMap[K]
    ): this
    public override off(event: string | symbol, listener: (...args: unknown[]) => void): this
    public override off(event: string | symbol, listener: (...args: unknown[]) => void): this {
        return super.off(event, listener)
    }

    public override emit<K extends keyof IGClientEventMap>(
        event: K,
        ...args: Parameters<IGClientEventMap[K]>
    ): boolean
    public override emit(event: string | symbol, ...args: unknown[]): boolean
    public override emit(event: string | symbol, ...args: unknown[]): boolean {
        const key = typeof event === 'string' ? event : String(event)
        const payload = args[0]
        for (const listener of [...this.anyListeners]) {
            try {
                listener(key, payload)
            } catch (error) {
                this.env.logger.error('onAny listener failed', {
                    event: key,
                    error: toError(error).message
                })
            }
        }
        if (event === 'error' && this.listenerCount('error') === 0) {
            this.env.logger.error('unhandled client error', { error: toError(args[0]).message })
            return this.anyListeners.size > 0
        }
        if (this.listenerCount(event) === 0) return this.anyListeners.size > 0
        return super.emit(event, ...args)
    }

    public get lowlevel(): {
        request: PrivateApi['request']
        publicApi: PublicApi
        graphql: GraphQlApi
    } {
        return {
            request: (endpoint, options) => this.api.request(endpoint, options),
            publicApi: this.publicApiImpl,
            graphql: this.graphqlApiImpl
        }
    }

    /** Enable bounded HTTP 429 retries for credential-sending login requests. */
    public setLoginThrottleRetry(options?: ThrottleRetryOptions): void {
        this.env.context.loginThrottleRetry = options
    }

    public getLoginThrottleRetry(): ThrottleRetryOptions | undefined {
        return this.env.context.loginThrottleRetry
    }

    public get publicApi(): PublicApi {
        return this.publicApiImpl
    }

    public get graphql(): GraphQlApi {
        return this.graphqlApiImpl
    }

    public get state(): IGClientState {
        return this.currentState
    }

    public get lastJson(): Record<string, unknown> {
        return this.env.context.lastJson
    }

    public get sessionId(): string {
        return this.env.session.cookies.sessionid ?? ''
    }

    public get userId(): string {
        return this.env.session.userId ?? ''
    }

    public get userAgent(): string {
        return this.env.userAgent
    }

    public get phoneId(): string {
        return this.env.session.uuids.phoneId
    }

    public get appVersion(): string {
        return this.env.session.deviceSettings.appVersion
    }

    public get locale(): string {
        return this.env.locale
    }

    public get androidDeviceId(): string {
        return this.env.session.uuids.androidDeviceId
    }

    public get uuid(): string {
        return this.env.session.uuids.uuid
    }

    public get csrfToken(): string {
        return this.env.context.token
    }

    public get proxy(): string | undefined {
        return this.proxyDsn ?? this.env.options.proxy ?? this.env.options.realtime?.proxy
    }

    public get realtimeOptions(): IGClientOptions['realtime'] {
        return this.env.options.realtime
    }

    public get logger(): Logger {
        return this.env.logger
    }

    public getState(): IGClientState {
        return this.currentState
    }

    public getCredentials(): IGAuthResult | null {
        if (!this.userId || !this.sessionId) return null
        return {
            userId: this.userId,
            username: this.env.session.username ?? null,
            sessionId: this.sessionId
        }
    }

    /** Serialize the current session to the same shape used by JSON persistence. */
    public exportSettings(): Record<string, unknown> {
        return asRecord(JSON.parse(JSON.stringify(this.env.session)) as unknown)
    }

    /** Restore a session from an object or JSON string without a network call. */
    public async importSettings(settings: string | Record<string, unknown>): Promise<void> {
        let parsed: unknown = settings
        if (typeof settings === 'string') {
            try {
                parsed = JSON.parse(settings) as unknown
            } catch (error) {
                throw new InstagramError('Invalid settings JSON', {
                    message: toError(error).message
                })
            }
        }
        const data = sanitizeRecord(asRecord(parsed))
        if (data.version !== undefined && data.version !== 1) {
            throw new InstagramError('Unsupported settings version')
        }

        const { session, context } = this.env
        if (typeof data.username === 'string') session.username = data.username
        if (typeof data.userId === 'string') session.userId = data.userId
        if (data.cookies !== undefined) session.cookies = stringRecord(data.cookies)
        if (typeof data.token === 'string') session.token = data.token
        if (data.deviceSettings !== undefined) {
            const device = data.deviceSettings as Partial<DeviceSettings>
            session.deviceSettings = { ...session.deviceSettings, ...device }
        }
        if (data.uuids !== undefined) {
            const uuids = data.uuids as Partial<SessionUuids>
            session.uuids = { ...session.uuids, ...uuids }
        }
        if (typeof data.locale === 'string') {
            this.env.locale = data.locale
            context.locale = data.locale
        }
        if (typeof data.userAgent === 'string') session.userAgent = data.userAgent
        if (typeof data.authorization === 'string') session.authorization = data.authorization
        if (data.authorizationData !== undefined) {
            session.authorizationData = asRecord(data.authorizationData)
        }
        if (typeof data.mid === 'string') session.mid = data.mid
        if (typeof data.igURur === 'string') session.igURur = unquoteRur(data.igURur)
        if (typeof data.igWwwClaim === 'string') session.igWwwClaim = data.igWwwClaim
        if (typeof data.country === 'string') {
            this.env.country = data.country
            context.country = data.country
        }
        if (typeof data.countryCode === 'number') {
            this.env.countryCode = data.countryCode
            context.countryCode = data.countryCode
        }
        if (typeof data.timezoneOffset === 'number') {
            this.env.timezoneOffset = data.timezoneOffset
            context.timezoneOffset = data.timezoneOffset
        }
        if (data.fbnsAuth !== undefined) session.fbnsAuth = asRecord(data.fbnsAuth)
        if (data.realtime !== undefined) session.realtime = asRecord(data.realtime)

        this.env.device = session.deviceSettings
        context.cookies = session.cookies
        context.userId = session.userId
        context.uuids = session.uuids
        context.device = session.deviceSettings
        context.token = session.token ?? session.cookies.csrftoken ?? ''
        context.authorizationData = session.authorizationData
        context.authorization =
            session.authorization ??
            (session.authorizationData
                ? buildAuthorizationHeader(session.authorizationData)
                : undefined)
        context.mid = session.mid
        context.igURur = session.igURur
        context.igWwwClaim = session.igWwwClaim
        this.env.locale = context.locale
        this.syncUserAgent()
        this.readyPromise = Promise.resolve()
        await this.persistSession()
    }

    public setDevice(device: Partial<DeviceSettings>): void {
        const { session, context } = this.env
        session.deviceSettings = { ...session.deviceSettings, ...device }
        this.env.device = session.deviceSettings
        context.device = session.deviceSettings
        this.syncUserAgent()
        void this.persistSession()
    }

    public setLocale(locale: string): void {
        this.env.locale = locale
        this.env.context.locale = locale
        this.syncUserAgent()
        void this.persistSession()
    }

    public setCountry(country: string, countryCode?: number): void {
        this.env.country = country
        this.env.context.country = country
        if (countryCode !== undefined) {
            this.env.countryCode = countryCode
            this.env.context.countryCode = countryCode
        }
        void this.persistSession()
    }

    public setTimezoneOffset(offsetSeconds: number): void {
        this.env.timezoneOffset = offsetSeconds
        this.env.context.timezoneOffset = offsetSeconds
        void this.persistSession()
    }

    public setUuids(uuids: Partial<SessionUuids>): void {
        const { session, context } = this.env
        session.uuids = { ...session.uuids, ...uuids }
        context.uuids = session.uuids
        void this.persistSession()
    }

    public setProxy(proxy?: string): void {
        this.proxyDsn = proxy
    }

    /**
     * Enables HTTP capture on `raw_request`/`raw_response` events.
     *
     * Bodies are redacted by default. With `raw: true` the bodies are exposed
     * unfiltered. WARNING: raw mode may expose tokens, sessionid/cookies,
     * passwords and sensitive data; whoever enables it is responsible for
     * filtering, storing and disposing of that data safely.
     *
     * @param enabled - Whether HTTP capture is active.
     * @param options - Set `raw` to keep unredacted bodies.
     */
    public setHttpCapture(enabled: boolean, options: { raw?: boolean } = {}): void {
        this.env.context.captureHttpBodies = enabled
        this.env.context.rawHttpCapture = enabled && options.raw === true
        if (this.env.context.rawHttpCapture) {
            this.env.logger.warn(
                'Raw HTTP capture enabled: raw_request/raw_response may expose session cookies, tokens, passwords and message bodies. Handle and store captured data carefully.'
            )
        }
    }

    /**
     * Listens to every typed client event; useful for interception and debugging.
     *
     * @param listener - Receives the event name and its payload.
     * @returns An unsubscribe function.
     */
    public onAny(
        listener: (event: keyof IGClientEventMap | string, payload: unknown) => void
    ): () => void {
        this.anyListeners.add(listener)
        return () => {
            this.anyListeners.delete(listener)
        }
    }

    /** Load the persisted session. Called automatically by login/connect. */
    public async init(): Promise<void> {
        if (!this.readyPromise) {
            this.readyPromise = this.loadSession()
        }
        await this.readyPromise
    }

    public async connect(): Promise<void> {
        await this.init()
        if (!this.sessionId || !this.userId) {
            throw new InstagramError(
                'Authentication required: call `login()` or `loginBySessionId()` first'
            )
        }
        this.currentState = 'logged_in'
        const realtimeOptions = this.env.options.realtime
        if (realtimeOptions?.autoConnect !== false) {
            await this.realtime.connect({ fbns: realtimeOptions?.fbns ?? false })
            this.currentState = 'connected'
            return
        }
        this.safeEmit('connection', {
            status: 'open',
            reason: 'restored_session',
            code: null,
            isLogout: false
        })
    }

    public async disconnect(): Promise<void> {
        await this.realtime.disconnect()
        if (this.currentState === 'connected') this.currentState = 'logged_in'
    }

    public async login(
        username: string,
        password: string,
        verificationCode = '',
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.login(username, password, verificationCode, options)
        await this.runPostLoginFlow()
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
        return result
    }

    /**
     * Chooses the second factor (EMAIL/SMS/AFAD) for a pending login.
     *
     * @param method - Channel advertised by the challenge picker. Use `AFAD`
     * to open the number-matching approval flow.
     * @returns The selection; for `AFAD` it includes the number to display.
     */
    public selectTwoFactorMethod(method: string) {
        return this.auth.selectTwoFactorMethod(method)
    }

    /**
     * Waits for a number-matching approval started by a CAA login.
     *
     * @param options - Poll timeout and interval.
     * @returns The last polled state; best effort, since Instagram may not
     * expose a dedicated approval endpoint.
     */
    public awaitTwoFactorApproval(
        options: Parameters<AuthCoordinator['awaitTwoFactorApproval']>[0] = {}
    ) {
        return this.auth.awaitTwoFactorApproval(options)
    }

    public async loginBySessionId(sessionId: string): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.loginBySessionId(sessionId)
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
        return result
    }

    public createLoginLink(options: Parameters<AuthCoordinator['createLoginLink']>[0] = {}) {
        return this.auth.createLoginLink(options)
    }

    public getLoginLink(id: string) {
        return this.auth.getLoginLink(id)
    }

    public cancelLoginLink(id: string) {
        return this.auth.cancelLoginLink(id)
    }

    public async completeLoginLink(
        id: string,
        input: Parameters<AuthCoordinator['completeLoginLink']>[1]
    ) {
        await this.init()
        const result = await this.auth.completeLoginLink(id, input)
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result.auth })
        return result
    }

    public async logout(): Promise<void> {
        await this.init()
        await this.realtime.disconnect()
        await this.auth.logout()
        this.currentState = 'logged_out'
        this.safeEmit('connection', {
            status: 'close',
            reason: 'client_logout',
            code: null,
            isLogout: true
        })
    }

    public expose(): Promise<Record<string, unknown>> {
        return this.general.expose()
    }

    public request(
        endpoint: string,
        options?: PrivateRequestOptions
    ): Promise<Record<string, unknown>>
    public request(
        endpoint: string,
        data: Record<string, unknown>,
        options?: Omit<PrivateRequestOptions, 'data'>
    ): Promise<Record<string, unknown>>
    public request(
        endpoint: string,
        optionsOrData: PrivateRequestOptions | Record<string, unknown> = {},
        extra: PrivateRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.api.request(endpoint, normalizeRequestOptions(optionsOrData, extra))
    }

    public getFbnsAuth(): Record<string, unknown> {
        return { ...(this.env.session.fbnsAuth ?? {}) }
    }

    public setFbnsAuth(auth: Record<string, unknown>): void {
        this.env.session.fbnsAuth = { ...auth }
        void this.persistSession()
    }

    public send(
        to: IGRecipient,
        content: IGSendMessageContent,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.send(to, content, options)
    }

    public sendText(
        to: IGRecipient,
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendText(to, text, options)
    }

    public sendReply(
        to: IGRecipient,
        quote: Parameters<MessageCoordinator['sendReply']>[1],
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendReply(to, quote, text, options)
    }

    public sendAudioFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendAudioFromFile(to, filePath, options)
    }

    public sendAudioFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendAudioFromURL(to, url, options)
    }

    public sendImageFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendImageFromFile(to, filePath, options)
    }

    public sendImageFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendImageFromURL(to, url, options)
    }

    public sendVideoFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendVideoFromFile(to, filePath, options)
    }

    public sendVideoFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendVideoFromURL(to, url, options)
    }

    /**
     * Sends any file as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { IGMediaInput } media - Document bytes, path, or stream.
     * @param { IGSendMessageOptions } [options] - Optional send options; use `fileName` and `mimetype` to describe the document.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendDocument(
        to: IGRecipient,
        media: IGMediaInput,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendDocument(to, media, options)
    }

    /**
     * Sends a local file as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } filePath - Local document path to be sent.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendDocumentFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendDocumentFromFile(to, filePath, options)
    }

    /**
     * Downloads a URL and sends it as a Direct document attachment.
     * @param { IGRecipient } to - Recipient thread, user, or user list.
     * @param { string } url - Document URL to download and send.
     * @param { IGSendMessageOptions } [options] - Optional send options.
     * @returns { Promise<IGMessagePublishResult> } Publish result with status and identifiers.
     */
    public sendDocumentFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendDocumentFromURL(to, url, options)
    }

    public sendStickerFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendStickerFromFile(to, filePath, options)
    }

    public sendStickerFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendStickerFromURL(to, url, options)
    }

    public sendCutoutSticker(
        to: IGRecipient,
        stickerPk: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendCutoutSticker(to, stickerPk, options)
    }

    public sendReelsAudioCard(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGReelsAudioCardOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendReelsAudioCard(to, source, options)
    }

    /**
     * Compatibility alias for `sendReelsAudioCard()`. Keeps using the validated
     * Reels audio card.
     *
     * @param to - Thread, user or user list that receives the card.
     * @param source - Audio cluster id or a track returned by `client.notes.directMusicTracks()`.
     * @param options - Send options plus id overrides.
     * @returns Publish result with status and identifiers.
     */
    public sendMusicCard(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGMusicCardOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendMusicCard(to, source, options)
    }

    public uploadSticker(
        source: Parameters<CutoutStickerClient['upload']>[0],
        options: CutoutStickerOptions = {}
    ): Promise<IGStickerUploadResult> {
        return this.message.uploadSticker(source, options)
    }

    public stickerTray(): Promise<Record<string, unknown>> {
        return this.message.stickerTray()
    }

    public sendReaction(
        threadId: string | number,
        messageId: string | number,
        emoji = '❤',
        action: 'created' | 'deleted' = 'created'
    ): Promise<boolean> {
        return this.message.react(threadId, messageId, emoji, action)
    }

    public unsend(threadId: string | number, messageId: string | number): Promise<boolean> {
        return this.message.unsend(threadId, messageId)
    }

    public sendSeen(
        threadId: string | number,
        messageId: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<boolean> {
        return this.message.sendSeen(threadId, messageId, options)
    }

    public sendPasswordReset(
        identifier: string,
        recaptchaChallengeField = ''
    ): Promise<Record<string, unknown>> {
        return this.account.sendPasswordReset(identifier, recaptchaChallengeField)
    }

    public resetPassword(username: string): Promise<Record<string, unknown>> {
        return this.account.resetPassword(username)
    }

    public accountInfo(): Promise<Record<string, unknown>> {
        return this.account.accountInfo()
    }
    public accountEdit(data: Record<string, unknown>): Promise<Record<string, unknown>> {
        return this.account.accountEdit(data)
    }
    public accountSetPrivate(): Promise<boolean> {
        return this.account.accountSetPrivate()
    }
    public accountSetPublic(): Promise<boolean> {
        return this.account.accountSetPublic()
    }
    public accountSecurityInfo(): Promise<Record<string, unknown>> {
        return this.account.accountSecurityInfo()
    }
    public accountSetBiography(biography: string): Promise<boolean> {
        return this.account.accountSetBiography(biography)
    }
    public accountChangePicture(
        pathOrBytes: string | Uint8Array | ArrayBuffer | Buffer
    ): Promise<Record<string, unknown>> {
        return this.account.accountChangePicture(pathOrBytes)
    }
    public sendConfirmEmail(email: string): Promise<Record<string, unknown>> {
        return this.account.sendConfirmEmail(email)
    }
    public confirmEmail(email: string, code: string): Promise<Record<string, unknown>> {
        return this.account.confirmEmail(email, code)
    }
    public sendConfirmPhone(phone: string): Promise<Record<string, unknown>> {
        return this.account.sendConfirmPhone(phone)
    }
    public confirmPhone(
        phone: string,
        code: string,
        hasSmsConsent = false
    ): Promise<Record<string, unknown>> {
        return this.account.confirmPhone(phone, code, hasSmsConsent)
    }
    public newsInbox(markAsSeen = false): Promise<Record<string, unknown>> {
        return this.account.newsInbox(markAsSeen)
    }
    public clipSeen(
        mediaIds: ReadonlyArray<string | number>,
        blendMediaIds: ReadonlyArray<string | number> = [],
        options: { progress?: ReadonlyArray<{ mediaId: string | number; positionMs: number }> } = {}
    ): Promise<boolean> {
        return this.mediaExtras.clipSeen(mediaIds, blendMediaIds, options)
    }
    public clipChangeCover(
        mediaPk: string | number,
        coverPath: string | Uint8Array | ArrayBuffer
    ): Promise<boolean> {
        return this.mediaExtras.clipChangeCover(mediaPk, coverPath)
    }
    public clipDownloadByUrl(url: string, filename = '', folder = ''): Promise<string> {
        return this.mediaExtras.clipDownloadByUrl(url, filename, folder)
    }

    public storyDownload(storyPk: string | number, folder = '.'): Promise<string> {
        return this.stories.download(storyPk, folder)
    }
    public storyDownloadByUrl(url: string, folder = '.', filename?: string): Promise<string> {
        return this.stories.downloadByUrl(url, folder, filename)
    }
    public storyDownloadMany(
        userId: string | number,
        folder = '.',
        amount?: number
    ): Promise<string[]> {
        return this.stories.downloadMany(userId, folder, amount)
    }
    public downloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string> {
        return this.message.downloadVisualMedia(message, folder, filename)
    }
    public tryDownloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string | null> {
        return this.message.tryDownloadVisualMedia(message, folder, filename)
    }

    public markUnread(threadId: string | number): Promise<boolean> {
        return this.message.markUnread(threadId)
    }

    public hideThread(threadId: string | number, moveToSpam = false): Promise<boolean> {
        return this.threads.hide(threadId, moveToSpam)
    }

    public updateThreadTitle(threadId: string | number, title: string): Promise<boolean> {
        return this.threads.updateTitle(threadId, title)
    }

    public muteThread(threadId: string | number, revert = false): Promise<boolean> {
        return this.threads.mute(threadId, revert)
    }

    public unmuteThread(threadId: string | number): Promise<boolean> {
        return this.threads.unmute(threadId)
    }

    public addThreadUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.addUsers(threadId, userIds)
    }

    public removeThreadUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.removeUsers(threadId, userIds)
    }

    public addThreadAdmins(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.addAdmins(threadId, userIds)
    }

    public removeThreadAdmins(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.removeAdmins(threadId, userIds)
    }

    public leaveThread(threadId: string | number): Promise<boolean> {
        return this.threads.leaveThread(threadId)
    }

    public muteThreadMentions(threadId: string | number, revert = false): Promise<boolean> {
        return this.threads.muteMentions(threadId, revert)
    }

    public unmuteThreadMentions(threadId: string | number): Promise<boolean> {
        return this.threads.unmuteMentions(threadId)
    }

    public createThreadGroup(userIds: ReadonlyArray<string | number>, title = ''): Promise<string> {
        return this.threads.createGroup(userIds, title)
    }

    public approveThreadRequest(threadId: string | number): Promise<boolean> {
        return this.threads.requestApprove(threadId)
    }

    /**
     * Reads a thread's current theme without relying on realtime events.
     *
     * @param threadId - Direct thread id.
     * @returns The current theme, or `null` when the thread has none.
     */
    public async threadTheme(threadId: string | number): Promise<IGThreadTheme | null> {
        const thread = await this.threads.thread(threadId, 1)
        return thread.theme
    }

    /** Descriptive alias for `threadTheme`. */
    public getThreadTheme(threadId: string | number): Promise<IGThreadTheme | null> {
        return this.threadTheme(threadId)
    }

    /**
     * Lists the themes Direct offers for a thread (Customize chat → Theme).
     *
     * @returns Themes accepted by `setThreadTheme`.
     */
    public selectableThreadThemes(): Promise<IGSelectableThreadTheme[]> {
        return this.threads.selectableThemes()
    }

    /** Descriptive alias for `selectableThreadThemes`. */
    public listThreadThemes(): Promise<IGSelectableThreadTheme[]> {
        return this.selectableThreadThemes()
    }

    /**
     * Applies a theme to a thread.
     *
     * The theme id must be digits because it becomes a `set_theme` path segment.
     *
     * @param threadId - Direct thread id.
     * @param themeId - Selectable theme id.
     * @returns The applied theme and the raw result.
     */
    public setThreadTheme(
        threadId: string | number,
        themeId: string | number
    ): Promise<IGThreadThemeChangeResult> {
        return this.threads.setTheme(threadId, themeId)
    }

    /** Descriptive alias for `setThreadTheme`. */
    public changeThreadTheme(
        threadId: string | number,
        themeId: string | number
    ): Promise<IGThreadThemeChangeResult> {
        return this.setThreadTheme(threadId, themeId)
    }

    public markOnline(options: MarkOnlineOptions = {}): Promise<MarkOnlineResult> {
        return this.markOnlineUseCase.run(options)
    }

    public typingEffect(
        threadId: string | number,
        options: TypingEffectOptions = {}
    ): Promise<TypingEffectResult> {
        return this.typingEffectUseCase.run(threadId, options)
    }

    public stopTypingEffect(
        threadId: string | number,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        return this.typingEffectUseCase.stop(threadId, clientContext)
    }

    public reactionEffect(
        threadId: string | number,
        itemId: string,
        emoji = '❤',
        options: ReactionEffectOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.reactionEffectUseCase.run(threadId, itemId, emoji, options)
    }

    public upload(
        source: Parameters<MessageCoordinator['upload']>[0],
        options: Parameters<MessageCoordinator['upload']>[1] = {}
    ): Promise<IGMediaUploadResult> {
        return this.message.upload(source, options)
    }

    private syncUserAgent(): void {
        const userAgent = buildUserAgent(this.env.session.deviceSettings, this.env.locale)
        this.env.userAgent = userAgent
        this.env.context.userAgent = userAgent
    }

    private createTransport(kind: 'realtime' | 'fbns'): MqttTransport | undefined {
        const realtime = this.env.options.realtime
        if (!realtime?.host && !realtime?.port && !realtime?.timeoutMs && !this.proxy) {
            return undefined
        }
        const defaults = kind === 'realtime' ? IG_REALTIME_CONSTANTS : IG_FBNS_CONSTANTS
        return new SocketMqttTransport(
            realtime?.host ?? defaults.host,
            realtime?.port ?? 443,
            realtime?.timeoutMs ?? 30_000,
            realtime?.proxy ?? this.proxy
        )
    }

    private safeEmit(event: string, payload: unknown): void {
        try {
            this.emit(event, payload)
        } catch (error) {
            this.env.logger.error('event listener failed', {
                event,
                error: toError(error).message
            })
        }
    }

    /** Warm the session with the same feed checks the Android app performs. */
    private async runPostLoginFlow(): Promise<void> {
        const { session, context } = this.env
        try {
            await this.api.request('feed/reels_tray/', {
                data: {
                    reason: 'cold_start',
                    timezone_offset: String(context.timezoneOffset),
                    tray_session_id: session.uuids.traySessionId,
                    request_id: session.uuids.requestId,
                    page_size: 50,
                    reel_tray_impressions: {},
                    _uuid: session.uuids.uuid
                }
            })
            await this.api.request('feed/timeline/', {
                data: {
                    reason: 'cold_start_fetch',
                    phone_id: session.uuids.phoneId,
                    timezone_offset: String(context.timezoneOffset),
                    device_id: session.uuids.uuid,
                    request_id: session.uuids.requestId,
                    session_id: session.uuids.clientSessionId,
                    bloks_versioning_id: session.deviceSettings.bloksVersioningId,
                    feed_view_info: '[]',
                    is_pull_to_refresh: '0',
                    _uuid: session.uuids.uuid
                }
            })
        } catch (error) {
            this.env.logger.warn('post-login feed flow failed', { error: toError(error).message })
        }
    }

    private async resolveThreadId(userIds: ReadonlyArray<string | number>): Promise<string | null> {
        const response = await this.threads.threadByParticipants(userIds)
        const thread =
            typeof response.thread === 'object' && response.thread !== null
                ? (response.thread as Record<string, unknown>)
                : response
        const value = thread.thread_id ?? response.thread_id ?? thread.id
        return value === undefined || value === null ? null : String(value)
    }

    private async loadSession(): Promise<void> {
        const stored = await this.env.store.load()
        if (!stored) return
        const { session, context } = this.env
        session.username = stored.username
        session.userId = stored.userId
        session.cookies = { ...stored.cookies }
        session.deviceSettings = { ...session.deviceSettings, ...stored.deviceSettings }
        session.uuids = { ...session.uuids, ...stored.uuids }
        session.userAgent = stored.userAgent ?? session.userAgent
        session.authorization = stored.authorization
        session.authorizationData = stored.authorizationData
        session.mid = stored.mid
        session.igURur = stored.igURur
        session.igWwwClaim = stored.igWwwClaim
        session.fbnsAuth = stored.fbnsAuth
        session.realtime = stored.realtime
        for (const key of [
            'usdidPrivateKey',
            'usdid',
            'usdidKid',
            'usdidRegistered',
            'usdidHeader',
            'usdidHeaderExpiresAt',
            'caaAac',
            'caaWaterfallId',
            'twoStepVerificationContext'
        ] as const) {
            if (stored[key] !== undefined) session[key] = stored[key]
        }
        context.cookies = session.cookies
        context.userId = session.userId
        context.authorizationData = session.authorizationData
        context.authorization =
            session.authorization ??
            (session.authorizationData
                ? buildAuthorizationHeader(session.authorizationData)
                : undefined)
        context.token = stored.token ?? session.cookies.csrftoken ?? ''
        context.mid = session.mid
        context.igURur = session.igURur
        context.igWwwClaim = session.igWwwClaim
        context.usdidHeader =
            typeof session.usdidHeader === 'string' ? session.usdidHeader : undefined
        this.env.logger.info('session restored', { userId: session.userId ?? null })
    }

    private async persistSession(): Promise<void> {
        try {
            const { context, session, store } = this.env
            session.authorization = context.authorization
            session.authorizationData = context.authorizationData
            session.token = context.token
            session.mid = context.mid
            session.igURur = context.igURur
            session.igWwwClaim = context.igWwwClaim
            await store.save({ ...session, cookies: { ...context.cookies } })
        } catch (error) {
            this.env.logger.warn('session persistence failed', { error: toError(error).message })
        }
    }
}

/** Public client interface extending the implementation class for plugin events. */
export interface IGClient<TPluginEvents = Record<string, never>> extends IGClientImpl {
    on<K extends keyof (IGClientEventMap & TPluginEvents)>(
        event: K,
        listener: (IGClientEventMap & TPluginEvents)[K]
    ): this
}

export const IGClient = IGClientImpl as unknown as {
    new (options?: IGClientOptions, logger?: Logger): IGClient
}

const DANGEROUS_RECORD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

const stringRecord = (value: unknown): Record<string, string> => {
    const result: Record<string, string> = {}
    for (const [key, item] of Object.entries(asRecord(value))) {
        if (DANGEROUS_RECORD_KEYS.has(key)) continue
        if (typeof item === 'string') result[key] = item
    }
    return result
}

/** Keep the RUR value bare so header builders add exactly one pair of quotes. */
const unquoteRur = (value: string): string => {
    const trimmed = value.trim()
    return trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1)
        : trimmed
}
