import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RequestContext } from '@infra/http/private-api.js'
import { IGMessage } from '@domain/entities/message.js'
import { asRecord } from '@utils/json.js'
import { resolveMedia, safeFilename } from '@infra/media/media.js'

export interface MessageDownloaderDependencies {
    readonly context: RequestContext
    getVisualMediaUrl(message: IGMessage | Record<string, unknown>): string | null
}

/**
 * Downloads Direct visual media (including view-once while its URL is still
 * present). Extracted from `MessageCoordinator`; it only needs the request
 * context's fetch implementation and the preparer's URL extraction.
 */
export class MessageDownloader {
    public constructor(private readonly deps: MessageDownloaderDependencies) {}

    /** Downloads Direct visual media (including view-once when its URL is still present). */
    public async downloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string> {
        const url = this.deps.getVisualMediaUrl(message)
        if (!url) {
            const raw = message instanceof IGMessage ? message.raw : asRecord(message)
            const vm = asRecord(raw.visual_media ?? raw.raven_media)
            const mode = typeof vm.view_mode === 'string' ? vm.view_mode : 'unknown'
            const seenCount = vm.seen_count
            const reason =
                seenCount && Number(seenCount) > 0
                    ? 'view-once media was already opened/seen'
                    : 'view-once media URL is unavailable (expired, opened, or not present in payload)'
            throw new Error(`No downloadable visual media URL found (${reason}; view_mode=${mode})`)
        }
        try {
            const media = await resolveMedia(url, this.deps.context.fetchImpl, {
                allowLocalPaths: false
            })
            await mkdir(folder, { recursive: true })
            const safeName = safeFilename(
                filename ?? media.filename ?? 'visual-media.bin',
                'visual-media.bin'
            )
            const path = join(folder, safeName)
            // `safeName` is reduced to a single segment by `safeFilename`.
            await writeFile(path, media.data)
            return path
        } catch (error) {
            const messageText = error instanceof Error ? error.message : String(error)
            throw new Error(
                `Failed to download visual media (may be expired/opened): ${messageText}`,
                {
                    cause: error
                }
            )
        }
    }

    /** Best-effort download; returns null when view-once URL is unavailable/expired. */
    public async tryDownloadVisualMedia(
        message: IGMessage | Record<string, unknown>,
        folder = '.',
        filename?: string
    ): Promise<string | null> {
        try {
            return await this.downloadVisualMedia(message, folder, filename)
        } catch {
            return null
        }
    }
}
