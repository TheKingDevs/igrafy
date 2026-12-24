import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'

export interface MqttTransport {
    connect(): Promise<void>
    send(packet: Buffer): Promise<void>
    recvPacket(): Promise<Buffer>
    disconnect(): Promise<void>
    readonly connected: boolean
    /** Optional hook used by clients to react to unexpected socket failures. */
    onFailure?(listener: (error: Error) => void): () => void
}

/** Minimal MQTT packet framing over TCP/TLS, equivalent to SocketMQTToTTransport. */
export class SocketMqttTransport implements MqttTransport {
    private socket: TLSSocket | null = null
    private buffer = Buffer.alloc(0)
    // Connection epoch: a recvPacket() waiter left over from a previous
    // connection must never consume packets (above all the CONNACK) of
    // the next one, so waiters capture the epoch and fail when it moves.
    private epoch = 0
    private waiters: Array<() => void> = []
    private failure: Error | null = null
    private failureListeners = new Set<(error: Error) => void>()

    public constructor(
        private readonly host: string,
        private readonly port = 443,
        private readonly timeoutMs = 30_000,
        private readonly proxy?: string
    ) {}

    public get connected(): boolean {
        return Boolean(this.socket && !this.socket.destroyed)
    }

    public onFailure(listener: (error: Error) => void): () => void {
        this.failureListeners.add(listener)
        return () => this.failureListeners.delete(listener)
    }

    public async connect(): Promise<void> {
        this.failure = null
        this.epoch += 1
        this.buffer = Buffer.alloc(0)
        this.flushWaiters()
        const rawSocket = this.proxy ? await this.connectThroughProxy() : await this.connectDirect()
        const secure = tlsConnect({
            socket: rawSocket,
            servername: this.host,
            minVersion: 'TLSv1.2'
        })
        this.socket = secure
        secure.setTimeout(this.timeoutMs)
        secure.on('data', (chunk: Buffer) => {
            this.buffer = Buffer.concat([this.buffer, chunk])
            this.flushWaiters()
        })
        secure.on('error', (error: Error) => this.fail(error))
        secure.on('close', () => this.fail(new Error('MQTT socket closed')))

        await new Promise<void>((resolve, reject) => {
            const onError = (error: Error): void => {
                cleanup()
                reject(error)
            }
            const onSecureConnect = (): void => {
                cleanup()
                resolve()
            }
            const cleanup = (): void => {
                secure.off('error', onError)
                secure.off('secureConnect', onSecureConnect)
            }
            secure.once('error', onError)
            secure.once('secureConnect', onSecureConnect)
        })
    }

    private connectDirect(): Promise<Socket> {
        return new Promise((resolve, reject) => {
            const socket = netConnect({ host: this.host, port: this.port })
            socket.setTimeout(this.timeoutMs)
            socket.once('connect', () => resolve(socket))
            socket.once('error', reject)
        })
    }

    /** HTTP CONNECT tunnelling. SOCKS proxies require a custom transport. */
    private connectThroughProxy(): Promise<Socket> {
        return new Promise((resolve, reject) => {
            const url = new URL(this.proxy as string)
            const socket = netConnect({
                host: url.hostname,
                port: Number(url.port || 80)
            })
            let handshake = Buffer.alloc(0)
            const target = `${this.host}:${this.port}`
            const auth = url.username
                ? `Proxy-Authorization: Basic ${Buffer.from(
                      `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
                  ).toString('base64')}\r\n`
                : ''
            socket.once('connect', () => {
                socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth}\r\n`)
            })
            socket.on('data', function onData(chunk: Buffer) {
                handshake = Buffer.concat([handshake, chunk])
                const marker = handshake.indexOf('\r\n\r\n')
                if (marker === -1) return
                const status = handshake.toString('latin1', 0, marker)
                socket.off('data', onData)
                if (!/^HTTP\/1\.[01] 2\d\d/.test(status)) {
                    socket.destroy()
                    reject(new Error(`Proxy CONNECT failed: ${status.split('\r\n')[0]}`))
                    return
                }
                resolve(socket)
            })
            socket.once('error', reject)
        })
    }

    private fail(error: Error): void {
        if (this.failure) return
        this.failure = error
        this.socket?.destroy()
        this.socket = null
        this.flushWaiters()
        for (const listener of this.failureListeners) listener(error)
    }

    private flushWaiters(): void {
        const waiters = this.waiters
        this.waiters = []
        for (const wake of waiters) wake()
    }

    private readPacket(): Buffer | null {
        if (this.buffer.length < 2) return null
        let multiplier = 1
        let remaining = 0
        let offset = 1
        for (;;) {
            if (offset >= this.buffer.length) return null
            const byte = this.buffer[offset++]
            remaining += (byte & 0x7f) * multiplier
            if ((byte & 0x80) === 0) break
            multiplier *= 128
        }
        const size = offset + remaining
        if (this.buffer.length < size) return null
        const packet = this.buffer.subarray(0, size)
        this.buffer = this.buffer.subarray(size)
        return packet
    }

    public async send(packet: Buffer): Promise<void> {
        if (!this.socket) throw new Error('MQTT transport is not connected')
        await new Promise<void>((resolve, reject) => {
            this.socket?.write(packet, (error?: Error | null) =>
                error ? reject(error) : resolve()
            )
        })
    }

    public async recvPacket(): Promise<Buffer> {
        const epoch = this.epoch
        for (;;) {
            if (epoch !== this.epoch) throw new Error('MQTT socket closed')
            if (this.failure) throw this.failure
            const packet = this.readPacket()
            if (packet) return packet
            await new Promise<void>((resolve) => this.waiters.push(resolve))
        }
    }

    public async disconnect(): Promise<void> {
        this.epoch += 1
        this.flushWaiters()
        this.socket?.destroy()
        this.socket = null
    }
}

/** In-memory transport used by tests and by embedders that already own a socket. */
export class MemoryMqttTransport implements MqttTransport {
    public readonly sent: Buffer[] = []
    private readonly incoming: Buffer[] = []
    private listeners: Array<() => void> = []
    private failureListeners = new Set<(error: Error) => void>()
    private failure: Error | null = null
    private isConnected = false
    private epoch = 0

    public get connected(): boolean {
        return this.isConnected
    }

    public onFailure(listener: (error: Error) => void): () => void {
        this.failureListeners.add(listener)
        return () => this.failureListeners.delete(listener)
    }

    /** Simulates a dropped connection; useful for reconnect tests. */
    public fail(error: Error): void {
        this.failure = error
        this.isConnected = false
        this.flushWaiters()
        for (const listener of this.failureListeners) listener(error)
    }

    public async connect(): Promise<void> {
        this.failure = null
        this.epoch += 1
        this.flushWaiters()
        this.isConnected = true
    }

    public async send(packet: Buffer): Promise<void> {
        this.sent.push(packet)
    }

    public push(packet: Buffer): void {
        this.incoming.push(packet)
        this.flushWaiters()
    }

    public async recvPacket(): Promise<Buffer> {
        const epoch = this.epoch
        for (;;) {
            if (epoch !== this.epoch) throw new Error('MQTT socket closed')
            if (this.failure) throw this.failure
            const packet = this.incoming.shift()
            if (packet) return packet
            await new Promise<void>((resolve) => this.listeners.push(resolve))
        }
    }

    public async disconnect(): Promise<void> {
        this.isConnected = false
        this.epoch += 1
        this.flushWaiters()
    }

    private flushWaiters(): void {
        this.listeners.splice(0).forEach((listener) => listener())
    }
}
