import { EventEmitter } from 'node:events'
import type { Logger } from '../application/ports/logger.js'
import {
    normalizeRequestOptions,
    type PrivateRequestOptions
} from '../application/ports/private-api.js'
import type { IGRealtimeSession } from '../application/ports/realtime.js'
import type { RequestContext } from '../infrastructure/http/private-api.js'
import { PrivateApi } from '../infrastructure/http/private-api.js'
import { ConsoleLogger } from '../infrastructure/logging/console-logger.js'
import {
    AuthCoordinator,
    GeneralCoordinator,
    MessageCoordinator,
    PresenceCoordinator,
    RealtimeCoordinator,
    ThreadCoordinator
} from '../application/coordinators/index.js'
import {
    MarkOnlineUseCase,
    ReactionEffectUseCase,
    TypingEffectUseCase,
    type MarkOnlineOptions,
    type MarkOnlineResult,
    type ReactionEffectOptions,
    type TypingEffectOptions,
    type TypingEffectResult
} from '../application/use-cases/index.js'
import type { IGClientEventMap } from '../domain/types/events.js'
import type { SessionData, SessionStore } from '../domain/types/session.js'
import type { DeviceSettings } from '../domain/types/device.js'
import type { IGClientOptions } from '../domain/types/client.js'
import type {
    IGMediaUploadResult,
    IGSendMessageContent,
    IGSendMessageOptions,
    IGRecipient,
    IGMessagePublishResult,
    IGStickerUploadResult
} from '../domain/types/message.js'
import type { IGAuthResult } from '../domain/types/auth.js'
import { InstagramError, toError } from '../domain/errors.js'
import {
    buildAuthorizationHeader,
    generateAndroidDeviceId,
    generateUuid,
    normalizeDelayRange
} from '../shared/utils.js'
import {
    buildUserAgent,
    IG_API_CONSTANTS,
    IG_DEFAULT_DEVICE
} from '../infrastructure/config/constants.js'
import { FileSessionStore, MemorySessionStore } from '../infrastructure/session/session-store.js'
import { RuploadClient } from '../infrastructure/media/rupload-client.js'
import {
    CutoutStickerClient,
    type CutoutStickerOptions
} from '../infrastructure/media/cutout-sticker-client.js'
import type { MqttTransport } from '../infrastructure/realtime/transport.js'

export type IGClientState = 'logged_out' | 'logged_in' | 'connected'

interface ResolvedEnvironment {
    readonly options: IGClientOptions
    readonly logger: Logger
    readonly store: SessionStore
    readonly device: DeviceSettings
    readonly locale: string
    readonly country: string
    readonly countryCode: number
    readonly timezoneOffset: number
    readonly userAgent: string
    readonly session: SessionData
    readonly context: RequestContext
}

/** Implementation backing the exported `IGClient` interface. */
class IGClientImpl extends EventEmitter implements IGRealtimeSession {
    private readonly env: ResolvedEnvironment
    private readonly api: PrivateApi
    private readyPromise: Promise<void> | null = null
    private currentState: IGClientState = 'logged_out'

    public readonly auth: AuthCoordinator
    public readonly general: GeneralCoordinator
    public readonly message: MessageCoordinator
    public readonly threads: ThreadCoordinator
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
        const store =
            options.sessionStore ??
            (options.sessionPath
                ? new FileSessionStore(options.sessionPath)
                : new MemorySessionStore())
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
            delayRange: normalizeDelayRange(options.delayRange),
            requestTimeout: options.requestTimeout ?? 0,
            retries: options.retries ?? 2,
            navChain: options.navChain,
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
        const uploader = new RuploadClient(context)
        const stickers = new CutoutStickerClient(context, this.api)

        this.auth = new AuthCoordinator({
            api: this.api,
            context,
            session,
            logger,
            persist: () => this.persistSession(),
            clearPersistence: () => store.clear()
        })
        this.threads = new ThreadCoordinator({ api: this.api, session, logger })
        this.general = new GeneralCoordinator({ api: this.api, context, session })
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
        if (event === 'error' && this.listenerCount('error') === 0) {
            this.env.logger.error('unhandled client error', { error: toError(args[0]).message })
            return false
        }
        return super.emit(event, ...args)
    }

    public get lowlevel(): { request: PrivateApi['request'] } {
        return { request: (endpoint, options) => this.api.request(endpoint, options) }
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
        return this.env.options.proxy ?? this.env.options.realtime?.proxy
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
        verificationCode = ''
    ): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.login(username, password, verificationCode)
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
        return result
    }

    public async loginBySessionId(sessionId: string): Promise<IGAuthResult> {
        await this.init()
        const result = await this.auth.loginBySessionId(sessionId)
        this.currentState = 'logged_in'
        this.safeEmit('auth', { ...result })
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

    public uploadSticker(
        source: Parameters<CutoutStickerClient['upload']>[0],
        options: CutoutStickerOptions = {}
    ): Promise<IGStickerUploadResult> {
        return this.message.uploadSticker(source, options)
    }

    public stickerTray(): Promise<Record<string, unknown>> {
        return this.message.stickerTray()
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

    /** Alias kept for callers using the `recognigEffect` name; maps to a Direct reaction. */
    public recognigEffect(
        threadId: string | number,
        itemId: string,
        emoji = '❤',
        options: ReactionEffectOptions = {}
    ): Promise<Record<string, unknown>> {
        return this.reactionEffect(threadId, itemId, emoji, options)
    }

    public upload(
        source: Parameters<MessageCoordinator['upload']>[0],
        options: Parameters<MessageCoordinator['upload']>[1] = {}
    ): Promise<IGMediaUploadResult> {
        return this.message.upload(source, options)
    }

    private createTransport(kind: 'realtime' | 'fbns'): MqttTransport | undefined {
        return undefined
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

/** zapo-js style interface: an interface extending the implementation class. */
export interface IGClient<TPluginEvents = Record<string, never>> extends IGClientImpl {
    on<K extends keyof (IGClientEventMap & TPluginEvents)>(
        event: K,
        listener: (IGClientEventMap & TPluginEvents)[K]
    ): this
}

export const IGClient = IGClientImpl as unknown as {
    new (options?: IGClientOptions, logger?: Logger): IGClient
}
