/**
 * Shared test factories for coordinator tests.
 *
 * `FakePrivateApi` implements {@link PrivateApiPort} and every coordinator
 * now depends on the port, so tests pass the fake directly with no casts.
 */
import { createNoopLogger } from '@application/ports/logger.js'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort, PrivateRequestOptions } from '@application/ports/private-api.js'
import { normalizeRequestOptions } from '@application/ports/private-api.js'
import type { IGRealtimeSession } from '@application/ports/realtime.js'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'

export interface RecordedRequest {
    readonly endpoint: string
    readonly options: PrivateRequestOptions
}

export type ApiHandler = (
    call: RecordedRequest
) => Record<string, unknown> | Promise<Record<string, unknown>>

const asRecordResponse = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : { status: 'ok', value }

/** In-memory {@link PrivateApiPort} that records every request it receives. */
export class FakePrivateApi implements PrivateApiPort {
    public readonly calls: RecordedRequest[] = []

    public constructor(private readonly handler: ApiHandler = async () => ({ status: 'ok' })) {}

    public headers(_url: string): Record<string, string> {
        return {}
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
    public async request(
        endpoint: string,
        optionsOrData: PrivateRequestOptions | Record<string, unknown> = {},
        extra: PrivateRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const options = normalizeRequestOptions(optionsOrData, extra)
        const call: RecordedRequest = { endpoint, options }
        this.calls.push(call)
        return this.handler(call)
    }
}

/**
 * Builds a recording fake API. Pass a static response object, or a handler
 * that routes by endpoint and returns a different payload per call.
 */
export const makeApi = (
    response: Record<string, unknown> | ApiHandler = { status: 'ok' }
): { api: FakePrivateApi; calls: RecordedRequest[] } => {
    const handler: ApiHandler =
        typeof response === 'function' ? response : async () => asRecordResponse(response)
    const api = new FakePrivateApi(handler)
    return { api, calls: api.calls }
}

export interface SessionOverrides {
    readonly userId?: string
    readonly uuid?: string
    readonly androidDeviceId?: string
}

/** Minimal valid session; override ids when a test needs distinct values. */
export const makeSession = (overrides: SessionOverrides = {}): SessionData => ({
    version: 1,
    cookies: {},
    userId: overrides.userId ?? '42',
    deviceSettings: IG_DEFAULT_DEVICE,
    uuids: {
        phoneId: 'phone-1',
        uuid: overrides.uuid ?? 'uuid-1',
        clientSessionId: 'session-1',
        advertisingId: 'adid-1',
        androidDeviceId: overrides.androidDeviceId ?? 'android-1',
        requestId: 'request-1',
        traySessionId: 'tray-1'
    }
})

/** Request context for coordinators that take the concrete request context. */
export const makeRequestContext = (
    fetchImpl: typeof fetch = fetch,
    logger: Logger = createNoopLogger()
): RequestContext => ({
    domain: 'i.instagram.com',
    locale: 'en_US',
    country: 'US',
    countryCode: 1,
    timezoneOffset: 0,
    userAgent: 'igrafy-test/0.1.0',
    device: IG_DEFAULT_DEVICE,
    uuids: makeSession().uuids,
    cookies: {},
    token: '',
    userId: '42',
    logger,
    fetchImpl,
    requestTimeout: 30_000,
    retries: 0,
    lastJson: {}
})

export interface RealtimeSessionHandle {
    readonly session: IGRealtimeSession
    readonly events: Array<{ event: string; payload: unknown }>
    readonly api: FakePrivateApi
}

/** Fake {@link IGRealtimeSession} whose `request` goes through a FakePrivateApi. */
export const makeRealtimeSession = (
    response: Record<string, unknown> | ApiHandler = { status: 'ok' }
): RealtimeSessionHandle => {
    const { api } = makeApi(response)
    const events: Array<{ event: string; payload: unknown }> = []
    const session: IGRealtimeSession = {
        sessionId: 'session-1',
        userId: '42',
        userAgent: 'igrafy-test/0.1.0',
        phoneId: 'phone-1',
        appVersion: '1.0.0',
        locale: 'en_US',
        androidDeviceId: 'android-1',
        uuid: 'uuid-1',
        csrfToken: 'csrf-1',
        logger: createNoopLogger(),
        lastJson: {},
        request: ((endpoint: string, optionsOrData?: unknown, extra?: unknown) =>
            api.request(
                endpoint,
                optionsOrData as Record<string, unknown>,
                extra as Omit<PrivateRequestOptions, 'data'>
            )) as IGRealtimeSession['request'],
        emit: (event: string, payload: unknown) => {
            events.push({ event, payload })
        },
        getFbnsAuth: () => ({}),
        setFbnsAuth: () => undefined
    }
    return { session, events, api }
}

/** Minimal JPEG header (SOI + SOF0) carrying real dimensions. */
export const jpegBytes = (width = 1080, height = 1350): Buffer => {
    const sof = Buffer.alloc(19)
    sof[0] = 0xff
    sof[1] = 0xd8
    sof[2] = 0xff
    sof[3] = 0xc0
    sof.writeUInt16BE(17, 4)
    sof[6] = 8
    sof.writeUInt16BE(height, 7)
    sof.writeUInt16BE(width, 9)
    sof[11] = 3
    return Buffer.concat([sof, Buffer.from([0xff, 0xd9])])
}

/** Minimal PNG header (signature + IHDR) carrying real dimensions. */
export const pngBytes = (width = 720, height = 720): Buffer => {
    const png = Buffer.alloc(33)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png)
    png.writeUInt32BE(13, 8)
    png.write('IHDR', 12, 'latin1')
    png.writeUInt32BE(width, 16)
    png.writeUInt32BE(height, 20)
    png[24] = 8
    png[25] = 2
    return png
}

/** Minimal GIF header carrying real dimensions. */
export const gifBytes = (width = 480, height = 480): Buffer => {
    const gif = Buffer.alloc(13)
    gif.write('GIF89a', 0, 'latin1')
    gif.writeUInt16LE(width, 6)
    gif.writeUInt16LE(height, 8)
    return gif
}

/** Minimal lossless WebP header (VP8L) carrying real dimensions. */
export const webpBytes = (width = 640, height = 640): Buffer => {
    const webp = Buffer.alloc(25)
    webp.write('RIFF', 0, 'latin1')
    webp.writeUInt32LE(17, 4)
    webp.write('WEBP', 8, 'latin1')
    webp.write('VP8L', 12, 'latin1')
    webp.writeUInt32LE(5, 16)
    webp[20] = 0x2f
    webp.writeUInt32LE((width - 1) | ((height - 1) << 14), 21)
    return webp
}

const mp4Box = (type: string, payload: Buffer): Buffer => {
    const header = Buffer.alloc(8)
    header.writeUInt32BE(payload.length + 8)
    header.write(type, 4, 'latin1')
    return Buffer.concat([header, payload])
}

export interface Mp4FixtureOptions {
    readonly width?: number
    readonly height?: number
    readonly durationMs?: number
    readonly mvhdVersion?: 0 | 1
    readonly tkhdVersion?: 0 | 1
    /** Embedded cover image bytes; `null` builds an MP4 without cover art. */
    readonly cover?: Buffer | null
}

/** Minimal MP4 with mvhd/tkhd metadata and optional embedded cover art. */
export const mp4Bytes = (options: Mp4FixtureOptions = {}): Buffer => {
    const width = options.width ?? 1080
    const height = options.height ?? 1920
    const durationMs = options.durationMs ?? 12_500
    const mvhdVersion = options.mvhdVersion ?? 0
    const tkhdVersion = options.tkhdVersion ?? 0
    const mvhd = Buffer.alloc(mvhdVersion === 1 ? 112 : 100)
    mvhd[0] = mvhdVersion
    if (mvhdVersion === 1) {
        mvhd.writeUInt32BE(1000, 20)
        mvhd.writeBigUInt64BE(BigInt(durationMs), 24)
    } else {
        mvhd.writeUInt32BE(1000, 12)
        mvhd.writeUInt32BE(durationMs, 16)
    }
    const tkhd = Buffer.alloc(tkhdVersion === 1 ? 104 : 92)
    tkhd[0] = tkhdVersion
    const widthOffset = tkhdVersion === 1 ? 88 : 76
    tkhd.writeUInt32BE(width * 65536, widthOffset)
    tkhd.writeUInt32BE(height * 65536, widthOffset + 4)
    const cover = options.cover === undefined ? jpegBytes(width, height) : options.cover
    const children = [mp4Box('mvhd', mvhd), mp4Box('trak', mp4Box('tkhd', tkhd))]
    if (cover) {
        const data = mp4Box('data', Buffer.concat([Buffer.alloc(4), cover]))
        const meta = mp4Box(
            'meta',
            Buffer.concat([Buffer.alloc(4), mp4Box('ilst', mp4Box('covr', data))])
        )
        children.push(mp4Box('udta', meta))
    }
    const ftyp = mp4Box('ftyp', Buffer.from('isom0000isomiso2', 'latin1'))
    return Buffer.concat([ftyp, mp4Box('moov', Buffer.concat(children))])
}
