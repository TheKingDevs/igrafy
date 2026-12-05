import { randomInt, randomUUID } from 'node:crypto'
import type { PrivateApiPort } from '../../application/ports/private-api.js'
import type { IGStickerUploadResult } from '../../domain/types/message.js'
import type { RequestContext } from '../http/private-api.js'
import { compactJson } from '../../utils/json.js'
import { resolveMedia, type MediaSource } from './media.js'
import { safeMerge } from '../../shared/url-guard.js'
import { instagramRuploadUrl } from '../../shared/instagram-links.js'

export type { IGStickerUploadResult } from '../../domain/types/message.js'

export interface CutoutStickerOptions {
    readonly manualBox?: readonly [number, number, number, number]
    readonly useAiDetection?: boolean
    readonly sourceType?: string
    readonly extraData?: Readonly<Record<string, string>>
    readonly mimeType?: string
    readonly fileName?: string
    readonly signal?: AbortSignal
}

/** Uploads image bytes and configures them as a Direct cutout sticker. */
export class CutoutStickerClient {
    public constructor(
        private readonly context: RequestContext,
        private readonly api: PrivateApiPort
    ) {}

    public async upload(
        source: MediaSource,
        options: CutoutStickerOptions = {}
    ): Promise<IGStickerUploadResult> {
        const media = await resolveMedia(source, this.context.fetchImpl)
        if (options.mimeType) media.mimeType = options.mimeType
        if (options.fileName) media.filename = options.fileName
        if (!media.mimeType.startsWith('image/')) {
            throw new TypeError('Cutout stickers require an image source')
        }

        const uploadId = String(Date.now())
        const uploadName = `${uploadId}_0_${randomInt(1_000_000_000, 9_999_999_999)}`
        const url = instagramRuploadUrl('photo', uploadName, this.context.domain)
        const ruploadParams = {
            retry_context: '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}',
            media_type: '1',
            xsharing_user_ids: '[]',
            upload_id: uploadId,
            image_compression: compactJson({
                lib_name: 'moz',
                lib_version: '3.1.m',
                quality: '80'
            })
        }
        const headers: Record<string, string> = {
            ...this.api.headers(url),
            'Accept-Encoding': 'gzip',
            'X-Instagram-Rupload-Params': compactJson(ruploadParams),
            X_FB_PHOTO_WATERFALL_ID: randomUUID(),
            'X-Entity-Type': media.mimeType,
            Offset: '0',
            'X-Entity-Name': uploadName,
            'X-Entity-Length': String(media.data.length),
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(media.data.length)
        }
        const response = await this.context.fetchImpl(url, {
            method: 'POST',
            headers,
            body: media.data as unknown as BodyInit,
            signal: options.signal
        })
        if (!response.ok) {
            const text = await response.text().catch(() => '')
            throw new Error(`rupload_igphoto failed: ${response.status} ${text.slice(0, 512)}`)
        }

        const manualBox = options.manualBox ?? (options.useAiDetection ? undefined : [0, 0, 1, 1])
        const data: Record<string, unknown> = {
            upload_id: uploadId,
            source_type: options.sourceType ?? 'library',
            sticker_type: 'cutout_sticker',
            _uuid: this.context.uuids.uuid,
            _uid: this.context.userId ?? '0'
        }
        if (options.extraData) safeMerge(data, options.extraData)
        if (manualBox) data.cutout_sticker_data = compactJson({ manual_mask: { box: manualBox } })
        else if (options.useAiDetection) data.detect_subject = 'true'

        const result = await this.api.request('media/configure_to_cutout_sticker/', {
            data,
            signal: options.signal
        })
        const stickerPk = extractStickerPk(result)
        if (!stickerPk) throw new Error('Cutout sticker configure did not return a media id')
        await this.waitUntilReady(stickerPk, options.signal)
        return { uploadId, stickerPk, media: result }
    }

    private async waitUntilReady(stickerPk: string, signal?: AbortSignal): Promise<void> {
        const pk = stickerPk.split('_')[0] ?? stickerPk
        const delays = [0, 1500, 2000, 3000, 4000, 5000]
        for (const delay of delays) {
            if (delay > 0) await this.sleep(delay, signal)
            try {
                const response = await this.api.request(`media/${pk}/info/`, { signal })
                const media = extractConfiguredMedia(response)
                const decision = String(media?.integrity_review_decision ?? '').toLowerCase()
                if (decision && decision !== 'pending') return
                if (!decision) return
            } catch {
                return
            }
        }
    }

    private sleep(ms: number, signal?: AbortSignal): Promise<void> {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'))
                return
            }
            const timer = setTimeout(() => {
                signal?.removeEventListener('abort', onAbort)
                resolve()
            }, ms)
            const onAbort = () => {
                clearTimeout(timer)
                reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'))
            }
            signal?.addEventListener('abort', onAbort, { once: true })
        })
    }

    public async tray(): Promise<Record<string, unknown>> {
        return this.api.request('creatives/sticker_tray/', {
            _uid: this.context.userId ?? '0',
            type: 'static_stickers',
            _uuid: this.context.uuids.uuid
        })
    }
}

const extractConfiguredMedia = (
    result: Record<string, unknown>
): Record<string, unknown> | null => {
    const media = result.media
    if (media && typeof media === 'object' && !Array.isArray(media)) {
        return media as Record<string, unknown>
    }
    const items = result.items
    if (
        Array.isArray(items) &&
        items[0] &&
        typeof items[0] === 'object' &&
        !Array.isArray(items[0])
    ) {
        return items[0] as Record<string, unknown>
    }
    return null
}

const extractStickerPk = (result: Record<string, unknown>): string | null => {
    const media = extractConfiguredMedia(result)
    if (media) {
        const value = media.pk ?? media.id
        if (value !== undefined && value !== null) return String(value)
    }
    const direct = result.pk ?? result.id ?? result.sticker_pk
    return direct === undefined || direct === null ? null : String(direct)
}
