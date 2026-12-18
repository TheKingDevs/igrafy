import { randomUUID } from 'node:crypto'
import type { RequestContext } from '@infra/http/private-api.js'
import { IG_API_CONSTANTS } from '@infra/config/constants.js'
import { facebookRuploadUrl } from '@shared/instagram-links.js'

export type IGRuploadKind = 'image' | 'video' | 'audio' | 'document'

export interface IGRuploadOptions {
    readonly mimeType?: string
    readonly signal?: AbortSignal
    /** Private ephemeral header: 0=once, 1=replayable, 2=permanent. */
    readonly ephemeralMediaViewMode?: '0' | '1' | '2'
}

const KIND_PATH: Readonly<Record<IGRuploadKind, string>> = Object.freeze({
    image: 'messenger_image',
    video: 'messenger_video',
    audio: 'messenger_audio',
    document: 'messenger_file'
})

/** Adapter for Facebook's rupload endpoints used by Direct attachments. */
export class RuploadClient {
    public constructor(private readonly context: RequestContext) {}

    public async upload(
        kind: IGRuploadKind,
        data: Uint8Array,
        entityName: string,
        options: IGRuploadOptions = {}
    ): Promise<string> {
        const url = facebookRuploadUrl(KIND_PATH[kind], entityName)
        const mimeType = options.mimeType ?? defaultMimeType(kind)
        const baseHeaders = this.headers(kind)

        let offset = 0
        const ephemeralMediaViewMode =
            options.ephemeralMediaViewMode ?? (kind === 'video' ? '2' : undefined)
        // One waterfall id for the whole upload: the probe and the POST
        // must carry the same value, in the UUID shape the app sends.
        const videoHeaders: Record<string, string> =
            kind === 'video'
                ? {
                      'segment-start-offset': '0',
                      'segment-type': '3',
                      ...(ephemeralMediaViewMode
                          ? { ephemeral_media_view_mode: ephemeralMediaViewMode }
                          : {}),
                      ig_raven_metadata: '{}',
                      x_fb_video_waterfall_id: randomUUID()
                  }
                : {}
        if (kind === 'video' || kind === 'audio') {
            const probe = await this.context.fetchImpl(url, {
                method: 'GET',
                headers: { ...baseHeaders, ...videoHeaders },
                signal: options.signal
            })
            if (!probe.ok) throw await ruploadError(probe, 'probe')
            const probeJson = await safeJson(probe)
            offset = clampOffset(probeJson.offset, data.length)
        }

        const payload = data.subarray(offset)
        const headers: Record<string, string> = {
            ...baseHeaders,
            ...videoHeaders,
            offset: String(offset),
            'x-entity-name': entityName,
            // Total file length, not the sliced payload length.
            'x-entity-length': String(data.length),
            'x-entity-type': mimeType,
            'content-type': 'application/octet-stream',
            ...(ephemeralMediaViewMode ? { ephemeral_media_view_mode: ephemeralMediaViewMode } : {})
        }
        const response = await this.context.fetchImpl(url, {
            method: 'POST',
            headers,
            body: payload as unknown as BodyInit,
            signal: options.signal
        })
        if (!response.ok) throw await ruploadError(response, 'upload')

        const json = await safeJson(response)
        const mediaId = json.media_id ?? json.id ?? json.attachment_fbid
        // A "0"/empty id is a failed upload, never a broadcastable
        // attachment; fail here instead of sending attachment_fbid "0".
        if (
            mediaId === undefined ||
            mediaId === null ||
            String(mediaId) === '0' ||
            String(mediaId) === ''
        ) {
            throw new Error(`rupload ${kind} did not return a media id`)
        }
        return String(mediaId)
    }

    private headers(kind: IGRuploadKind): Record<string, string> {
        const ctx = this.context
        const headers: Record<string, string> = {
            authorization: ctx.authorization ?? '',
            'ig-intended-user-id': ctx.userId ?? '0',
            'ig-u-ds-user-id': ctx.userId ?? '0',
            'accept-encoding': 'gzip',
            'accept-language': 'en-US',
            priority: 'u=6, i',
            'user-agent': ctx.userAgent,
            'x-fb-client-ip': 'True',
            'x-fb-friendly-name': 'undefined:media-upload',
            'x-fb-http-engine': 'Tigon/MNS/TCP',
            'x-fb-request-analytics-tags': JSON.stringify({
                network_tags: {
                    product: IG_API_CONSTANTS.appId,
                    surface: 'undefined',
                    request_category: 'media_upload',
                    purpose: 'none',
                    retry_attempt: '0'
                }
            }),
            'x-fb-rmd': 'state=URL_ELIGIBLE',
            'x-fb-server-cluster': 'True',
            'x-tigon-is-retry': 'False',
            'x-ig-salt-ids': '51052545'
        }
        if (ctx.igURur) headers['ig-u-rur'] = ctx.igURur
        if (ctx.mid) headers['x-mid'] = ctx.mid
        headers[kindHeader(kind)] = 'FILE_ATTACHMENT'
        return headers
    }
}

/** Clamp a probe offset into `[0, length]`; garbage means restart at 0. */
const clampOffset = (value: unknown, length: number): number => {
    const parsed = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(parsed) || parsed <= 0) return 0
    return Math.min(Math.floor(parsed), length)
}

const kindHeader = (kind: IGRuploadKind): string => {
    if (kind === 'image') return 'image_type'
    if (kind === 'video') return 'video_type'
    if (kind === 'audio') return 'audio_type'
    return 'file_type'
}

const defaultMimeType = (kind: IGRuploadKind): string => {
    if (kind === 'image') return 'image/jpeg'
    if (kind === 'video') return 'video/mp4'
    if (kind === 'audio') return 'audio/mp4'
    return 'application/octet-stream'
}

const safeJson = async (response: Response): Promise<Record<string, unknown>> => {
    try {
        const value: unknown = await response.json()
        return typeof value === 'object' && value !== null && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : {}
    } catch {
        return {}
    }
}

const ruploadError = async (response: Response, phase: string): Promise<Error> => {
    const text = await response.text().catch(() => '')
    return new Error(`rupload ${phase} failed: ${response.status} ${text.slice(0, 512)}`)
}
