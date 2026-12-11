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
