import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { IGRealtimeSession } from '../../application/ports/realtime.js'
import { IG_FBNS_CONSTANTS } from '../config/constants.js'
import {
    compressPayload,
    decodePacket,
    DISCONNECT_PACKET,
    FBNSTopics,
    PINGREQ_PACKET,
    pubackPacket,
    tryDecompressPayload,
    writeConnectPacket,
    writePublishPacket,
    writeSubscribePacket,
    type DecodedMQTToTPacket
} from './packets.js'
import { SocketMqttTransport, type MqttTransport } from './transport.js'

export interface FbnsAuthState {
    [key: string]: unknown
    readonly client_id: string
    readonly user_id: number
    readonly password: string
    readonly device_id: string
    readonly device_secret: string
    readonly server_region: string
    readonly region_hint: string
    readonly raw: Record<string, unknown>
}

const EMPTY_AUTH: FbnsAuthState = Object.freeze({
    client_id: '',
    user_id: 0,
    password: '',
    device_id: '',
    device_secret: '',
    server_region: '',
    region_hint: '',
    raw: {}
})

/** Mutable auth holder mirroring aiograpi `FbnsDeviceAuth`. */
export class FbnsDeviceAuth {
    public clientId = ''
    public userId = 0
    public password = ''
    public deviceId = ''
    public deviceSecret = ''
    public serverRegion = ''
    public regionHint = ''
    public raw: Record<string, unknown> = {}

    public static fromSession(session: IGRealtimeSession): FbnsDeviceAuth {
        const stored = session.getFbnsAuth()
        const auth = new FbnsDeviceAuth()
        auth.clientId = String(stored.client_id ?? session.phoneId.slice(0, 20))
        auth.userId = optionalInt(stored.user_id) ?? 0
        auth.password = String(stored.password ?? '')
        auth.deviceId = String(stored.device_id ?? '')
        auth.deviceSecret = String(stored.device_secret ?? '')
        auth.serverRegion = String(stored.server_region ?? '')
        auth.regionHint = String(stored.region_hint ?? '')
        auth.raw = isRecord(stored.raw) ? stored.raw : {}
        return auth
    }

    public read(payload: Buffer | string | Record<string, unknown>): Record<string, unknown> {
        const data = parseAuthPayload(payload)
        this.raw = { ...this.raw, ...data }
        if (data.ck !== undefined) this.userId = optionalInt(data.ck) ?? this.userId
        if (data.cs !== undefined) this.password = String(data.cs ?? '')
        if (data.di !== undefined) {
            this.deviceId = String(data.di ?? '')
            this.clientId = this.deviceId.slice(0, 20)
        }
        if (data.ds !== undefined) this.deviceSecret = String(data.ds ?? '')
        if (data.sr !== undefined) this.serverRegion = String(data.sr ?? '')
        if (data.rc !== undefined) this.regionHint = String(data.rc ?? '')
        return data
    }

    public toSettings(): FbnsAuthState {
        return {
            client_id: this.clientId,
            user_id: this.userId,
            password: this.password,
            device_id: this.deviceId,
            device_secret: this.deviceSecret,
            server_region: this.serverRegion,
            region_hint: this.regionHint,
            raw: this.raw
        }
    }

    public static fromSettings(settings: Record<string, unknown> | undefined): FbnsDeviceAuth {
        if (!settings) return new FbnsDeviceAuth()
        const auth = new FbnsDeviceAuth()
        auth.clientId = String(settings.client_id ?? EMPTY_AUTH.client_id)
        auth.userId = optionalInt(settings.user_id) ?? 0
        auth.password = String(settings.password ?? '')
        auth.deviceId = String(settings.device_id ?? '')
        auth.deviceSecret = String(settings.device_secret ?? '')
        auth.serverRegion = String(settings.server_region ?? '')
        auth.regionHint = String(settings.region_hint ?? '')
        auth.raw = isRecord(settings.raw) ? settings.raw : {}
        return auth
    }
}

/** Stateful FBNS MQTT session for Instagram push notifications. */
export class FbnsClient extends EventEmitter {
    private readonly transport: MqttTransport
    public readonly auth: FbnsDeviceAuth
    private isConnected = false
    private packetId = 0

    public constructor(
        private readonly session: IGRealtimeSession,
        transport?: MqttTransport,
        auth?: FbnsDeviceAuth
    ) {
        super()
        this.transport =
            transport ?? new SocketMqttTransport(IG_FBNS_CONSTANTS.host, 443, 30_000, session.proxy)
        this.auth = auth ?? FbnsDeviceAuth.fromSession(session)
    }

    public get connected(): boolean {
        return this.isConnected
    }

    public async connect(register = true): Promise<void> {
        await this.transport.connect()
        await this.send(this.connectPacket())
        const packet = decodePacket(await this.recvPacket())
        if (packet.packetType !== 'connack' || packet.returnCode !== 0) {
            this.isConnected = false
            throw new Error(`FBNS MQTT connect failed: ${packet.returnCode ?? packet.packetType}`)
        }
        this.auth.read(packet.payload)
        this.saveAuth()
        this.emitBoth('auth', this.auth.toSettings())
        this.isConnected = true

        if (register) {
            await this.subscribe(FBNSTopics.MESSAGE)
            const token = await this.registerToken()
            const response = await this.registerPushToken(token)
            this.emitBoth('registered', { token, response })
        }
    }

    public async disconnect(): Promise<void> {
        try {
            if (this.isConnected) await this.send(DISCONNECT_PACKET).catch(() => undefined)
            await this.transport.disconnect()
        } finally {
            this.isConnected = false
        }
    }

    public buildConnection() {
        const clientId = this.auth.clientId || this.session.phoneId.slice(0, 20)
        if (!clientId) throw new Error('Client phone_id is required')
        const clientInfo: Record<string, string | number | boolean | number[]> = {
            userId: this.auth.userId || Number(this.session.userId),
            userAgent: this.session.userAgent,
            clientCapabilities: 183,
            endpointCapabilities: 128,
            publishFormat: 1,
            noAutomaticForeground: true,
            makeUserAvailableInForeground: false,
            deviceId: this.auth.deviceId,
            isInitiallyForeground: false,
            networkType: 1,
            networkSubtype: 0,
            clientMqttSessionId: Date.now() & 0xffffffff,
            subscribeTopics: [...IG_FBNS_CONSTANTS.subscribeTopics],
            clientType: 'device_auth',
            appId: IG_FBNS_CONSTANTS.appId,
            deviceSecret: this.auth.deviceSecret,
            clientStack: 3,
            anotherUnknown: -1
        }
        if (this.auth.password) clientInfo.fbnsConnectionSecret = this.auth.password
        if (this.auth.deviceId) clientInfo.fbnsDeviceId = this.auth.deviceId
        if (this.auth.deviceSecret) clientInfo.fbnsDeviceSecret = this.auth.deviceSecret
        return {
            clientIdentifier: clientId,
            clientInfo,
            password: this.auth.password
        }
    }

    public connectPacket(): Buffer {
        return writeConnectPacket(this.buildConnection(), IG_FBNS_CONSTANTS.keepAliveSeconds)
    }

    public async subscribe(topic: string): Promise<void> {
        this.packetId += 1
        await this.send(writeSubscribePacket(topic, this.packetId))
    }

    public async registerToken(maxPackets = 10): Promise<string> {
        await this.publishBytes(
            FBNSTopics.REG_REQUEST,
            Buffer.from(
                JSON.stringify({
                    pkg_name: IG_FBNS_CONSTANTS.packageName,
                    appid: IG_FBNS_CONSTANTS.appId
                })
            )
        )
        for (let index = 0; index < maxPackets; index += 1) {
            const packet = decodePacket(await this.recvPacket())
            if (packet.packetType !== 'publish' || !packet.topic) continue
            if (packet.topic === FBNSTopics.REG_RESPONSE) {
                const response = this.parsePacketPayload(packet.payload)
                await this.ack(packet)
                this.emitBoth('reg_response', response)
                const error = isRecord(response) ? response.error : undefined
                if (error) throw new Error(`FBNS registration failed: ${String(error)}`)
                const token = isRecord(response) ? response.token : undefined
                if (!token) throw new Error('FBNS registration response did not include token')
                return String(token)
            }
            this.dispatchPacket(packet.topic, packet.payload)
            await this.ack(packet)
        }
        throw new Error('FBNS registration response was not received')
    }

    public async registerPushToken(token: string): Promise<Record<string, unknown>> {
        return this.session.request(
            'push/register/',
            {
                device_type: 'android_mqtt',
                is_main_push_channel: true,
                device_sub_type: 2,
                device_token: token,
                _csrftoken: this.session.csrfToken,
                guid: this.session.uuid,
                uuid: this.session.uuid,
                users: String(this.session.userId),
                family_device_id: randomUUID()
            },
            { signed: false }
        )
    }

    public async readOnce(): Promise<unknown> {
        const packet = decodePacket(await this.recvPacket())
        if (packet.packetType !== 'publish' || !packet.topic) return packet
        const payload = this.dispatchPacket(packet.topic, packet.payload)
        await this.ack(packet)
        return payload
    }

    public async ping(maxPackets = 5): Promise<boolean> {
        if (!this.isConnected) throw new Error('FBNS client is not connected')
        await this.send(PINGREQ_PACKET)
        for (let index = 0; index < maxPackets; index += 1) {
            const packet = decodePacket(await this.recvPacket())
            if (packet.packetType === 'pingresp') return true
            if (packet.packetType !== 'publish' || !packet.topic) return false
            this.dispatchPacket(packet.topic, packet.payload)
            await this.ack(packet)
        }
        return false
    }

    public dispatchPacket(topic: string, payload: Buffer): unknown {
        let parsed = this.parsePacketPayload(payload)
        if (topic === FBNSTopics.MESSAGE) parsed = this.dispatchFbnsMessage(parsed)
        else if (topic === FBNSTopics.REG_RESPONSE) this.emitBoth('reg_response', parsed)
        else if (topic === FBNSTopics.EXP_LOGGING) this.emitBoth('logging', parsed)
        else if (topic === FBNSTopics.PP) this.emitBoth('pp', parsed)
        else this.emitBoth('message', parsed)
        this.emitBoth('receive', { topic, payload: parsed })
        return parsed
    }

    public dispatchFbnsMessage(payload: unknown): unknown {
        if (!isRecord(payload)) {
            this.emitBoth('message', payload)
            return payload
        }
        let push: unknown = payload.fbpushnotif
        if (push === undefined) {
            this.emitBoth('message', payload)
            return payload
        }
        if (typeof push === 'string') {
            try {
                push = JSON.parse(push)
            } catch {
                push = { value: push }
            }
        }
        this.emitBoth('push', push)
        if (isRecord(push)) {
            const collapseKey = push.collapse_key
            if (collapseKey) this.emitBoth(String(collapseKey), push)
        }
        return push
    }

    public static parsePacketPayload(payload: Buffer): unknown {
        const body = stripLengthPrefixedJson(tryDecompressPayload(payload))
        try {
            return JSON.parse(body.toString('utf8'))
        } catch {
            return body
        }
    }

    private parsePacketPayload(payload: Buffer): unknown {
        return FbnsClient.parsePacketPayload(payload)
    }

    private saveAuth(): void {
        this.session.setFbnsAuth(this.auth.toSettings())
    }

    private emitBoth(event: string, payload: unknown): void {
        this.emit(event, payload)
        this.session.emit(event, payload)
    }

    private async publishBytes(topic: string, payload: Buffer): Promise<void> {
        this.packetId += 1
        await this.send(writePublishPacket(topic, compressPayload(payload), 1, this.packetId))
    }

    private async ack(packet: DecodedMQTToTPacket): Promise<void> {
        if (packet.qos === 1 && packet.packetId !== undefined) {
            await this.send(pubackPacket(packet.packetId))
        }
    }

    private async send(packet: Buffer): Promise<void> {
        await this.transport.send(packet)
    }

    private async recvPacket(): Promise<Buffer> {
        return this.transport.recvPacket()
    }
}

const parseAuthPayload = (
    payload: Buffer | string | Record<string, unknown>
): Record<string, unknown> => {
    if (typeof payload === 'string') {
        if (!payload) return {}
        try {
            return asRecord(JSON.parse(payload))
        } catch {
            return {}
        }
    }
    if (Buffer.isBuffer(payload)) {
        if (!payload.length) return {}
        return asRecord(FbnsClient.parsePacketPayload(payload))
    }
    return { ...payload }
}

const stripLengthPrefixedJson = (payload: Buffer): Buffer => {
    if (payload.length < 3) return payload
    const size = payload.readUInt16BE(0)
    if (size === payload.length - 2 && (payload[2] === 0x7b || payload[2] === 0x5b)) {
        return payload.subarray(2)
    }
    return payload
}

const optionalInt = (value: unknown): number | null => {
    if (value === undefined || value === null || value === '') return null
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && !Buffer.isBuffer(value)

const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
