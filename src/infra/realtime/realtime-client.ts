import { EventEmitter } from 'node:events'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import type { IGRealtimeOptions } from '@domain/types/client.js'
import type { IGClientEventMap, IGDirectRealtimeEvent } from '@domain/types/events.js'
import { toError } from '@domain/errors.js'
import { generateUuid } from '@shared/utils.js'
import { IG_REALTIME_CONSTANTS } from '@infra/config/constants.js'
import {
    compressPayload,
    decodePacket,
    DISCONNECT_PACKET,
    MQTToTTopics,
    parseJsonPayload,
    PINGREQ_PACKET,
    pubackPacket,
    tryDecompressPayload,
    writeConnectPacket,
    writePublishPacket
} from './packets.js'
import { foregroundStateDescriptors, writeThriftObject, type ThriftValue } from './thrift.js'
import { SocketMqttTransport, type MqttTransport } from './transport.js'
import {
    ReconnectPolicy,
    reconnectWait,
    resolvePingIntervalMs,
    resolveReconnectOptions,
    type ReconnectWait
} from './reconnect.js'

export interface IGRealtimeClientOptions {
    readonly reconnect?: IGRealtimeOptions
    readonly onReconnected?: () => Promise<void> | void
}

export interface ForegroundStateInput {
    readonly inForegroundApp?: boolean
    readonly inForegroundDevice?: boolean
    readonly keepAliveTimeout?: number
    readonly subscribeTopics?: readonly string[]
    readonly subscribeGenericTopics?: readonly string[]
    readonly unsubscribeTopics?: readonly string[]
    readonly unsubscribeGenericTopics?: readonly string[]
    readonly requestId?: number
}

const JSON_TOPICS: ReadonlySet<string> = new Set([
    MQTToTTopics.SEND_MESSAGE_RESPONSE,
    MQTToTTopics.IRIS_SUB_RESPONSE,
    MQTToTTopics.REALTIME_SUB,
    MQTToTTopics.MESSAGE_SYNC
])

/**
 * Janela de deduplicacao de eventos `message` do Direct sync.
 *
 * O servidor pode reentregar o mesmo item (replay apos reconexao,
 * patch `add` seguido de `replace`); sem isto o consumidor recebe
 * a mesma mensagem como nova duas vezes e responde duplicado.
 */
export class MessageEventDedup {
    private readonly seen = new Map<string, number>()

    public constructor(
        private readonly maxEntries = 5_000,
        private readonly ttlMs = 10 * 60_000,
        private readonly now: () => number = Date.now
    ) {}

    /** true se a chave e nova; false se ja emitida dentro da janela. */
    public claim(key: string): boolean {
        if (!key) return true
        const at = this.now()
        const previous = this.seen.get(key)
        if (previous !== undefined && at - previous < this.ttlMs) return false
        this.seen.delete(key)
        this.seen.set(key, at)
        while (this.seen.size > this.maxEntries) {
            const oldest = this.seen.keys().next().value
            if (oldest === undefined) break
            this.seen.delete(oldest)
        }
        return true
    }
}

/** Patch de item existente (`replace`/`remove`) nao e mensagem nova. */
export const isNewMessagePatch = (path: unknown, op: unknown): boolean => {
    if (!String(path ?? '').startsWith('/direct_v2/threads/')) return false
    return op === undefined || op === null || op === 'add'
}

const messageEventKey = (threadId: unknown, value: unknown): string => {
    if (!value || typeof value !== 'object') return ''
    const record = value as Record<string, unknown>
    const id = record.item_id ?? record.id ?? record.message_id
    return id === undefined || id === null || id === ''
        ? ''
        : `${String(threadId ?? '')}:${String(id)}`
}

/** Stateful MQTToT session for Direct sync and lightweight Direct commands. */
export class IGRealtimeClient extends EventEmitter {
    private readonly transport: MqttTransport
    private readonly reconnectPolicy: ReconnectPolicy
    private readonly onReconnected?: () => Promise<void> | void
    private readonly unsubscribeFailure: (() => void) | undefined
    private isConnected = false
    private intentionalDisconnect = false
    private reconnecting: Promise<void> | null = null
    private reconnectBackoff: ReconnectWait | null = null
    private packetId = 0
    private readLoopRunning = false
    private pingTimer: ReturnType<typeof setInterval> | undefined
    private readonly messageDedup = new MessageEventDedup()

    public constructor(
        private readonly session: IGRealtimeSession,
        transport?: MqttTransport,
        options: IGRealtimeClientOptions = {}
    ) {
        super()
        this.transport =
            transport ??
            new SocketMqttTransport(IG_REALTIME_CONSTANTS.host, 443, 30_000, session.proxy)
        this.reconnectPolicy = new ReconnectPolicy(
            resolveReconnectOptions(options.reconnect ?? session.realtimeOptions)
        )
        this.onReconnected = options.onReconnected
        this.unsubscribeFailure = this.transport.onFailure?.((error) => {
            void this.handleTransportFailure(error)
        })
    }

    public override on<K extends keyof IGClientEventMap>(
        event: K,
        listener: IGClientEventMap[K]
    ): this
    public override on(event: string | symbol, listener: (...args: unknown[]) => void): this
    public override on(event: string | symbol, listener: (...args: unknown[]) => void): this {
        return super.on(event, listener)
    }

    public get connected(): boolean {
        return this.isConnected
    }

    public get isReconnecting(): boolean {
        return this.reconnecting !== null
    }

    public async connect(): Promise<void> {
        if (this.isConnected) return
        this.intentionalDisconnect = false
        await this.establishConnection('realtime_connected')
    }

    public async disconnect(): Promise<void> {
        this.intentionalDisconnect = true
        this.reconnectBackoff?.wake()
        this.stopReadLoop()
        if (this.reconnecting) await this.reconnecting.catch(() => undefined)
        if (this.isConnected) await this.transport.send(DISCONNECT_PACKET).catch(() => undefined)
        this.isConnected = false
        await this.transport.disconnect().catch(() => undefined)
        this.reconnectPolicy.reset()
        this.emitBoth('connection', {
            status: 'close',
            reason: 'client_disconnected',
            code: null,
            isLogout: false
        })
    }

    /** Detaches transport failure listeners when embedding a client in a short-lived worker. */
    public dispose(): void {
        this.unsubscribeFailure?.()
    }

    private async establishConnection(reason: string): Promise<void> {
        if (this.transport.connected) await this.transport.disconnect().catch(() => undefined)
        await this.transport.connect()
        await this.connectPacket()
        const response = decodePacket(await this.transport.recvPacket())
        if (response.packetType !== 'connack' || response.returnCode !== 0) {
            this.isConnected = false
            throw new Error(
                `Realtime MQTT connect failed: ${response.returnCode ?? response.packetType}`
            )
        }
        this.isConnected = true
        this.reconnectPolicy.noteConnected()
        this.emitBoth('connection', {
            status: 'open',
            reason,
            code: null,
            isLogout: false
        })
        if (this.session.realtimeOptions?.readLoop !== false) this.startReadLoop()
    }

    /** Whether the opt-in background read loop is running. */
    public get readLoopActive(): boolean {
        return this.readLoopRunning
    }

    /**
     * Start dispatching incoming packets in the background (QoS 1 packets
     * are acked, ping responses consumed). Connect starts it by default —
     * without a reader no `message` event can ever fire and without
     * PINGREQ the server closes the socket at the keepalive deadline —
     * unless `realtime.readLoop` is explicitly `false` for callers that
     * drive `readOnce()` themselves. Reconnect resumes it under the same
     * rule. Returns false when already running or not connected.
     */
    public startReadLoop(): boolean {
        if (this.readLoopRunning || !this.isConnected) return false
        this.readLoopRunning = true
        const keepAliveSeconds =
            this.session.realtimeOptions?.keepAliveSeconds ?? IG_REALTIME_CONSTANTS.keepAliveSeconds
        const pingIntervalMs = resolvePingIntervalMs(this.session.realtimeOptions, keepAliveSeconds)
        if (pingIntervalMs > 0) {
            this.pingTimer = setInterval(() => {
                if (this.isConnected) {
                    void this.transport.send(PINGREQ_PACKET).catch((error: unknown) => {
                        void this.handleTransportFailure(error)
                    })
                }
            }, pingIntervalMs)
            this.pingTimer.unref?.()
        }
        void this.runReadLoop()
        return true
    }

    /** Stop the background read loop and its ping timer. */
    public stopReadLoop(): void {
        this.readLoopRunning = false
        if (this.pingTimer) clearInterval(this.pingTimer)
        this.pingTimer = undefined
    }

    private async runReadLoop(): Promise<void> {
        while (this.readLoopRunning && this.isConnected && !this.intentionalDisconnect) {
            try {
                const packet = decodePacket(await this.transport.recvPacket())
                if (!this.readLoopRunning) break
                if (packet.packetType === 'publish' && packet.topic) {
                    this.dispatchPacket(packet.topic, packet.payload)
                    if (packet.qos === 1 && packet.packetId !== undefined) {
                        await this.transport.send(pubackPacket(packet.packetId))
                    }
                }
                // pingresp and other control packets need no dispatch.
            } catch (error) {
                if (!this.readLoopRunning || this.intentionalDisconnect) break
                this.stopReadLoop()
                await this.handleTransportFailure(error)
                break
            }
        }
        this.stopReadLoop()
    }

    private async handleTransportFailure(error: unknown): Promise<void> {
        const failure = toError(error)
        if (this.intentionalDisconnect || this.reconnecting) return
        this.stopReadLoop()
        if (this.isConnected) {
            this.isConnected = false
            this.reconnectPolicy.noteFailure()
            this.emitBoth('connection', {
                status: 'close',
                reason: 'connection_lost',
                code: null,
                isLogout: false,
                error: failure.message
            })
        }
        this.emitBoth('error', failure)
        this.emitBoth('disconnected', {
            status: 'close',
            reason: 'connection_lost',
            code: null,
            isLogout: false,
            error: failure.message
        })
        if (!this.reconnectPolicy.enabled) return
        await this.reconnect(failure)
    }

    private reconnect(error: Error): Promise<void> {
        if (this.reconnecting) return this.reconnecting
        this.reconnecting = this.performReconnect(error).finally(() => {
            this.reconnecting = null
        })
        return this.reconnecting
    }

    private async performReconnect(initialError: Error): Promise<void> {
        let lastError = initialError
        while (!this.intentionalDisconnect && this.reconnectPolicy.shouldRetry()) {
            const attempt = this.reconnectPolicy.nextAttempt
            this.emitBoth('reconnecting', {
                status: 'reconnecting',
                reason: 'connection_lost',
                code: null,
                isLogout: false,
                attempt,
                error: lastError.message
            })
            const wait = this.reconnectPolicy.delayForNext()
            this.reconnectPolicy.advance()
            if (wait) {
                this.reconnectBackoff = reconnectWait(wait)
                await this.reconnectBackoff.promise
                this.reconnectBackoff = null
            }
            if (this.intentionalDisconnect) return
            try {
                await this.establishConnection('realtime_reconnected')
                await Promise.resolve(this.onReconnected?.()).catch((error: unknown) => {
                    this.session.logger.warn('realtime resubscribe failed', {
                        error: toError(error).message
                    })
                })
                this.emitBoth('reconnected', {
                    status: 'reconnected',
                    reason: 'reconnect_succeeded',
                    code: null,
                    isLogout: false,
                    attempt
                })
                return
            } catch (error) {
                lastError = toError(error)
            }
        }
        if (!this.intentionalDisconnect) {
            this.emitBoth('disconnected', {
                status: 'close',
                reason: 'reconnect_failed',
                code: null,
                isLogout: false,
                attempt: this.reconnectPolicy.attemptCount,
                error: lastError.message
            })
        }
    }

    private async withFailureHandling<T>(operation: () => Promise<T>): Promise<T> {
        try {
            return await operation()
        } catch (error) {
            if (this.isConnected) void this.handleTransportFailure(error)
            throw error
        }
    }

    public buildConnection() {
        const sessionId = this.session.sessionId
        if (!sessionId) throw new Error('Login required')
        const deviceId = this.session.phoneId
        if (!deviceId) throw new Error('Client phone_id is required')

        const appVersion = this.session.appVersion
        const userAgent = this.session.userAgent
        return {
            clientIdentifier: deviceId.slice(0, 20),
            clientInfo: {
                userId: Number(this.session.userId),
                userAgent,
                clientCapabilities: 183,
                endpointCapabilities: 0,
                publishFormat: 1,
                noAutomaticForeground: false,
                makeUserAvailableInForeground: true,
                deviceId,
                isInitiallyForeground: true,
                networkType: 1,
                networkSubtype: 0,
                clientMqttSessionId: Date.now() & 0xffffffff,
                subscribeTopics: [...IG_REALTIME_CONSTANTS.subscribeTopics],
                clientType: 'cookie_auth',
                appId: IG_REALTIME_CONSTANTS.appId,
                deviceSecret: '',
                clientStack: 3
            },
            password: `sessionid=${sessionId}`,
            appSpecificInfo: {
                app_version: appVersion,
                'X-IG-Capabilities': '3brTv10=',
                everclear_subscriptions: JSON.stringify({
                    inapp_notification_subscribe_comment: '17899377895239777',
                    inapp_notification_subscribe_comment_mention_and_reply: '17899377895239777',
                    video_call_participant_state_delivery: '17977239895057311',
                    presence_subscribe: '17846944882223835'
                }),
                'User-Agent': userAgent,
                'Accept-Language': this.session.locale.replace('_', '-'),
                platform: 'android',
                ig_mqtt_route: 'django',
                pubsub_msg_type_blacklist: 'direct, typing_type',
                auth_cache_enabled: '0'
            }
        }
    }

    public async connectPacket(): Promise<void> {
        const keepAliveSeconds =
            this.session.realtimeOptions?.keepAliveSeconds ?? IG_REALTIME_CONSTANTS.keepAliveSeconds
        await this.transport.send(writeConnectPacket(this.buildConnection(), keepAliveSeconds))
    }

    public async graphQlSubscribe(subscriptions: string | Iterable<string>): Promise<void> {
        const list = typeof subscriptions === 'string' ? [subscriptions] : [...subscriptions]
        await this.publishJson(MQTToTTopics.REALTIME_SUB, { sub: list })
    }

    public async skywalkerSubscribe(subscriptions: string | Iterable<string>): Promise<void> {
        const list = typeof subscriptions === 'string' ? [subscriptions] : [...subscriptions]
        await this.publishJson(MQTToTTopics.PUBSUB, { sub: list })
    }

    public async irisSubscribe(
        seqId: number | string,
        snapshotAtMs: number | string,
        snapshotAppVersion?: string
    ): Promise<void> {
        await this.publishJson(MQTToTTopics.IRIS_SUB, {
            seq_id: seqId,
            snapshot_at_ms: snapshotAtMs,
            snapshot_app_version: snapshotAppVersion ?? this.session.appVersion
        })
    }

    /** Fetch inbox sync state over HTTP and subscribe to Direct message sync. */
    public async directSubscribe(): Promise<{
        readonly seq_id: unknown
        readonly snapshot_at_ms: unknown
    }> {
        await this.session.request('direct_v2/inbox/')
        const { seq_id: seqId, snapshot_at_ms: snapshotAtMs } = this.session.lastJson
        if (seqId === undefined || snapshotAtMs === undefined) {
            throw new Error('Direct inbox did not return realtime sync state')
        }
        await this.irisSubscribe(seqId as number, snapshotAtMs as number)
        return { seq_id: seqId, snapshot_at_ms: snapshotAtMs }
    }

    public async directSendText(
        threadId: string | number,
        text: string,
        clientContext = generateUuid()
    ): Promise<Record<string, unknown>> {
        return this.publishDirectCommand(
            'send_item',
            threadId,
            { item_type: 'text', text },
            clientContext
        )
    }

    public async directSendReaction(
        threadId: string | number,
        itemId: string,
        emoji = '',
        options: {
            readonly clientContext?: string
            readonly reactionType?: string
            readonly reactionStatus?: string
            readonly targetItemType?: string
        } = {}
    ): Promise<Record<string, unknown>> {
        return this.publishDirectCommand(
            'send_item',
            threadId,
            {
                item_type: 'reaction',
                item_id: itemId,
                node_type: 'item',
                reaction_type: options.reactionType ?? 'like',
                reaction_status: options.reactionStatus ?? 'created',
                target_item_type: options.targetItemType ?? 'text',
                emoji
            },
            options.clientContext ?? generateUuid()
        )
    }

    public async directMarkSeen(
        threadId: string | number,
        itemId: string
    ): Promise<Record<string, unknown>> {
        return this.publishDirectCommand('mark_seen', threadId, { item_id: itemId })
    }

    public async directIndicateActivity(
        threadId: string | number,
        isActive = true,
        clientContext = generateUuid()
    ): Promise<Record<string, unknown>> {
        return this.publishDirectCommand(
            'indicate_activity',
            threadId,
            { activity_status: isActive ? '1' : '0' },
            clientContext
        )
    }

    public async sendForegroundState(
        state: ForegroundStateInput
    ): Promise<Record<string, unknown>> {
        const filtered = Object.fromEntries(
            Object.entries(state).filter(([, value]) => value !== undefined && value !== null)
        ) as Record<string, ThriftValue>
        const payload = Buffer.concat([
            Buffer.from([0x00]),
            writeThriftObject(filtered, foregroundStateDescriptors)
        ])
        await this.publishBytes(MQTToTTopics.FOREGROUND_STATE, compressPayload(payload))
        return filtered
    }

    /** Publish the foreground presence state used by Instagram to mark a device online. */
    public async markOnline(keepAliveTimeout = 20): Promise<Record<string, unknown>> {
        return this.sendForegroundState({
            inForegroundApp: true,
            inForegroundDevice: true,
            keepAliveTimeout
        })
    }

    public async markOffline(): Promise<Record<string, unknown>> {
        return this.sendForegroundState({ inForegroundApp: false, inForegroundDevice: false })
    }

    public async publishJson(topic: string, data: Record<string, unknown>): Promise<void> {
        await this.publishBytes(topic, compressPayload(Buffer.from(JSON.stringify(data))))
    }

    public async readOnce(): Promise<unknown> {
        return this.withFailureHandling(async () => {
            const packet = decodePacket(await this.transport.recvPacket())
            if (packet.packetType !== 'publish' || !packet.topic) return packet
            const parsed = this.dispatchPacket(packet.topic, packet.payload)
            if (packet.qos === 1 && packet.packetId !== undefined) {
                await this.transport.send(pubackPacket(packet.packetId))
            }
            return parsed
        })
    }

    public async ping(maxPackets = 5): Promise<boolean> {
        if (!this.isConnected) throw new Error('Realtime client is not connected')
        return this.withFailureHandling(async () => {
            await this.transport.send(PINGREQ_PACKET)
            for (let index = 0; index < maxPackets; index += 1) {
                const packet = decodePacket(await this.transport.recvPacket())
                if (packet.packetType === 'pingresp') return true
                if (packet.packetType === 'publish' && packet.topic) {
                    this.dispatchPacket(packet.topic, packet.payload)
                    if (packet.qos === 1 && packet.packetId !== undefined) {
                        await this.transport.send(pubackPacket(packet.packetId))
                    }
                } else {
                    return false
                }
            }
            return false
        })
    }

    private emitBoth(event: string, payload: unknown): void {
        if (event === 'error' && this.listenerCount('error') === 0) {
            this.session.logger.error('realtime connection error', {
                error: toError(payload).message
            })
        } else {
            this.emit(event, payload)
        }
        try {
            this.session.emit(event, payload)
        } catch (error) {
            this.session.logger.error('realtime listener failed', { error: toError(error).message })
        }
    }

    private dispatchPacket(topic: string, payload: Buffer): unknown {
        this.session.logger.debug('realtime frame in', { topic, bytes: payload.length })
        this.session.emit('debug_transport_frame_in', { topic, length: payload.length })
        const parsed = JSON_TOPICS.has(topic)
            ? parseJsonFromBody(tryDecompressPayload(payload))
            : parseJsonPayload(payload)
        this.emitBoth('receive', { topic, payload: parsed })

        switch (topic) {
            case MQTToTTopics.SEND_MESSAGE_RESPONSE:
                this.emitBoth('send_response', parsed)
                break
            case MQTToTTopics.IRIS_SUB_RESPONSE:
                this.emitBoth('iris_sub_response', parsed)
                break
            case MQTToTTopics.MESSAGE_SYNC:
                this.dispatchMessageSync(parsed)
                break
            case MQTToTTopics.REALTIME_SUB:
                this.dispatchRealtimeSub(parsed)
                break
            default:
                break
        }
        return parsed
    }

    private dispatchMessageSync(payload: unknown): void {
        if (!Array.isArray(payload)) {
            this.emitBoth('message', payload)
            return
        }
        for (const item of payload) {
            if (!isRecord(item) || !Array.isArray(item.data)) {
                this.emitBoth('iris', item)
                continue
            }
            const meta = Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'data'))
            if (!item.data.length) {
                const wrapper = { message: meta }
                this.emitBoth(item.delta_type === 'deltaNewMessage' ? 'message' : 'iris', wrapper)
                continue
            }
            for (const rawPatch of item.data) {
                if (!isRecord(rawPatch)) {
                    this.emitBoth('iris', { ...meta, data: rawPatch })
                    continue
                }
                const path = rawPatch.path
                const rawValue = rawPatch.value
                if (!path || rawValue === undefined || rawValue === null) {
                    this.emitBoth('iris', { ...meta, ...rawPatch })
                    continue
                }
                const value = parsePatchValue(rawValue)
                const message = {
                    path,
                    op: rawPatch.op,
                    thread_id: threadIdFromPath(String(path)),
                    ...(isRecord(value) ? value : { value })
                }
                const isMessage =
                    isNewMessagePatch(path, rawPatch.op) &&
                    this.messageDedup.claim(messageEventKey(message.thread_id, value))
                this.emitBoth(isMessage ? 'message' : 'thread_update', { ...meta, message })
                this.dispatchDirectRealtimeEvent({ path, op: rawPatch.op, value })
            }
        }
    }

    private dispatchRealtimeSub(payload: unknown): void {
        this.emitBoth('realtime_sub', payload)
        if (!isRecord(payload)) return
        const message = payload.message
        if (typeof message === 'string') {
            this.dispatchDirectRealtimePayload(parseMaybeJson(message))
            return
        }
        if (!isRecord(message) || message.topic !== 'direct') return
        const raw = message.json ?? message.payload
        this.dispatchDirectRealtimePayload(typeof raw === 'string' ? parseMaybeJson(raw) : raw)
    }

    private dispatchDirectRealtimePayload(payload: unknown): void {
        if (!isRecord(payload)) {
            this.dispatchDirectRealtimeEvent({ value: payload })
            return
        }
        if (!Array.isArray(payload.data)) {
            this.dispatchDirectRealtimeEvent(payload)
            return
        }
        const meta = Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'data'))
        for (const item of payload.data) {
            this.dispatchDirectRealtimeEvent(
                isRecord(item) ? { ...meta, ...item } : { ...meta, value: item }
            )
        }
    }

    private dispatchDirectRealtimeEvent(event: Record<string, unknown>): void {
        const normalized: Record<string, unknown> = { ...event }
        if (typeof normalized.value === 'string')
            normalized.value = parseMaybeJson(normalized.value)
        if (normalized.path && !normalized.thread_id) {
            normalized.thread_id = threadIdFromPath(String(normalized.path))
        }
        this.emitBoth('direct', normalized as IGDirectRealtimeEvent)
        const kind = directRealtimeEventKind(normalized)
        if (!kind) return
        this.emitBoth(kind, normalized)
        if (kind === 'typing') {
            const value = JSON.stringify(normalized.value ?? normalized.action ?? '').toLowerCase()
            const active =
                !value.includes('"activity_status":"0"') &&
                !value.includes('false') &&
                !value.includes('stop')
            this.emitBoth(active ? 'typing_start' : 'typing_stop', {
                ...normalized,
                active
            })
        }
        if (kind === 'seen') this.emitBoth('message_seen', normalized)
        if (kind === 'reaction') {
            this.emitBoth('message_reaction', {
                ...normalized,
                emoji: String(normalized.emoji ?? ''),
                action: 'created',
                success: true
            })
        }
        if (kind === 'thread_update') this.emitBoth('thread_update', normalized)
    }

    private async publishDirectCommand(
        action: string,
        threadId: string | number,
        data: Record<string, unknown>,
        clientContext?: string
    ): Promise<Record<string, unknown>> {
        const payload: Record<string, unknown> = { action, thread_id: String(threadId), ...data }
        if (clientContext) payload.client_context = clientContext
        await this.publishJson(MQTToTTopics.SEND_MESSAGE, payload)
        const state: Record<string, unknown> = { thread_id: String(threadId), action }
        if (clientContext) state.client_context = clientContext
        return state
    }

    private async publishBytes(topic: string, payload: Buffer): Promise<void> {
        await this.withFailureHandling(async () => {
            this.packetId += 1
            await this.transport.send(writePublishPacket(topic, payload, 1, this.packetId))
        })
    }
}

export type IGDirectRealtimeEventKind =
    'typing' | 'presence' | 'seen' | 'reaction' | 'thread_update'

export const directRealtimeEventKind = (
    event: Record<string, unknown>
): IGDirectRealtimeEventKind | null => {
    const path = String(event.path ?? '').toLowerCase()
    const action = String(event.action ?? '').toLowerCase()
    const valueText = JSON.stringify(event.value ?? '').toLowerCase()
    if (
        valueText.includes('activity_status') ||
        path.includes('activity_indicator') ||
        path.includes('typing')
    ) {
        return 'typing'
    }
    if (
        path.includes('presence') ||
        valueText.includes('is_active') ||
        valueText.includes('last_active')
    ) {
        return 'presence'
    }
    if (
        action === 'mark_seen' ||
        path.includes('/seen') ||
        path.includes('seen_') ||
        path.includes('read') ||
        valueText.includes('seen')
    ) {
        return 'seen'
    }
    if (path.includes('reaction') || valueText.includes('reaction')) return 'reaction'
    if (action === 'thread_update' || path.includes('thread_update')) return 'thread_update'
    return null
}

export const threadIdFromPath = (path: string): string | null => {
    for (const prefix of ['/direct_v2/threads/', '/direct_v2/inbox/threads/']) {
        if (path.startsWith(prefix)) return path.slice(prefix.length).split('/')[0] ?? null
    }
    return null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && !Buffer.isBuffer(value)

const parseMaybeJson = (value: unknown): unknown => {
    if (typeof value !== 'string') return value
    try {
        return JSON.parse(value)
    } catch {
        return value
    }
}

const parsePatchValue = (value: unknown): unknown => {
    if (typeof value !== 'string') return value
    try {
        return JSON.parse(value)
    } catch {
        return { value }
    }
}

const parseJsonFromBody = (body: Buffer): unknown => {
    try {
        return JSON.parse(body.toString('utf8'))
    } catch {
        return body
    }
}
