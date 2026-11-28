import type { Logger } from '../ports/logger.js'
import type { IGRealtimeSession } from '../ports/realtime.js'
import type { IGClientEventMap } from '../../domain/types/events.js'
import {
    FbnsClient,
    FbnsDeviceAuth,
    IGRealtimeClient,
    type MqttTransport
} from '../../infrastructure/realtime/index.js'

export interface RealtimeCoordinatorDependencies {
    readonly session: IGRealtimeSession
    readonly logger: Logger
    createTransport?(kind: 'realtime' | 'fbns'): MqttTransport | undefined
}

/** Application service that owns the MQTToT and FBNS connections. */
export class RealtimeCoordinator {
    private realtimeClient: IGRealtimeClient | null = null
    private fbnsClient: FbnsClient | null = null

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

    public client(): IGRealtimeClient {
        if (!this.realtimeClient) {
            this.realtimeClient = new IGRealtimeClient(
                this.deps.session,
                this.deps.createTransport?.('realtime')
            )
        }
        return this.realtimeClient
    }

    public push(auth?: FbnsDeviceAuth): FbnsClient {
        if (!this.fbnsClient) {
            this.fbnsClient = new FbnsClient(
                this.deps.session,
                this.deps.createTransport?.('fbns'),
                auth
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
        }
        if (options.fbns) {
            const fbns = this.push()
            if (!fbns.connected) await fbns.connect(options.register ?? true)
        }
    }

    public async disconnect(): Promise<void> {
        const errors: Error[] = []
        if (this.realtimeClient?.connected) {
            try {
                await this.realtimeClient.disconnect()
            } catch (error) {
                errors.push(error as Error)
            }
        }
        if (this.fbnsClient?.connected) {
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

    public subscribe(subscriptions: string | Iterable<string>): Promise<void> {
        return this.client().graphQlSubscribe(subscriptions)
    }

    public skywalkerSubscribe(subscriptions: string | Iterable<string>): Promise<void> {
        return this.client().skywalkerSubscribe(subscriptions)
    }

    public irisSubscribe(seqId: number | string, snapshotAtMs: number | string): Promise<void> {
        return this.client().irisSubscribe(seqId, snapshotAtMs)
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

    public readOnce(): Promise<unknown> {
        if (!this.realtimeClient?.connected && !this.fbnsClient?.connected) {
            throw new Error('Realtime client is not connected')
        }
        return this.realtimeClient?.connected
            ? this.realtimeClient.readOnce()
            : (this.fbnsClient?.readOnce() ?? Promise.resolve(null))
    }

    public ping(): Promise<boolean> {
        if (this.realtimeClient?.connected) return this.realtimeClient.ping()
        if (this.fbnsClient?.connected) return this.fbnsClient.ping()
        throw new Error('Realtime client is not connected')
    }
}
