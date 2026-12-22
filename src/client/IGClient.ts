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
import type { PrivateApi } from '@infra/http/private-api.js'
import type { PublicApi } from '@infra/http/public-api.js'
import type { GraphQlApi } from '@infra/http/graphql-api.js'
import { ConsoleLogger } from '@infra/logging/console-logger.js'
import { createIGClientDependencies } from './IGClientFactory.js'
import {
    AccountCoordinator,
    AuthCoordinator,
    AuthExtraCoordinator,
    type AuthFlowCoordinator,
    CollectionsCoordinator,
    CommentsCoordinator,
    DirectThreadActionsCoordinator,
    DiscoveryCoordinator,
    ExploreCoordinator,
    FundraiserCoordinator,
    GeneralCoordinator,
    GraphQlHelpersCoordinator,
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
    SignupCoordinator,
    SignupFlowCoordinator,
    StoriesCoordinator,
    ThreadCoordinator,
    TotpCoordinator,
    UsersCoordinator,
    type CaptchaResolveDetails,
    type IGAppProfile,
    type SetAppOptions,
    type SetRetryConfigOptions,
    type TimelineFeedOptions,
    type UsdidRegistrationOutcome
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
import type { CookieScope, SessionData, SessionStore, SessionUuids } from '@domain/types/session.js'
import type { DeviceSettings } from '@domain/types/device.js'
import { resolveRetryConfig, type IGClientOptions } from '@domain/types/client.js'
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
import type {
    IGAuthResult,
    IGCaptchaHandler,
    IGChallengeCodeHandler,
    IGPasswordLoginOptions
} from '@domain/types/auth.js'
import type {
    IGSelectableThreadTheme,
    IGThreadTheme,
    IGThreadThemeChangeResult
} from '@domain/types/thread-theme.js'
import { InstagramError, toError } from '@domain/errors.js'
import {
    asRecord,
    buildAuthorizationHeader,
    countryCodeForCountry,
    countryFromLocale
} from '@shared/utils.js'
import {
    buildUserAgent,
    IG_APP_SETTINGS,
    IG_DEFAULT_APP_VERSION,
    IG_FBNS_CONSTANTS,
    IG_REALTIME_CONSTANTS,
    isCurrentOrNewerAppVersion
} from '@infra/config/constants.js'
import { RuploadClient } from '@infra/media/rupload-client.js'
import {
    CutoutStickerClient,
    type CutoutStickerOptions
} from '@infra/media/cutout-sticker-client.js'
import { SocketMqttTransport, type MqttTransport } from '@infra/realtime/transport.js'

export type IGClientState = 'logged_out' | 'logged_in' | 'connected'

export interface ResolvedEnvironment {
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

/**
 * Dependências de baixo nível do cliente, montadas pela composition root
 * (`createIGClientDependencies` em `./IGClientFactory.js`) e entregues ao
 * construtor. Os coordenadores não fazem parte daqui: são criados sob
 * demanda pelos getters lazy de `IGClientImpl`.
 */
export interface IGClientDependencies {
    readonly env: ResolvedEnvironment
    readonly api: PrivateApi
    readonly publicApi: PublicApi
    readonly graphqlApi: GraphQlApi
    /**
     * Release resources the factory created for this client (built-in HTTP
     * transport pools/sessions/tunnels and a built-in session store).
     * Resources injected by the caller stay the caller's to close. Called
     * by `client.close()`; must be idempotent.
     */
    readonly closeOwnedResources?: () => void | Promise<void>
}

/** Implementation backing the exported `IGClient` interface. */
class IGClientImpl extends EventEmitter implements IGRealtimeSession {
    private readonly env: ResolvedEnvironment
    private readonly api: PrivateApi
    private readonly publicApiImpl: PublicApi
    private readonly graphqlApiImpl: GraphQlApi
    private readyPromise: Promise<void> | null = null
    private readonly closeOwnedResources?: () => void | Promise<void>
    private closePromise: Promise<void> | null = null
    private pendingPersist: Promise<void> | null = null
    private readonly anyListeners = new Set<
        (event: keyof IGClientEventMap | string, payload: unknown) => void
    >()
    private currentState: IGClientState = 'logged_out'
    /** `undefined`: not overridden; `null`: explicitly cleared. */
    private proxyDsn?: string | null
    /** Runtime captcha handler from `setCaptchaHandler`; `null` clears it. */
    private captchaHandlerOverride?: IGCaptchaHandler | null

    // Backing fields dos getters lazy abaixo. Nenhum coordenador é criado no
    // construtor: cada getter instancia o seu na primeira leitura e guarda o
    // resultado (`??=`), mantendo os mesmos nomes públicos de antes.
    private _auth?: AuthCoordinator
    private _authExtra?: AuthExtraCoordinator
    private _totp?: TotpCoordinator
    private _signup?: SignupCoordinator
    private _general?: GeneralCoordinator
    private _message?: MessageCoordinator
    private _threads?: ThreadCoordinator
    private _directExtra?: DirectThreadActionsCoordinator
    private _account?: AccountCoordinator
    private _users?: UsersCoordinator
    private _posts?: PostsCoordinator
    private _comments?: CommentsCoordinator
    private _collections?: CollectionsCoordinator
    private _notes?: NotesCoordinator
    private _stories?: StoriesCoordinator
    private _highlights?: HighlightsCoordinator
    private _instants?: InstantsCoordinator
    private _discovery?: DiscoveryCoordinator
    private _explore?: ExploreCoordinator
    private _fundraiser?: FundraiserCoordinator
    private _notifications?: NotificationsCoordinator
    private _insights?: InsightsCoordinator
    private _mediaUpload?: MediaUploadCoordinator
    private _mediaExtras?: MediaExtrasCoordinator
    private _musicUpload?: MusicUploadCoordinator
    private _misc?: MiscExtrasCoordinator
    private _graphqlHelpers?: GraphQlHelpersCoordinator
    private _relationships?: RelationshipsCoordinator
    private _signupFlow?: SignupFlowCoordinator
    private _realtime?: RealtimeCoordinator
    private _presence?: PresenceCoordinator
    private _markOnlineUseCase?: MarkOnlineUseCase
    private _typingEffectUseCase?: TypingEffectUseCase
    private _reactionEffectUseCase?: ReactionEffectUseCase
    private _uploader?: RuploadClient
    private _stickers?: CutoutStickerClient

    public constructor(dependencies: IGClientDependencies)
    public constructor(options?: IGClientOptions, logger?: Logger)
    public constructor(
        optionsOrDependencies: IGClientOptions | IGClientDependencies = {},
        logger: Logger = new ConsoleLogger('warn')
    ) {
        super()
        // Fonte única da montagem: a factory. O construtor só recebe as
        // dependências (já montadas ou construídas aqui via factory) e liga
        // os callbacks do contexto que precisam desta instância.
        const dependencies = isIGClientDependencies(optionsOrDependencies)
            ? optionsOrDependencies
            : createIGClientDependencies(optionsOrDependencies, logger)
        this.env = dependencies.env
        this.api = dependencies.api
        this.publicApiImpl = dependencies.publicApi
        this.graphqlApiImpl = dependencies.graphqlApi
        this.closeOwnedResources = dependencies.closeOwnedResources
        this.env.context.emit = (event, payload) => this.safeEmit(event, payload)
        this.env.context.onSessionChanged = () => {
            void this.persistSession()
        }
    }

    public get auth(): AuthCoordinator {
        if (this._auth) return this._auth
        const auth = new AuthCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session,
            logger: this.env.logger,
            persist: () => this.persistSession(),
            clearPersistence: () => this.env.store.clear(),
            importSettings: (settings) => this.importSettings(settings),
            resolveChallenge: (challengeUrl, fields) =>
                this.signup.challengeResolve(challengeUrl, fields)
        })
        const captchaHandler =
            this.captchaHandlerOverride !== undefined
                ? this.captchaHandlerOverride
                : this.env.options.captchaHandler
        if (captchaHandler) auth.setCaptchaHandler(captchaHandler)
        this._auth = auth
        return auth
    }

    /**
     * @deprecated Use `client.totp` for TOTP and `client.signup` for signup,
     * checkpoint and password recovery instead.
     */
    public get authExtra(): AuthExtraCoordinator {
        return (this._authExtra ??= new AuthExtraCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session,
            logger: this.env.logger
        }))
    }

    public get totp(): TotpCoordinator {
        return (this._totp ??= new TotpCoordinator())
    }

    public get signup(): SignupCoordinator {
        return (this._signup ??= new SignupCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session,
            logger: this.env.logger
        }))
    }

    /**
     * The CAA flow shared with `client.auth` and `client.login()`: one
     * instance per client, so a second factor left pending by `login()`
     * can be continued here, through `client.auth`, or through the
     * `selectTwoFactorMethod()`/`submitTwoFactorCode()`/
     * `awaitTwoFactorApproval()` shortcuts interchangeably.
     */
    public get authFlow(): AuthFlowCoordinator {
        return this.auth.authFlow
    }

    public get threads(): ThreadCoordinator {
        return (this._threads ??= new ThreadCoordinator({
            api: this.api,
            session: this.env.session,
            logger: this.env.logger
        }))
    }

    /** @deprecated Use `client.misc.expose()` instead. */
    public get general(): GeneralCoordinator {
        return (this._general ??= new GeneralCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session
        }))
    }

    /** @deprecated Use `client.directThreads` instead. */
    public get directExtra(): DirectThreadActionsCoordinator {
        return this.directThreads
    }

    public get directThreads(): DirectThreadActionsCoordinator {
        return (this._directExtra ??= new DirectThreadActionsCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get account(): AccountCoordinator {
        return (this._account ??= new AccountCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get users(): UsersCoordinator {
        return (this._users ??= new UsersCoordinator({
            api: this.api,
            session: this.env.session,
            publicApi: this.publicApiImpl
        }))
    }

    public get posts(): PostsCoordinator {
        return (this._posts ??= new PostsCoordinator({
            api: this.api,
            session: this.env.session,
            publicApi: this.publicApiImpl
        }))
    }

    public get comments(): CommentsCoordinator {
        return (this._comments ??= new CommentsCoordinator({
            api: this.api,
            session: this.env.session,
            publicApi: this.publicApiImpl
        }))
    }

    public get collections(): CollectionsCoordinator {
        return (this._collections ??= new CollectionsCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get notes(): NotesCoordinator {
        return (this._notes ??= new NotesCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get stories(): StoriesCoordinator {
        return (this._stories ??= new StoriesCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session,
            publicApi: this.publicApiImpl
        }))
    }

    public get highlights(): HighlightsCoordinator {
        return (this._highlights ??= new HighlightsCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get instants(): InstantsCoordinator {
        return (this._instants ??= new InstantsCoordinator({
            api: this.api,
            session: this.env.session,
            context: this.env.context
        }))
    }

    public get discovery(): DiscoveryCoordinator {
        return (this._discovery ??= new DiscoveryCoordinator({
            api: this.api,
            session: this.env.session,
            publicApi: this.publicApiImpl
        }))
    }

    public get explore(): ExploreCoordinator {
        return (this._explore ??= new ExploreCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get fundraiser(): FundraiserCoordinator {
        return (this._fundraiser ??= new FundraiserCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get notifications(): NotificationsCoordinator {
        return (this._notifications ??= new NotificationsCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get insights(): InsightsCoordinator {
        return (this._insights ??= new InsightsCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get mediaUpload(): MediaUploadCoordinator {
        return (this._mediaUpload ??= new MediaUploadCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session
        }))
    }

    public get mediaExtras(): MediaExtrasCoordinator {
        return (this._mediaExtras ??= new MediaExtrasCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session
        }))
    }

    public get musicUpload(): MusicUploadCoordinator {
        return (this._musicUpload ??= new MusicUploadCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session
        }))
    }

    /**
     * @deprecated Use `client.graphqlHelpers` for the GraphQL helpers and
     * `AccountConversionService` for account conversion instead.
     */
    public get misc(): MiscExtrasCoordinator {
        return (this._misc ??= new MiscExtrasCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get graphqlHelpers(): GraphQlHelpersCoordinator {
        return (this._graphqlHelpers ??= new GraphQlHelpersCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get relationships(): RelationshipsCoordinator {
        return (this._relationships ??= new RelationshipsCoordinator({
            api: this.api,
            session: this.env.session
        }))
    }

    public get signupFlow(): SignupFlowCoordinator {
        return (this._signupFlow ??= new SignupFlowCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session,
            logger: this.env.logger
        }))
    }

    public get message(): MessageCoordinator {
        return (this._message ??= new MessageCoordinator({
            api: this.api,
            context: this.env.context,
            session: this.env.session,
            logger: this.env.logger,
            uploader: this.uploader,
            stickers: this.stickers,
            maxAttempts: this.env.options.maxAttempts,
            retryDelayMs: this.env.options.retryDelayMs,
            ackTimeoutMs: this.env.options.ackTimeoutMs,
            emit: (event, payload) => this.safeEmit(event, payload),
            resolveThreadId: (userIds) => this.resolveThreadId(userIds)
        }))
    }

    public get realtime(): RealtimeCoordinator {
        return (this._realtime ??= new RealtimeCoordinator({
            session: this,
            logger: this.env.logger,
            createTransport: (kind) => this.createTransport(kind)
        }))
    }

    public get presence(): PresenceCoordinator {
        return (this._presence ??= new PresenceCoordinator(this.threads, this.realtime))
    }

    public get markOnlineUseCase(): MarkOnlineUseCase {
        return (this._markOnlineUseCase ??= new MarkOnlineUseCase(this.realtime, this.presence))
    }

    public get typingEffectUseCase(): TypingEffectUseCase {
        return (this._typingEffectUseCase ??= new TypingEffectUseCase(this.realtime))
    }

    public get reactionEffectUseCase(): ReactionEffectUseCase {
        return (this._reactionEffectUseCase ??= new ReactionEffectUseCase(this.realtime))
    }

    private get uploader(): RuploadClient {
        return (this._uploader ??= new RuploadClient(this.env.context))
    }

    private get stickers(): CutoutStickerClient {
        return (this._stickers ??= new CutoutStickerClient(this.env.context, this.api))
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
        if (this.proxyDsn === null) return undefined
        return (
            this.proxyDsn ??
            resolveRetryConfig(this.env.options).proxy ??
            this.env.options.realtime?.proxy
        )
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

    /**
     * Current `Authorization` header value. Sensitive: never log it.
     * Delegates to `client.auth.authorization()`.
     */
    public authorization(): string {
        return this.auth.authorization()
    }

    /** Copy of the current cookie jar. Sensitive: never log the result. */
    public cookieDict(): Record<string, string> {
        return this.auth.cookieDict()
    }

    /** CSRF token currently attached to private requests. */
    public token(): string {
        return this.auth.token()
    }

    /** Rank token (`{userId}_{uuid}`) used by search/feed ranking params. */
    public rankToken(): string {
        return this.auth.rankToken()
    }

    /** Device identity subset (manufacturer/model/Android version). */
    public device(): ReturnType<AuthCoordinator['device']> {
        return this.auth.device()
    }

    /** Sanitized device-registration outcome of the last CAA preflight. */
    public lastUsdidRegistrationOutcome(): UsdidRegistrationOutcome | undefined {
        return this.auth.lastUsdidRegistrationOutcome()
    }

    /**
     * Serialize the current session plus request-context settings
     * (`country`, `countryCode`, `locale`, `timezoneOffset`,
     * `timezoneName`, `pushDisabled`, `publicUserAgent`,
     * `publicGraphqlUserAgent`, `requestTimeout`, `retries`) to the same
     * shape `importSettings()`/`setSettings()` accept. Contains session
     * credentials: store it like a password.
     */
    public exportSettings(): Record<string, unknown> {
        return this.auth.getSettings()
    }

    /** Alias of {@link exportSettings}; see `client.auth.getSettings()`. */
    public getSettings(): Record<string, unknown> {
        return this.auth.getSettings()
    }

    /** Replace the current settings from an object or JSON string. */
    public setSettings(settings: string | Record<string, unknown>): Promise<boolean> {
        return this.auth.setSettings(settings)
    }

    /** Load settings from a JSON file previously written by `dumpSettings()`. */
    public loadSettings(path: string): Promise<Record<string, unknown>> {
        return this.auth.loadSettings(path)
    }

    /**
     * Write `getSettings()` to a JSON file with owner-only permissions
     * (0600), since the snapshot contains session credentials.
     */
    public dumpSettings(path: string): Promise<boolean> {
        return this.auth.dumpSettings(path)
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
        const data = normalizeSettingsKeys(sanitizeRecord(asRecord(parsed)))
        if (data.version !== undefined && data.version !== 1) {
            throw new InstagramError('Unsupported settings version')
        }

        const { session, context } = this.env
        const previousPhoneId = session.uuids.phoneId
        if (typeof data.username === 'string') session.username = data.username
        if (typeof data.userId === 'string') session.userId = data.userId
        if (data.cookies !== undefined) session.cookies = stringRecord(data.cookies)
        if (data.cookieScopes !== undefined) {
            session.cookieScopes = cookieScopeRecord(data.cookieScopes)
        }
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
            if (typeof data.country !== 'string') {
                const derived = countryFromLocale(data.locale)
                if (derived) {
                    this.env.country = derived
                    context.country = derived
                    session.country = derived
                    if (typeof data.countryCode !== 'number') {
                        const code = countryCodeForCountry(derived)
                        if (code !== undefined) {
                            this.env.countryCode = code
                            context.countryCode = code
                            session.countryCode = code
                        }
                    }
                }
            }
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
            this.env.country = data.country.toUpperCase()
            context.country = this.env.country
        }
        if (typeof data.countryCode === 'number') {
            this.env.countryCode = data.countryCode
            context.countryCode = data.countryCode
        }
        if (typeof data.timezoneOffset === 'number') {
            this.env.timezoneOffset = data.timezoneOffset
            context.timezoneOffset = data.timezoneOffset
        }
        if (typeof data.timezoneName === 'string') {
            context.timezoneName = data.timezoneName
            session.timezoneName = data.timezoneName
        }
        if (typeof data.pushDisabled === 'boolean') {
            context.pushDisabled = data.pushDisabled
            session.pushDisabled = data.pushDisabled
        }
        if (typeof data.publicUserAgent === 'string') {
            context.publicUserAgent = data.publicUserAgent
            session.publicUserAgent = data.publicUserAgent
        }
        if (typeof data.publicGraphqlUserAgent === 'string') {
            context.publicGraphqlUserAgent = data.publicGraphqlUserAgent
            session.publicGraphqlUserAgent = data.publicGraphqlUserAgent
        }
        if (typeof data.requestTimeout === 'number') context.requestTimeout = data.requestTimeout
        if (typeof data.retries === 'number') context.retries = data.retries
        if (typeof data.locale === 'string') session.locale = data.locale
        if (typeof data.country === 'string') session.country = data.country
        if (typeof data.countryCode === 'number') session.countryCode = data.countryCode
        if (typeof data.timezoneOffset === 'number') {
            session.timezoneOffset = data.timezoneOffset
        }
        if (data.fbnsAuth !== undefined) session.fbnsAuth = asRecord(data.fbnsAuth)
        if (data.realtime !== undefined) session.realtime = asRecord(data.realtime)
        // Device identity round-trips with settings; ephemeral CAA state
        // in an imported snapshot is ignored, never restored.
        for (const key of [
            'usdid',
            'usdidKid',
            'usdidPrivateKey',
            'usdidHeader',
            'attestationChallengeNonce',
            'attestationKeyNonce',
            'twoStepVerificationContext'
        ] as const) {
            if (typeof data[key] === 'string') session[key] = data[key]
        }
        if (typeof data.usdidRegistered === 'boolean') {
            session.usdidRegistered = data.usdidRegistered
        }
        if (typeof data.usdidHeaderExpiresAt === 'number') {
            session.usdidHeaderExpiresAt = data.usdidHeaderExpiresAt
        }
        if (session.uuids.phoneId !== previousPhoneId && typeof data.usdidPrivateKey !== 'string') {
            this.clearUsdidIdentity()
        }
        delete session.caaAac
        delete session.caaWaterfallId
        delete (session as Record<string, unknown>).caa_aac
        delete (session as Record<string, unknown>).caa_waterfall_id

        this.env.device = session.deviceSettings
        context.cookies = session.cookies
        context.cookieScopes = session.cookieScopes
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
        context.usdidHeader = session.usdidHeader
        context.usdidHeaderExpiresAt = session.usdidHeaderExpiresAt
        this.env.locale = context.locale
        this.env.country = context.country
        this.env.countryCode = context.countryCode
        const overrideAppVersion =
            typeof data.overrideAppVersion === 'string' ? data.overrideAppVersion : undefined
        if (overrideAppVersion) {
            // An explicit override wins over the imported device profile;
            // known versions bring their coherent versionCode/Bloks pair,
            // unknown ones clear the pair instead of keeping a stale one.
            this.auth.setApp({ appVersion: overrideAppVersion })
            this.env.device = session.deviceSettings
        }
        this.syncUserAgent()
        if (typeof data.userAgent === 'string' && data.userAgent) {
            this.env.userAgent = data.userAgent
            context.userAgent = data.userAgent
        }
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
        const derived = countryFromLocale(locale)
        if (derived) {
            this.env.country = derived
            this.env.context.country = derived
            const code = countryCodeForCountry(derived)
            if (code !== undefined) {
                this.env.countryCode = code
                this.env.context.countryCode = code
            }
        }
        this.syncUserAgent()
        void this.persistSession()
    }

    public setCountry(country: string, countryCode?: number): void {
        this.env.country = country.toUpperCase()
        this.env.context.country = this.env.country
        const code = countryCode ?? countryCodeForCountry(this.env.country)
        if (code !== undefined) {
            this.env.countryCode = code
            this.env.context.countryCode = code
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
        const phoneChanged = uuids.phoneId !== undefined && uuids.phoneId !== session.uuids.phoneId
        session.uuids = { ...session.uuids, ...uuids }
        context.uuids = session.uuids
        if (phoneChanged) {
            // The device identity was registered for the previous phone id;
            // keeping it would pair a new device with a stale registration.
            this.clearUsdidIdentity()
        }
        void this.persistSession()
    }

    private clearUsdidIdentity(): void {
        const { session, context } = this.env
        session.usdid = undefined
        session.usdidKid = undefined
        session.usdidPrivateKey = undefined
        session.usdidRegistered = undefined
        session.usdidHeader = undefined
        session.usdidHeaderExpiresAt = undefined
        session.attestationChallengeNonce = undefined
        session.attestationKeyNonce = undefined
        context.usdidHeader = undefined
        context.usdidHeaderExpiresAt = undefined
    }

    /**
     * Set the proxy for the built-in transports, invalidating pooled
     * HTTP/2 sessions. `undefined` clears it and disables proxying
     * (including environment parity) until a new proxy is set. An
     * injected custom fetch owns its own proxying and is not rewired.
     */
    public setProxy(proxy?: string): void {
        this.proxyDsn = proxy ?? null
        this.env.context.proxyUrl = proxy
        const fetchImpl = this.env.context.fetchImpl as typeof fetch & {
            setProxy?: (proxyUrl?: string) => void
        }
        fetchImpl.setProxy?.(proxy)
    }

    /**
     * Apply an app profile (version, version code, Bloks versioning id) and
     * rebuild the user agent. Delegates to `client.auth.setApp()`; the new
     * device settings are persisted with the session.
     */
    public setApp(app?: IGAppProfile, options: SetAppOptions = {}): boolean {
        const result = this.auth.setApp(app, options)
        this.env.device = this.env.session.deviceSettings
        this.env.userAgent = this.env.context.userAgent
        return result
    }

    /**
     * Set the private-API user agent. An empty value rebuilds it from the
     * device settings and locale; `reset` also regenerates every device
     * identifier. Persisted with the session.
     */
    public setUserAgent(userAgent = '', reset = false): boolean {
        const result = this.auth.setUserAgent(userAgent, reset)
        this.env.userAgent = this.env.context.userAgent
        return result
    }

    /**
     * Apply retry/transport tuning. Request timeout and the retry budget
     * take effect immediately; unsupported transport names and TLS
     * impersonation are rejected instead of being silently ignored.
     */
    public setRetryConfig(options: SetRetryConfigOptions = {}): boolean {
        return this.auth.setRetryConfig(options)
    }

    /**
     * TLS verification is always on for the built-in pinned transport:
     * `true` confirms the default, anything else is rejected. Inject a
     * custom `fetchImpl` to own TLS configuration explicitly.
     */
    public setTlsVerify(verify: boolean | string): boolean {
        return this.auth.setTlsVerify(verify)
    }

    /** Set the numeric country code; persisted with the session. */
    public setCountryCode(countryCode = 1): boolean {
        const result = this.auth.setCountryCode(countryCode)
        this.env.countryCode = this.env.context.countryCode
        return result
    }

    /** Set the IANA timezone name reported to the API; persisted. */
    public setTimezoneName(timezoneName = ''): boolean {
        return this.auth.setTimezoneName(timezoneName)
    }

    /** Report push notifications as disabled (or re-enable); persisted. */
    public setPushDisabled(disabled = true): boolean {
        return this.auth.setPushDisabled(disabled)
    }

    /** Set the `IG-U-RUR` region hint; persisted with the session. */
    public setIgURur(value: string): boolean {
        return this.auth.setIgURur(value)
    }

    /** Set the `X-IG-WWW-Claim` value; persisted with the session. */
    public setIgWwwClaim(value: string): boolean {
        return this.auth.setIgWwwClaim(value)
    }

    /**
     * Install (or clear, with `null`) the default captcha handler used by
     * password login when no per-call handler is supplied. Takes
     * precedence over the constructor `captchaHandler` option.
     */
    public setCaptchaHandler(handler: IGCaptchaHandler | null): void {
        this.captchaHandlerOverride = handler
        this.auth.setCaptchaHandler(handler)
    }

    /**
     * Resolve a captcha challenge through the configured handler.
     *
     * @returns The solution token.
     * @throws CaptchaChallengeRequired when no handler is configured, the
     * handler returns no token, or the handler itself fails.
     */
    public captchaResolve(details: CaptchaResolveDetails = {}): Promise<string> {
        return this.auth.captchaResolve(details)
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

    /**
     * Release everything this client holds open so the process can exit:
     * realtime/FBNS connections (including a pending reconnect), the
     * built-in HTTP transport's pooled sockets, HTTP/2 sessions and proxy
     * tunnels, and a built-in session store handle. A pending session
     * persist is flushed first. This is not a logout: the session stays
     * stored and the client stays usable — later requests and `connect()`
     * reopen what they need lazily.
     *
     * A `fetchImpl` or session store injected as an instance belongs to
     * the caller and is not closed here. Idempotent and safe to call
     * concurrently; failures are logged, never thrown, so `close()` is
     * safe in a `finally` block.
     */
    public close(): Promise<void> {
        if (!this.closePromise) {
            this.closePromise = this.performClose().finally(() => {
                this.closePromise = null
            })
        }
        return this.closePromise
    }

    /** Alias of {@link close}. */
    public dispose(): Promise<void> {
        return this.close()
    }

    private async performClose(): Promise<void> {
        // Only touch realtime if it was ever created: closing a client
        // that never connected must not instantiate coordinators.
        if (this._realtime) {
            await this._realtime.disconnect().catch((error: unknown) => {
                this.env.logger.warn('realtime disconnect on close failed', {
                    error: toError(error).message
                })
            })
        }
        if (this.currentState === 'connected') this.currentState = 'logged_in'
        if (this.readyPromise) await this.readyPromise.catch(() => undefined)
        if (this.pendingPersist) await this.pendingPersist.catch(() => undefined)
        try {
            await this.closeOwnedResources?.()
        } catch (error) {
            this.env.logger.warn('transport close failed', { error: toError(error).message })
        }
    }

    public async login(
        username: string,
        password: string,
        verificationCode = '',
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.login(username, password, verificationCode, {
            ...options,
            challengeCodeHandler:
                options.challengeCodeHandler ?? this.env.options.challengeCodeHandler,
            captchaHandler: options.captchaHandler ?? this.resolveCaptchaHandler()
        })
        await this.runPostLoginFlow(options)
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
        return result
    }

    /**
     * Sign in through the legacy `accounts/login/` endpoint directly,
     * without the CAA flow. `login()` stays the CAA-first entry point; use
     * this only when the CAA flow is unavailable for the account.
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
        await this.init()
        const result = await this.auth.loginLegacy(username, password, verificationCode, {
            ...options,
            challengeCodeHandler:
                options.challengeCodeHandler ?? this.env.options.challengeCodeHandler,
            captchaHandler: options.captchaHandler ?? this.resolveCaptchaHandler()
        })
        await this.runPostLoginFlow(options)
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
    public async selectTwoFactorMethod(method: string) {
        const selection = await this.auth.selectTwoFactorMethod(method)
        if (selection.logged_in) this.currentState = 'logged_in'
        return selection
    }

    /**
     * Submits the code for the second factor selected with
     * `selectTwoFactorMethod()` in the pending login, on the same flow
     * instance that retained the selection state.
     *
     * @param code - Code received on the selected channel (EMAIL/SMS).
     * @returns The submission outcome; `logged_in` is true once the
     * session was issued and persisted. Without a usable pending submit
     * context, `gate` names why no request was emitted.
     */
    public async submitTwoFactorCode(code: string) {
        const result = await this.auth.submitTwoFactorCode(code)
        if (result.logged_in) this.currentState = 'logged_in'
        return result
    }

    /**
     * Waits for a number-matching approval started by a CAA login.
     *
     * @param options - Poll timeout and interval.
     * @returns The last polled state; best effort, since Instagram may not
     * expose a dedicated approval endpoint.
     */
    public async awaitTwoFactorApproval(
        options: Parameters<AuthCoordinator['awaitTwoFactorApproval']>[0] = {}
    ) {
        const result = await this.auth.awaitTwoFactorApproval(options)
        if (result.logged_in === true) this.currentState = 'logged_in'
        return result
    }

    public async loginBySessionId(sessionId: string): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.loginBySessionId(sessionId)
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
        return result
    }

    /**
     * Re-authenticate with the stored identity. A still-valid stored
     * session is returned as-is; otherwise the password must be supplied
     * again — passwords are never persisted.
     */
    public async relogin(
        password?: string,
        options: IGPasswordLoginOptions = {}
    ): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.relogin(password, {
            ...options,
            challengeCodeHandler:
                options.challengeCodeHandler ?? this.env.options.challengeCodeHandler,
            captchaHandler: options.captchaHandler ?? this.resolveCaptchaHandler()
        })
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
        return result
    }

    /**
     * Post-login warm-up the Android app performs: reels tray, then the
     * timeline feed. Returns `true` only when both calls succeed.
     */
    public loginFlow(
        options: { readonly challengeCodeHandler?: IGChallengeCodeHandler } = {}
    ): Promise<boolean> {
        return this.auth.loginFlow({
            challengeCodeHandler:
                options.challengeCodeHandler ?? this.env.options.postLoginChallengeHandler
        })
    }

    /** Fetch the home timeline feed (`feed/timeline/`). */
    public getTimelineFeed(options: TimelineFeedOptions = {}): Promise<Record<string, unknown>> {
        return this.auth.getTimelineFeed(options)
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

    /**
     * @deprecated Use `client.misc.expose()` instead.
     */
    public expose(): Promise<Record<string, unknown>> {
        return this.misc.expose()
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

    /**
     * @deprecated Use `client.message.send(to, content, options)` instead.
     */
    public send(
        to: IGRecipient,
        content: IGSendMessageContent,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.send(to, content, options)
    }

    /**
     * @deprecated Use `client.message.sendText(to, text, options)` instead.
     */
    public sendText(
        to: IGRecipient,
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendText(to, text, options)
    }

    /**
     * @deprecated Use `client.message.sendReply(to, quote, text, options)` instead.
     */
    public sendReply(
        to: IGRecipient,
        quote: Parameters<MessageCoordinator['sendReply']>[1],
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendReply(to, quote, text, options)
    }

    /**
     * @deprecated Use `client.message.sendAudioFromFile(to, filePath, options)` instead.
     */
    public sendAudioFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendAudioFromFile(to, filePath, options)
    }

    /**
     * @deprecated Use `client.message.sendAudioFromURL(to, url, options)` instead.
     */
    public sendAudioFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendAudioFromURL(to, url, options)
    }

    /**
     * @deprecated Use `client.message.sendImageFromFile(to, filePath, options)` instead.
     */
    public sendImageFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendImageFromFile(to, filePath, options)
    }

    /**
     * @deprecated Use `client.message.sendImageFromURL(to, url, options)` instead.
     */
    public sendImageFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendImageFromURL(to, url, options)
    }

    /**
     * @deprecated Use `client.message.sendVideoFromFile(to, filePath, options)` instead.
     */
    public sendVideoFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendVideoFromFile(to, filePath, options)
    }

    /**
     * @deprecated Use `client.message.sendVideoFromURL(to, url, options)` instead.
     */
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
     * @deprecated Use `client.message.sendDocument(to, media, options)` instead.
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
     * @deprecated Use `client.message.sendDocumentFromFile(to, filePath, options)` instead.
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
     * @deprecated Use `client.message.sendDocumentFromURL(to, url, options)` instead.
     */
    public sendDocumentFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendDocumentFromURL(to, url, options)
    }

    /**
     * @deprecated Use `client.message.sendStickerFromFile(to, filePath, options)` instead.
     */
    public sendStickerFromFile(
        to: IGRecipient,
        filePath: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendStickerFromFile(to, filePath, options)
    }

    /**
     * @deprecated Use `client.message.sendStickerFromURL(to, url, options)` instead.
     */
    public sendStickerFromURL(
        to: IGRecipient,
        url: string,
        options: IGSendMessageOptions & CutoutStickerOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendStickerFromURL(to, url, options)
    }

    /**
     * @deprecated Use `client.message.sendCutoutSticker(to, stickerPk, options)` instead.
     */
    public sendCutoutSticker(
        to: IGRecipient,
        stickerPk: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendCutoutSticker(to, stickerPk, options)
    }

    /**
     * @deprecated Use `client.message.sendReelsAudioCard(to, source, options)` instead.
     */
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
     * @deprecated Use `client.message.sendReelsAudioCard(to, source, options)` instead.
     */
    public sendMusicCard(
        to: IGRecipient,
        source: string | number | Record<string, unknown>,
        options: IGSendMessageOptions & IGMusicCardOptions = {}
    ): Promise<IGMessagePublishResult> {
        return this.message.sendMusicCard(to, source, options)
    }

    /**
     * @deprecated Use `client.message.uploadSticker(source, options)` instead.
     */
    public uploadSticker(
        source: Parameters<CutoutStickerClient['upload']>[0],
        options: CutoutStickerOptions = {}
    ): Promise<IGStickerUploadResult> {
        return this.message.uploadSticker(source, options)
    }

    /**
     * @deprecated Use `client.message.stickerTray()` instead.
     */
    public stickerTray(): Promise<Record<string, unknown>> {
        return this.message.stickerTray()
    }

    /**
     * @deprecated Use `client.message.react(threadId, messageId, emoji, action)` instead.
     */
    public sendReaction(
        threadId: string | number,
        messageId: string | number,
        emoji = '❤',
        action: 'created' | 'deleted' = 'created'
    ): Promise<boolean> {
        return this.message.react(threadId, messageId, emoji, action)
    }

    /**
     * @deprecated Use `client.message.unsend(threadId, messageId)` instead.
     */
    public unsend(threadId: string | number, messageId: string | number): Promise<boolean> {
        return this.message.unsend(threadId, messageId)
    }

    /**
     * @deprecated Use `client.message.sendSeen(threadId, messageId, options)` instead.
     */
    public sendSeen(
        threadId: string | number,
        messageId: string | number,
        options: IGSendMessageOptions = {}
    ): Promise<boolean> {
        return this.message.sendSeen(threadId, messageId, options)
    }

    /**
     * @deprecated Use `client.account.sendPasswordReset(identifier, recaptchaChallengeField)` instead.
     */
    public sendPasswordReset(
        identifier: string,
        recaptchaChallengeField = ''
    ): Promise<Record<string, unknown>> {
        return this.account.sendPasswordReset(identifier, recaptchaChallengeField)
    }

    /**
     * @deprecated Use `client.account.resetPassword(username)` instead.
     */
    public resetPassword(username: string): Promise<Record<string, unknown>> {
        return this.account.resetPassword(username)
    }

    /**
     * @deprecated Use `client.account.accountInfo()` instead.
     */
    public accountInfo(): Promise<Record<string, unknown>> {
        return this.account.accountInfo()
    }
    /**
     * @deprecated Use `client.account.accountEdit(data)` instead.
     */
    public accountEdit(data: Record<string, unknown>): Promise<Record<string, unknown>> {
        return this.account.accountEdit(data)
    }
    /**
     * @deprecated Use `client.account.accountSetPrivate()` instead.
     */
    public accountSetPrivate(): Promise<boolean> {
        return this.account.accountSetPrivate()
    }
    /**
     * @deprecated Use `client.account.accountSetPublic()` instead.
     */
    public accountSetPublic(): Promise<boolean> {
        return this.account.accountSetPublic()
    }
    /**
     * @deprecated Use `client.account.accountSecurityInfo()` instead.
     */
    public accountSecurityInfo(): Promise<Record<string, unknown>> {
        return this.account.accountSecurityInfo()
    }
    /**
     * @deprecated Use `client.account.accountSetBiography(biography)` instead.
     */
    public accountSetBiography(biography: string): Promise<boolean> {
        return this.account.accountSetBiography(biography)
    }
    /**
     * @deprecated Use `client.account.accountChangePicture(pathOrBytes)` instead.
     */
    public accountChangePicture(
        pathOrBytes: string | Uint8Array | ArrayBuffer | Buffer
    ): Promise<Record<string, unknown>> {
        return this.account.accountChangePicture(pathOrBytes)
    }
    /**
     * @deprecated Use `client.account.sendConfirmEmail(email)` instead.
     */
    public sendConfirmEmail(email: string): Promise<Record<string, unknown>> {
        return this.account.sendConfirmEmail(email)
    }
    /**
     * @deprecated Use `client.account.confirmEmail(email, code)` instead.
     */
    public confirmEmail(email: string, code: string): Promise<Record<string, unknown>> {
        return this.account.confirmEmail(email, code)
    }
    /**
     * @deprecated Use `client.account.sendConfirmPhone(phone)` instead.
     */
    public sendConfirmPhone(phone: string): Promise<Record<string, unknown>> {
        return this.account.sendConfirmPhone(phone)
    }
    /**
     * @deprecated Use `client.account.confirmPhone(phone, code, hasSmsConsent)` instead.
     */
    public confirmPhone(
        phone: string,
        code: string,
        hasSmsConsent = false
    ): Promise<Record<string, unknown>> {
        return this.account.confirmPhone(phone, code, hasSmsConsent)
    }
    /**
     * @deprecated Use `client.account.newsInbox(markAsSeen)` instead.
     */
    public newsInbox(markAsSeen = false): Promise<Record<string, unknown>> {
        return this.account.newsInbox(markAsSeen)
    }
    /**
     * @deprecated Use `client.mediaExtras.clipSeen(mediaIds, blendMediaIds, options)` instead.
     */
    public clipSeen(
        mediaIds: ReadonlyArray<string | number>,
        blendMediaIds: ReadonlyArray<string | number> = [],
        options: { progress?: ReadonlyArray<{ mediaId: string | number; positionMs: number }> } = {}
    ): Promise<boolean> {
        return this.mediaExtras.clipSeen(mediaIds, blendMediaIds, options)
    }
    /**
     * @deprecated Use `client.mediaExtras.clipChangeCover(mediaPk, coverPath)` instead.
     */
    public clipChangeCover(
        mediaPk: string | number,
        coverPath: string | Uint8Array | ArrayBuffer
    ): Promise<boolean> {
        return this.mediaExtras.clipChangeCover(mediaPk, coverPath)
    }
    /**
     * @deprecated Use `client.mediaExtras.clipDownloadByUrl(url, filename, folder)` instead.
     */
    public clipDownloadByUrl(url: string, filename = '', folder = ''): Promise<string> {
        return this.mediaExtras.clipDownloadByUrl(url, filename, folder)
    }

    /**
     * @deprecated Use `client.stories.download(storyPk, folder)` instead.
     */
    public storyDownload(storyPk: string | number, folder = '.'): Promise<string> {
        return this.stories.download(storyPk, folder)
    }
    /**
     * @deprecated Use `client.stories.downloadByUrl(url, folder, filename)` instead.
     */
    public storyDownloadByUrl(url: string, folder = '.', filename?: string): Promise<string> {
        return this.stories.downloadByUrl(url, folder, filename)
    }
    /**
     * @deprecated Use `client.stories.downloadMany(userId, folder, amount)` instead.
     */
    public storyDownloadMany(
        userId: string | number,
        folder = '.',
        amount?: number
    ): Promise<string[]> {
        return this.stories.downloadMany(userId, folder, amount)
    }
    /**
     * @deprecated Use `client.message.downloadVisualMedia(message, folder, filename)` instead.
     */
    public downloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string> {
        return this.message.downloadVisualMedia(message, folder, filename)
    }
    /**
     * @deprecated Use `client.message.tryDownloadVisualMedia(message, folder, filename)` instead.
     */
    public tryDownloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string | null> {
        return this.message.tryDownloadVisualMedia(message, folder, filename)
    }

    /**
     * @deprecated Use `client.message.markUnread(threadId)` instead.
     */
    public markUnread(threadId: string | number): Promise<boolean> {
        return this.message.markUnread(threadId)
    }

    /**
     * @deprecated Use `client.threads.hide(threadId, moveToSpam)` instead.
     */
    public hideThread(threadId: string | number, moveToSpam = false): Promise<boolean> {
        return this.threads.hide(threadId, moveToSpam)
    }

    /**
     * @deprecated Use `client.threads.updateTitle(threadId, title)` instead.
     */
    public updateThreadTitle(threadId: string | number, title: string): Promise<boolean> {
        return this.threads.updateTitle(threadId, title)
    }

    /**
     * @deprecated Use `client.threads.mute(threadId, revert)` instead.
     */
    public muteThread(threadId: string | number, revert = false): Promise<boolean> {
        return this.threads.mute(threadId, revert)
    }

    /**
     * @deprecated Use `client.threads.unmute(threadId)` instead.
     */
    public unmuteThread(threadId: string | number): Promise<boolean> {
        return this.threads.unmute(threadId)
    }

    /**
     * @deprecated Use `client.threads.addUsers(threadId, userIds)` instead.
     */
    public addThreadUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.addUsers(threadId, userIds)
    }

    /**
     * @deprecated Use `client.threads.removeUsers(threadId, userIds)` instead.
     */
    public removeThreadUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.removeUsers(threadId, userIds)
    }

    /**
     * @deprecated Use `client.threads.addAdmins(threadId, userIds)` instead.
     */
    public addThreadAdmins(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.addAdmins(threadId, userIds)
    }

    /**
     * @deprecated Use `client.threads.removeAdmins(threadId, userIds)` instead.
     */
    public removeThreadAdmins(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        return this.threads.removeAdmins(threadId, userIds)
    }

    /**
     * @deprecated Use `client.threads.leaveThread(threadId)` instead.
     */
    public leaveThread(threadId: string | number): Promise<boolean> {
        return this.threads.leaveThread(threadId)
    }

    /**
     * @deprecated Use `client.threads.muteMentions(threadId, revert)` instead.
     */
    public muteThreadMentions(threadId: string | number, revert = false): Promise<boolean> {
        return this.threads.muteMentions(threadId, revert)
    }

    /**
     * @deprecated Use `client.threads.unmuteMentions(threadId)` instead.
     */
    public unmuteThreadMentions(threadId: string | number): Promise<boolean> {
        return this.threads.unmuteMentions(threadId)
    }

    /**
     * @deprecated Use `client.threads.createGroup(userIds, title)` instead.
     */
    public createThreadGroup(userIds: ReadonlyArray<string | number>, title = ''): Promise<string> {
        return this.threads.createGroup(userIds, title)
    }

    /**
     * @deprecated Use `client.threads.requestApprove(threadId)` instead.
     */
    public approveThreadRequest(threadId: string | number): Promise<boolean> {
        return this.threads.requestApprove(threadId)
    }

    /**
     * Reads a thread's current theme without relying on realtime events.
     *
     * @param threadId - Direct thread id.
     * @returns The current theme, or `null` when the thread has none.
     * @deprecated Use `client.threads.thread(threadId, 1)` and read `.theme` from the result instead.
     */
    public async threadTheme(threadId: string | number): Promise<IGThreadTheme | null> {
        const thread = await this.threads.thread(threadId, 1)
        return thread.theme
    }

    /** Descriptive alias for `threadTheme`.
     * @deprecated Use `client.threads.thread(threadId, 1)` and read `.theme` from the result instead.
     */
    public getThreadTheme(threadId: string | number): Promise<IGThreadTheme | null> {
        return this.threadTheme(threadId)
    }

    /**
     * Lists the themes Direct offers for a thread (Customize chat → Theme).
     *
     * @returns Themes accepted by `setThreadTheme`.
     * @deprecated Use `client.threads.selectableThemes()` instead.
     */
    public selectableThreadThemes(): Promise<IGSelectableThreadTheme[]> {
        return this.threads.selectableThemes()
    }

    /** Descriptive alias for `selectableThreadThemes`.
     * @deprecated Use `client.threads.selectableThemes()` instead.
     */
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
     * @deprecated Use `client.threads.setTheme(threadId, themeId)` instead.
     */
    public setThreadTheme(
        threadId: string | number,
        themeId: string | number
    ): Promise<IGThreadThemeChangeResult> {
        return this.threads.setTheme(threadId, themeId)
    }

    /** Descriptive alias for `setThreadTheme`.
     * @deprecated Use `client.threads.setTheme(threadId, themeId)` instead.
     */
    public changeThreadTheme(
        threadId: string | number,
        themeId: string | number
    ): Promise<IGThreadThemeChangeResult> {
        return this.setThreadTheme(threadId, themeId)
    }

    /**
     * @deprecated Use `client.markOnlineUseCase.run(options)` instead.
     */
    public markOnline(options: MarkOnlineOptions = {}): Promise<MarkOnlineResult> {
        return this.markOnlineUseCase.run(options)
    }

    /**
     * @deprecated Use `client.typingEffectUseCase.run(threadId, options)` instead.
     */
    public typingEffect(
        threadId: string | number,
        options: TypingEffectOptions = {}
    ): Promise<TypingEffectResult> {
        return this.typingEffectUseCase.run(threadId, options)
    }

    /**
     * @deprecated Use `client.typingEffectUseCase.stop(threadId, clientContext)` instead.
     */
    public stopTypingEffect(
        threadId: string | number,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        return this.typingEffectUseCase.stop(threadId, clientContext)
    }

    /**
     * @deprecated Use `client.reactionEffectUseCase.run(threadId, itemId, emoji, options)` instead.
     */
    public reactionEffect(
        threadId: string | number,
        itemId: string,
        emoji = '❤',
        options: ReactionEffectOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.reactionEffectUseCase.run(threadId, itemId, emoji, options)
    }

    /**
     * @deprecated Use `client.message.upload(source, options)` instead.
     */
    public upload(
        source: Parameters<MessageCoordinator['upload']>[0],
        options: Parameters<MessageCoordinator['upload']>[1] = {}
    ): Promise<IGMediaUploadResult> {
        return this.message.upload(source, options)
    }

    /** Runtime `setCaptchaHandler` wins over the constructor option. */
    private resolveCaptchaHandler(): IGCaptchaHandler | undefined {
        return this.captchaHandlerOverride !== undefined
            ? (this.captchaHandlerOverride ?? undefined)
            : this.env.options.captchaHandler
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

    /** Warm the session after login, unless the caller opted out. */
    private async runPostLoginFlow(options: IGPasswordLoginOptions = {}): Promise<void> {
        const enabled = options.postLoginFlow ?? this.env.options.postLoginFlow ?? true
        if (!enabled) return
        try {
            await this.auth.loginFlow({
                challengeCodeHandler:
                    options.postLoginChallengeHandler ?? this.env.options.postLoginChallengeHandler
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
        session.cookieScopes = cookieScopeRecord(stored.cookieScopes)
        session.deviceSettings = { ...session.deviceSettings, ...stored.deviceSettings }
        session.uuids = { ...session.uuids, ...stored.uuids }
        session.userAgent = stored.userAgent ?? session.userAgent
        // A persisted session freezes the app profile it was saved with; when
        // that profile is a known version older than the current default, the
        // server eventually rejects it as out of date even though the device
        // identity (uuids) is still valid. Upgrade only the version trio of
        // known older profiles. A known current version whose stored
        // version code is below the table code is repaired to the table
        // code: a mismatched code (for example a package build number
        // instead of the code the app announces) reads as an old client
        // even with a current appVersion. The same applies to a Bloks id
        // belonging to another known profile: pairing a previous
        // version's id with the current app makes the server skip the new
        // login flow and answer with a fallback marker instead of a
        // session. A caller-supplied custom Bloks id or a higher variant
        // code for a known version is kept, as are unknown versions chosen
        // by the caller.
        const restoredVersion = session.deviceSettings.appVersion
        if (restoredVersion in IG_APP_SETTINGS) {
            const known = IG_APP_SETTINGS[restoredVersion as keyof typeof IG_APP_SETTINGS]
            const older = !isCurrentOrNewerAppVersion(restoredVersion)
            const target = older ? IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION] : known
            const storedCode = Number(session.deviceSettings.versionCode)
            const storedBloks = session.deviceSettings.bloksVersioningId
            const staleBloks =
                storedBloks !== target.bloksVersioningId &&
                Object.values(IG_APP_SETTINGS).some(
                    (profile) => profile.bloksVersioningId === storedBloks
                )
            const incoherent =
                older ||
                !Number.isFinite(storedCode) ||
                storedCode < Number(target.versionCode) ||
                !storedBloks ||
                staleBloks
            if (incoherent) {
                const staleVersionCode = session.deviceSettings.versionCode
                session.deviceSettings = {
                    ...session.deviceSettings,
                    appVersion: target.appVersion,
                    versionCode: target.versionCode,
                    bloksVersioningId:
                        older || staleBloks
                            ? target.bloksVersioningId
                            : storedBloks || target.bloksVersioningId
                }
                if (
                    session.userAgent?.includes(restoredVersion) ||
                    (staleVersionCode && session.userAgent?.includes(staleVersionCode))
                ) {
                    session.userAgent = buildUserAgent(
                        session.deviceSettings,
                        typeof stored.locale === 'string' ? stored.locale : this.env.locale
                    )
                }
            }
        }
        session.authorization = stored.authorization
        session.authorizationData = stored.authorizationData
        session.mid = stored.mid
        session.igURur = stored.igURur ? unquoteRur(stored.igURur) : stored.igURur
        session.igWwwClaim = stored.igWwwClaim
        session.fbnsAuth = stored.fbnsAuth
        session.realtime = stored.realtime
        session.locale = stored.locale
        session.country = stored.country
        session.countryCode = stored.countryCode
        session.timezoneOffset = stored.timezoneOffset
        session.timezoneName = stored.timezoneName
        session.pushDisabled = stored.pushDisabled
        session.publicUserAgent = stored.publicUserAgent
        session.publicGraphqlUserAgent = stored.publicGraphqlUserAgent
        session.requestTimeout = stored.requestTimeout
        session.retries = stored.retries
        for (const key of [
            'usdidPrivateKey',
            'usdid',
            'usdidKid',
            'usdidRegistered',
            'usdidHeader',
            'usdidHeaderExpiresAt',
            'attestationChallengeNonce',
            'attestationKeyNonce',
            'twoStepVerificationContext'
        ] as const) {
            if (stored[key] !== undefined) {
                ;(session as Record<string, unknown>)[key] = stored[key]
            }
        }
        // Identity is restored from the `sessionid` cookie only: the cookie
        // carries the `ds_user_id` prefix (`<id>%3A...`), so a stored user id
        // that disagrees with the cookie is discarded, and without any
        // `sessionid` there is no identity to restore at all — a stale
        // authorization header must never resurrect a logged-out account.
        // A cookie without a parseable prefix keeps the stored id, since
        // some sessionids are opaque.
        const sessionId = session.cookies.sessionid
        const cookieUserId = sessionId ? sessionUserIdFromCookie(sessionId) : undefined
        if (cookieUserId) {
            session.userId = cookieUserId
        } else if (!sessionId) {
            // No session cookie means no identity: discard cookies and
            // identity header state too, keeping only the device profile.
            session.userId = undefined
            session.username = undefined
            session.authorization = undefined
            session.authorizationData = undefined
            session.cookies = {}
            session.cookieScopes = {}
            session.token = ''
            session.mid = undefined
            session.igURur = undefined
            session.igWwwClaim = undefined
            session.fbnsAuth = undefined
        }
        delete session.caaAac
        delete session.caaWaterfallId
        delete (session as Record<string, unknown>).caa_aac
        delete (session as Record<string, unknown>).caa_waterfall_id
        // The request context keeps its own copies of the device identity:
        // point it at the restored session values instead of the fresh uuids
        // generated by the factory, otherwise requests would use a different
        // device than the one the session was saved with.
        context.uuids = session.uuids
        context.device = session.deviceSettings
        this.env.device = session.deviceSettings
        context.cookies = session.cookies
        context.cookieScopes = session.cookieScopes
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
        context.usdidHeaderExpiresAt =
            typeof session.usdidHeaderExpiresAt === 'number'
                ? session.usdidHeaderExpiresAt
                : undefined
        if (typeof stored.locale === 'string') {
            this.env.locale = stored.locale
            context.locale = stored.locale
        }
        if (typeof stored.country === 'string') {
            this.env.country = stored.country.toUpperCase()
            context.country = this.env.country
        } else if (typeof stored.locale === 'string') {
            const derived = countryFromLocale(stored.locale)
            if (derived) {
                this.env.country = derived
                context.country = derived
            }
        }
        if (typeof stored.countryCode === 'number') {
            this.env.countryCode = stored.countryCode
            context.countryCode = stored.countryCode
        }
        if (typeof stored.timezoneOffset === 'number') {
            this.env.timezoneOffset = stored.timezoneOffset
            context.timezoneOffset = stored.timezoneOffset
        }
        if (typeof stored.timezoneName === 'string') context.timezoneName = stored.timezoneName
        if (typeof stored.pushDisabled === 'boolean') context.pushDisabled = stored.pushDisabled
        if (typeof stored.publicUserAgent === 'string') {
            context.publicUserAgent = stored.publicUserAgent
        }
        if (typeof stored.publicGraphqlUserAgent === 'string') {
            context.publicGraphqlUserAgent = stored.publicGraphqlUserAgent
        }
        if (typeof stored.requestTimeout === 'number') {
            context.requestTimeout = stored.requestTimeout
        }
        if (typeof stored.retries === 'number') context.retries = stored.retries
        if (typeof session.userAgent === 'string' && session.userAgent) {
            this.env.userAgent = session.userAgent
            context.userAgent = session.userAgent
        }
        this.env.logger.info('session restored', { userId: session.userId ?? null })
    }

    private persistSession(): Promise<void> {
        // Tracked so `close()` can flush a fire-and-forget persist
        // before releasing the session store.
        const pending = this.persistSessionOnce()
        this.pendingPersist = pending
        void pending.finally(() => {
            if (this.pendingPersist === pending) this.pendingPersist = null
        })
        return pending
    }

    private async persistSessionOnce(): Promise<void> {
        try {
            const { context, session, store } = this.env
            session.authorization = context.authorization
            session.authorizationData = context.authorizationData
            session.token = context.token
            session.mid = context.mid
            session.igURur = context.igURur
            session.igWwwClaim = context.igWwwClaim
            session.locale = context.locale
            session.country = context.country
            session.countryCode = context.countryCode
            session.timezoneOffset = context.timezoneOffset
            if (context.timezoneName !== undefined) session.timezoneName = context.timezoneName
            if (context.pushDisabled !== undefined) session.pushDisabled = context.pushDisabled
            if (context.publicUserAgent !== undefined) {
                session.publicUserAgent = context.publicUserAgent
            }
            if (context.publicGraphqlUserAgent !== undefined) {
                session.publicGraphqlUserAgent = context.publicGraphqlUserAgent
            }
            session.requestTimeout = context.requestTimeout
            session.retries = context.retries
            session.userAgent = context.userAgent
            session.cookieScopes = context.cookieScopes
            session.usdidHeader = context.usdidHeader
            session.usdidHeaderExpiresAt = context.usdidHeaderExpiresAt
            // Ephemeral login-attempt state is never persisted.
            delete session.caaAac
            delete session.caaWaterfallId
            delete (session as Record<string, unknown>).caa_aac
            delete (session as Record<string, unknown>).caa_waterfall_id
            await store.save({
                ...session,
                cookies: { ...context.cookies },
                cookieScopes: { ...(context.cookieScopes ?? {}) }
            })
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
    new (dependencies: IGClientDependencies): IGClient
}

const isIGClientDependencies = (
    value: IGClientOptions | IGClientDependencies
): value is IGClientDependencies =>
    typeof value === 'object' &&
    value !== null &&
    'env' in value &&
    'api' in value &&
    'publicApi' in value &&
    'graphqlApi' in value

const DANGEROUS_RECORD_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

const cookieScopeRecord = (value: unknown): Record<string, CookieScope> => {
    const result: Record<string, CookieScope> = {}
    for (const [name, item] of Object.entries(asRecord(value))) {
        if (DANGEROUS_RECORD_KEYS.has(name)) continue
        const scope = asRecord(item)
        result[name] = {
            ...(typeof scope.domain === 'string' ? { domain: scope.domain } : {}),
            ...(typeof scope.path === 'string' ? { path: scope.path } : {}),
            ...(typeof scope.secure === 'boolean' ? { secure: scope.secure } : {}),
            ...(typeof scope.expiresAt === 'number' ? { expiresAt: scope.expiresAt } : {}),
            ...(typeof scope.hostOnly === 'boolean' ? { hostOnly: scope.hostOnly } : {})
        }
    }
    return result
}

const stringRecord = (value: unknown): Record<string, string> => {
    const result: Record<string, string> = {}
    for (const [key, item] of Object.entries(asRecord(value))) {
        if (DANGEROUS_RECORD_KEYS.has(key)) continue
        if (typeof item === 'string') result[key] = item
    }
    return result
}

/** Keep the RUR value bare; it is sent without quotes. */
const unquoteRur = (value: string): string => {
    const trimmed = value.trim()
    return trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1)
        : trimmed
}

/**
 * Read the `ds_user_id` prefix of a `sessionid` cookie (`<id>%3A...`).
 * Returns `undefined` when the cookie has no parseable numeric prefix.
 */
const sessionUserIdFromCookie = (sessionId: string): string | undefined => {
    const match = /^(\d+)(?:%3A|:)/i.exec(sessionId.trim())
    return match?.[1]
}

/** Snake-case settings keys accepted on import, mapped to camelCase. */
const SETTINGS_KEY_ALIASES: Readonly<Record<string, string>> = {
    user_id: 'userId',
    device_settings: 'deviceSettings',
    cookie_scopes: 'cookieScopes',
    user_agent: 'userAgent',
    authorization_data: 'authorizationData',
    ig_u_rur: 'igURur',
    ig_www_claim: 'igWwwClaim',
    country_code: 'countryCode',
    timezone_offset: 'timezoneOffset',
    timezone_name: 'timezoneName',
    push_disabled: 'pushDisabled',
    public_user_agent: 'publicUserAgent',
    public_graphql_user_agent: 'publicGraphqlUserAgent',
    request_timeout: 'requestTimeout',
    fbns_auth: 'fbnsAuth',
    override_app_version: 'overrideAppVersion',
    usdid_kid: 'usdidKid',
    usdid_private_key: 'usdidPrivateKey',
    usdid_header: 'usdidHeader',
    usdid_registered: 'usdidRegistered',
    usdid_header_expires_at: 'usdidHeaderExpiresAt'
}

const DEVICE_KEY_ALIASES: Readonly<Record<string, string>> = {
    android_version: 'androidVersion',
    android_release: 'androidRelease',
    app_version: 'appVersion',
    version_code: 'versionCode',
    bloks_versioning_id: 'bloksVersioningId'
}

const UUID_KEY_ALIASES: Readonly<Record<string, string>> = {
    phone_id: 'phoneId',
    client_session_id: 'clientSessionId',
    advertising_id: 'advertisingId',
    android_device_id: 'androidDeviceId',
    request_id: 'requestId',
    tray_session_id: 'traySessionId'
}

const remapKeys = (
    record: Record<string, unknown>,
    aliases: Readonly<Record<string, string>>
): Record<string, unknown> => {
    const result: Record<string, unknown> = { ...record }
    for (const [snake, camel] of Object.entries(aliases)) {
        if (result[camel] === undefined && result[snake] !== undefined) {
            result[camel] = result[snake]
        }
        delete result[snake]
    }
    return result
}

/**
 * Accept snake-case settings (the shape other tooling exports) without
 * silently dropping identity fields: user id, device profile and uuids
 * are recognized in either spelling, camelCase winning on conflict.
 */
const normalizeSettingsKeys = (data: Record<string, unknown>): Record<string, unknown> => {
    const result = remapKeys(data, SETTINGS_KEY_ALIASES)
    if (result.deviceSettings !== undefined) {
        result.deviceSettings = remapKeys(asRecord(result.deviceSettings), DEVICE_KEY_ALIASES)
    }
    if (result.uuids !== undefined) {
        result.uuids = remapKeys(asRecord(result.uuids), UUID_KEY_ALIASES)
    }
    if (typeof result.userId === 'number' && Number.isSafeInteger(result.userId)) {
        result.userId = String(result.userId)
    }
    return result
}
