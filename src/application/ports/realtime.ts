import type { Logger } from './logger.js'
import type { PrivateRequestOptions } from './private-api.js'
import type { IGRealtimeOptions } from '../../domain/types/client.js'

/** Session state the realtime adapters need from the client aggregate. */
export interface IGRealtimeSession {
    readonly sessionId: string
    readonly userId: string
    readonly userAgent: string
    readonly phoneId: string
    readonly appVersion: string
    readonly locale: string
    readonly androidDeviceId: string
    readonly uuid: string
    readonly csrfToken: string
    readonly proxy?: string
    readonly realtimeOptions?: IGRealtimeOptions
    readonly logger: Logger
    readonly lastJson: Record<string, unknown>
    request(endpoint: string, options?: PrivateRequestOptions): Promise<Record<string, unknown>>
    request(
        endpoint: string,
        data: Record<string, unknown>,
        options?: Omit<PrivateRequestOptions, 'data'>
    ): Promise<Record<string, unknown>>
    emit(event: string, payload: unknown): void
    getFbnsAuth(): Record<string, unknown>
    setFbnsAuth(auth: Record<string, unknown>): void
}
