import type { Logger } from '@application/ports/logger.js'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import type { IGClientEventMap } from '@domain/types/events.js'
import type { FbnsDeviceAuth } from '@infra/realtime/index.js'
import {
    FbnsClient,
    FBNSTopics,
    IGRealtimeClient,
    type MqttTransport
} from '@infra/realtime/index.js'

export interface RealtimeCoordinatorDependencies {
    readonly session: IGRealtimeSession
    readonly logger: Logger
    createTransport?(kind: 'realtime' | 'fbns'): MqttTransport | undefined
}

/** Application service that owns the MQTToT and FBNS connections. */
export class RealtimeCoordinator {
    private realtimeClient: IGRealtimeClient | null = null
    private fbnsClient: FbnsClient | null = null
    private readonly graphQlSubscriptions = new Set<string>()
    private readonly skywalkerSubscriptions = new Set<string>()
    private irisState: {
        readonly seqId: number | string
        readonly snapshotAtMs: number | string
        readonly snapshotAppVersion?: string
    } | null = null
    private directSyncEnabled = false
    private fbnsRegister = true

    public constructor(private readonly deps: RealtimeCoordinatorDependencies) {}

    public get realtime(): IGRealtimeClient | null {
        return this.realtimeClient
    }

    public get fbns(): FbnsClient | null {
        return this.fbnsClient
    }

    public get connected(): boolean {
        return Boolean(this.realtimeClient?.connected || this.fbnsClient?.connected)
    }

    public get reconnecting(): boolean {
        return Boolean(this.realtimeClient?.isReconnecting || this.fbnsClient?.isReconnecting)
    }

    public client(): IGRealtimeClient {
        if (!this.realtimeClient) {
            this.realtimeClient = new IGRealtimeClient(
                this.deps.session,
                this.deps.createTransport?.('realtime'),
                {
                    reconnect: this.deps.session.realtimeOptions,
                    onReconnected: () => this.restoreRealtimeSubscriptions()
                }
            )
        }
        return this.realtimeClient
    }

    public push(auth?: FbnsDeviceAuth): FbnsClient {
        if (!this.fbnsClient) {
            this.fbnsClient = new FbnsClient(
                this.deps.session,
                this.deps.createTransport?.('fbns'),
                auth,
                {
                    reconnect: this.deps.session.realtimeOptions,
                    onReconnected: () => this.restoreFbnsSubscriptions()
                }
            )
        }
        return this.fbnsClient
    }

    public on<K extends keyof IGClientEventMap>(event: K, listener: IGClientEventMap[K]): this
    public on(event: string | symbol, listener: (...args: unknown[]) => void): this
    public on(event: string | symbol, listener: (...args: unknown[]) => void): this {
        this.client().on(event, listener as (...args: unknown[]) => void)
        this.push().on(event, listener as (...args: unknown[]) => void)
        return this
    }

    public async connect(
        options: { readonly fbns?: boolean; readonly register?: boolean } = {}
    ): Promise<void> {
        const realtime = this.client()
        if (!realtime.connected) {
            await realtime.connect()
            await realtime.directSubscribe()
            this.directSyncEnabled = true
        }
        if (options.fbns) {
            const fbns = this.push()
            this.fbnsRegister = options.register ?? true
            if (!fbns.connected) await fbns.connect(this.fbnsRegister)
        }
    }

    public async disconnect(): Promise<void> {
        const errors: Error[] = []
        // A client mid-reconnect is not `connected`, but its backoff and
        // next attempt must still be cancelled, or shutdown waits for (or
        // is undone by) the reconnect loop.
        if (this.realtimeClient?.connected || this.realtimeClient?.isReconnecting) {
            try {
                await this.realtimeClient.disconnect()
            } catch (error) {
                errors.push(error as Error)
            }
        }
        if (this.fbnsClient?.connected || this.fbnsClient?.isReconnecting) {
            try {
                await this.fbnsClient.disconnect()
            } catch (error) {
                errors.push(error as Error)
            }
        }
        if (errors.length)
            this.deps.logger.warn('realtime disconnect failed', {
                errors: errors.map((e) => e.message)
            })
    }

    public async subscribe(subscriptions: string | Iterable<string>): Promise<void> {
        const list = typeof subscriptions === 'string' ? [subscriptions] : [...subscriptions]
        list.forEach((item) => this.graphQlSubscriptions.add(item))
        await this.client().graphQlSubscribe(list)
    }

    public async skywalkerSubscribe(subscriptions: string | Iterable<string>): Promise<void> {
        const list = typeof subscriptions === 'string' ? [subscriptions] : [...subscriptions]
        list.forEach((item) => this.skywalkerSubscriptions.add(item))
        await this.client().skywalkerSubscribe(list)
    }

    public async irisSubscribe(
        seqId: number | string,
        snapshotAtMs: number | string,
        snapshotAppVersion?: string
    ): Promise<void> {
        this.irisState = { seqId, snapshotAtMs, snapshotAppVersion }
        await this.client().irisSubscribe(seqId, snapshotAtMs, snapshotAppVersion)
    }

    private async restoreRealtimeSubscriptions(): Promise<void> {
        const realtime = this.realtimeClient
        if (!realtime?.connected) return
        if (this.directSyncEnabled) await realtime.directSubscribe()
        if (this.graphQlSubscriptions.size) {
            await realtime.graphQlSubscribe([...this.graphQlSubscriptions])
        }
        if (this.skywalkerSubscriptions.size) {
            await realtime.skywalkerSubscribe([...this.skywalkerSubscriptions])
        }
        if (this.irisState) {
            await realtime.irisSubscribe(
                this.irisState.seqId,
                this.irisState.snapshotAtMs,
                this.irisState.snapshotAppVersion
            )
        }
    }

    private async restoreFbnsSubscriptions(): Promise<void> {
        const fbns = this.fbnsClient
        if (!fbns?.connected) return
        await fbns.subscribe(FBNSTopics.MESSAGE)
        if (this.fbnsRegister) {
            const token = await fbns.registerToken()
            const response = await fbns.registerPushToken(token)
            this.deps.session.emit('registered', { token, response })
        }
    }

    public sendText(
        threadId: string | number,
        text: string,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        return this.client().directSendText(threadId, text, clientContext)
    }

    public sendReaction(
        threadId: string | number,
        itemId: string,
        emoji?: string,
        options?: {
            readonly clientContext?: string
            readonly reactionType?: string
            readonly reactionStatus?: string
            readonly targetItemType?: string
        }
    ): Promise<Record<string, unknown>> {
        return this.client().directSendReaction(threadId, itemId, emoji, options)
    }

    public markSeen(threadId: string | number, itemId: string): Promise<Record<string, unknown>> {
        return this.client().directMarkSeen(threadId, itemId)
    }

    public indicateActivity(
        threadId: string | number,
        isActive = true,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        return this.client().directIndicateActivity(threadId, isActive, clientContext)
    }

    public typing(
        threadId: string | number,
        isActive = true,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        return this.indicateActivity(threadId, isActive, clientContext)
    }

    /** Instagram has no literal `mark_online` command; foreground state is the equivalent. */
    public markOnline(keepAliveTimeout = 20): Promise<Record<string, unknown>> {
        return this.client().markOnline(keepAliveTimeout)
    }

    public markOffline(): Promise<Record<string, unknown>> {
        return this.client().markOffline()
    }

    public async readOnce(): Promise<unknown> {
        if (this.realtimeClient?.connected) return await this.realtimeClient.readOnce()
        if (this.fbnsClient?.connected) return await this.fbnsClient.readOnce()
        throw new Error('Realtime client is not connected')
    }

    public ping(): Promise<boolean> {
        if (this.realtimeClient?.connected) return this.realtimeClient.ping()
        if (this.fbnsClient?.connected) return this.fbnsClient.ping()
        throw new Error('Realtime client is not connected')
    }
}
