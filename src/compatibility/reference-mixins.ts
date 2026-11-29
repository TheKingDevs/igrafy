/**
 * Structural aliases for the reference library's class names.
 *
 * The TypeScript client is composed from coordinators instead of Python-style
 * mixins, and native curl/uTLS transports are injected rather than vendored.
 * These aliases keep the reference vocabulary discoverable without claiming a
 * runtime class that does not exist. They are type-only, except for the two
 * enum-like constants, which use `as const` objects (no TypeScript `enum`).
 */
import type { IGClient } from '../client/IGClient.js'
import type { PrivateApi } from '../infrastructure/http/private-api.js'
import type { IGRealtimeClient } from '../infrastructure/realtime/realtime-client.js'
import type { SocketMqttTransport } from '../infrastructure/realtime/transport.js'

/** Minimal shape of an injected HTTP session used by private requests. */
export interface Session {
    readonly cookies?: Record<string, string>
    cookiesDict(): Record<string, string>
    setCookies(cookies: Record<string, string>): void
    setVerify(verify: boolean): void
}

/** Minimal shape of a response returned by an injected HTTP transport. */
export interface CurlResponse {
    readonly status: number
    readonly url: string
    readonly text: () => Promise<string>
    readonly content: Uint8Array
}

/** Injected transport contract replacing the reference native HTTP adapters. */
export interface NativeHttpTransport {
    request(method: string, url: string, options?: Record<string, unknown>): Promise<CurlResponse>
    close?(): void | Promise<void>
}

/** Decoder contract; provide an implementation through the injected transport. */
export interface ZstdDecoder {
    decode(data: Uint8Array): Uint8Array
    flush(): Uint8Array
}

/** Asset descriptor used by native transport build scripts. */
export interface NativeLibraryAsset {
    readonly filename: string
    readonly sha256: string
    readonly url: string
}

/** JSON serialization contract matching the reference encoder. */
export interface InstagrapiJSONEncoder {
    encode(value: unknown): string
}

/** TOTP contract implemented by `clientTotp` and `generateTotp`. */
export interface TOTP {
    generateCode(secret: string, timestampSeconds?: number): string
}

/** Reference challenge channel values, without a TypeScript `enum`. */
export const ChallengeChoice = { SMS: 0, EMAIL: 1 } as const
export type ChallengeChoice = (typeof ChallengeChoice)[keyof typeof ChallengeChoice]

/** Reference note audience values, without a TypeScript `enum`. */
export const NoteAudience = { MUTUAL_FOLLOWERS: 0, CLOSE_FRIENDS: 1 } as const
export type NoteAudience = (typeof NoteAudience)[keyof typeof NoteAudience]

/** Alias for the reference `Client` class. */
export type Client = IGClient

/** Reference realtime client alias. */
export type RealtimeClient = IGRealtimeClient

/** Reference MQTT over uTLS/Thrift transport alias. */
export type SocketMQTToTTransport = SocketMqttTransport

/** Reference HTTP transport aliases; native curl/uTLS is injected, not bundled. */
export type BrowserCurlAdapter = NativeHttpTransport
export type CurlH2Transport = NativeHttpTransport
export type UtlsH2Transport = NativeHttpTransport
export type CurlPrivateSession = Session
export type CurlSession = Session
export type UtlsPrivateSession = Session

/**
 * Every reference mixin maps to the composed client, which exposes the same
 * operations through its coordinators and the `ReferenceClient` facade.
 */
export type AccountMixin = IGClient
export type BloksMixin = IGClient
export type CaptchaHandlerMixin = IGClient
export type ChallengeResolveMixin = IGClient
export type ClientMixin = IGClient
export type ClipMixin = IGClient
export type CollectionMixin = IGClient
export type CommentMixin = IGClient
export type CrossPostingMixin = IGClient
export type DeviceAttestationMixin = IGClient
export type DirectMixin = IGClient
export type DownloadAlbumMixin = IGClient
export type DownloadClipMixin = IGClient
export type DownloadIGTVMixin = IGClient
export type DownloadPhotoMixin = IGClient
export type DownloadVideoMixin = IGClient
export type ExploreMixin = IGClient
export type FbSearchMixin = IGClient
export type FundraiserMixin = IGClient
export type GraphQLRequestMixin = IGClient
export type HashtagMixin = IGClient
export type HighlightMixin = IGClient
export type InsightsMixin = IGClient
export type LocationMixin = IGClient
export type LoginMixin = IGClient
export type MediaMixin = IGClient
export type MultipleAccountsMixin = IGClient
export type NoteMixin = IGClient
export type NotificationMixin = IGClient
export type PasswordMixin = IGClient
export type PostLoginFlowMixin = IGClient
export type PreLoginFlowMixin = IGClient
export type PrivateRequestMixin = IGClient
export type ProfilePublicMixin = IGClient
export type PublicRequestMixin = IGClient
export type RealtimeMixin = IGClient
export type ReelsMixin = IGClient
export type ShareMixin = IGClient
export type SignUpMixin = IGClient
export type StoryMixin = IGClient
export type TOTPMixin = IGClient
export type TopSearchesPublicMixin = IGClient
export type TrackMixin = IGClient
export type UploadAlbumMixin = IGClient
export type UploadClipMixin = IGClient
export type UploadIGTVMixin = IGClient
export type UploadPhotoMixin = IGClient
export type UploadVideoMixin = IGClient
export type UserMixin = IGClient

/** Reference private API port alias. */
export type PrivateRequestApi = PrivateApi
