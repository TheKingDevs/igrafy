import type { DnsResolver } from '@shared/dns.js'
import { resolveMedia, safeFilename, type ResolvedMedia } from './media.js'

/** Upload-specific overrides applied on top of the resolved media. */
export interface UploadSourceOptions {
    readonly mimeType?: string
    readonly filename?: string
    /** Reject downloads from private hosts unless explicitly allowed. */
    readonly allowPrivateHosts?: boolean
    readonly maxBytes?: number
    /** Inactivity deadline for URL downloads; see `ResolveMediaOptions`. */
    readonly timeoutMs?: number
    readonly signal?: AbortSignal
    readonly resolver?: DnsResolver
}

/**
 * Single canonical resolver for media upload sources.
 *
 * Delegates to {@link resolveMedia} and applies the upload-only overrides
 * (`mimeType`/`filename`). Compared with the former per-coordinator
 * `resolveSource` implementations it additionally:
 *
 * - follows redirects (up to 3) and caps downloads at 64 MiB by default;
 * - rejects private hosts and unsupported content types for URL sources;
 * - sanitizes the resulting filename;
 * - sniffs the MIME type from magic bytes before falling back to the URL
 *   extension.
 *
 * Local paths keep the historical `image/jpeg` fallback when neither the
 * extension nor the magic bytes identify the file.
 */
export class MediaResolver {
    public constructor(private readonly fetchImpl: typeof fetch = fetch) {}

    public async resolve(
        source: string | Uint8Array | ArrayBuffer,
        options: UploadSourceOptions = {}
    ): Promise<ResolvedMedia> {
        if (typeof source !== 'string') {
            return resolveMedia(
                { data: source, mimeType: options.mimeType, filename: options.filename },
                this.fetchImpl
            )
        }
        const resolved = await resolveMedia(source, this.fetchImpl, {
            allowPrivateHosts: options.allowPrivateHosts ?? false,
            maxBytes: options.maxBytes,
            timeoutMs: options.timeoutMs,
            signal: options.signal,
            resolver: options.resolver
        })
        const isLocalPath = !/^https?:\/\//i.test(source)
        return {
            data: resolved.data,
            mimeType:
                options.mimeType ??
                (isLocalPath && resolved.mimeType === 'application/octet-stream'
                    ? 'image/jpeg'
                    : resolved.mimeType),
            filename: safeFilename(options.filename ?? resolved.filename)
        }
    }
}
