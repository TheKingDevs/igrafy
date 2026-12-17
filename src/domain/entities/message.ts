import type { IGMessageActions } from '@domain/ports/message-actions.js'
import type { IGSendMessageOptions, IGMessagePublishResult } from '@domain/types/message.js'
import { asRecord, fromMicroseconds, idList } from '@shared/utils.js'

export interface IGMessageReaction {
    readonly senderId: string
    readonly emoji: string
    readonly timestamp: Date | null
    readonly clientContext?: string
}

export interface IGMessageReactions {
    readonly likes: ReadonlyArray<Record<string, unknown>>
    readonly likesCount: number
    readonly emojis: readonly IGMessageReaction[]
}

export interface IGAnimatedMediaImage {
    readonly url: string
    readonly width?: number
    readonly height?: number
    readonly mp4?: string
    readonly mp4Size?: number
    readonly webp?: string
    readonly webpSize?: number
}

export interface IGAnimatedMedia {
    readonly id: string | null
    readonly isSticker: boolean
    readonly isRandom: boolean
    readonly stickerId?: string | null
    readonly images: Readonly<Record<string, IGAnimatedMediaImage>>
    readonly raw: Readonly<Record<string, unknown>>
}

export interface IGVoiceMediaEffect {
    readonly applied: string | null
    readonly name: string | null
    readonly type: string | null
    readonly isCustom: boolean
}

export interface IGVoiceMedia {
    readonly durationMs: number | null
    readonly waveformData: readonly number[] | null
    readonly waveformSamplingFrequencyHz: number | null
    readonly audioSrc: string | null
    readonly mediaId: string | null
    readonly mediaType: number | null
    readonly productType: string | null
    readonly viewMode: string | null
    readonly effect: IGVoiceMediaEffect | null
    readonly raw: Readonly<Record<string, unknown>>
}

export interface IGXmaClip {
    readonly layoutType: number | null
    readonly igProductType: number | null
    readonly targetUrl: string | null
    readonly titleText: string | null
    readonly headerTitleText: string | null
    readonly previewUrl: string | null
    readonly playableUrl: string | null
    readonly raw: Readonly<Record<string, unknown>>
}

export interface IGGenericXma {
    readonly layoutType: number | null
    readonly titleText: string | null
    readonly subtitleText: string | null
    readonly targetUrl: string | null
    readonly headerTitleText: string | null
    readonly previewUrl: string | null
    readonly playableUrl: string | null
    readonly cta1Title: string | null
    readonly cta1Type: string | null
    readonly raw: Readonly<Record<string, unknown>>
}

export interface IGVisualMedia {
    readonly mediaType: number | null
    readonly viewMode: string | null
    readonly replayExpiringAtUs: number | null
    readonly seenCount: number | null
    readonly urlExpireAtSecs: number | null
    readonly playbackDurationSecs: number | null
    readonly raw: Readonly<Record<string, unknown>>
}

/** Domain entity for a Direct message, normalized from Instagram's `item` payload. */
export class IGMessage {
    public readonly id: string
    public readonly threadId: string | null
    public readonly userId: string | null
    public readonly timestamp: Date | null
    public readonly itemType: string | null
    public readonly text: string | null
    public readonly clientContext: string
    public readonly reply: IGMessage | null
    public readonly reactions: IGMessageReactions | null
    public readonly animatedMedia: IGAnimatedMedia | null
    public readonly voiceMedia: IGVoiceMedia | null
    public readonly xmaClips: readonly IGXmaClip[]
    public readonly genericXmas: readonly IGGenericXma[]
    public readonly auxiliaryText: string | null
    public readonly visualMedia: IGVisualMedia | null
    public readonly isSentByViewer?: boolean | null
    public readonly isShhMode?: boolean | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(
        data: Record<string, unknown>,
        private readonly actions?: IGMessageActions
    ) {
        this.raw = data
        this.id = String(data.id ?? data.item_id ?? data.message_id ?? '')
        this.threadId = data.thread_id === undefined ? null : String(data.thread_id)
        this.userId =
            data.user_id === undefined || data.user_id === null ? null : String(data.user_id)
        this.timestamp = fromMicroseconds(data.timestamp)
        this.itemType = (data.item_type as string | undefined) ?? null
        this.text = (data.text as string | undefined) ?? null
        this.clientContext = String(data.client_context ?? '')

        const quoted = asRecord(data.replied_to_message ?? data.reply)
        this.reply = Object.keys(quoted).length ? new IGMessage(quoted) : null

        const reactions = asRecord(data.reactions)
        this.reactions = Object.keys(reactions).length
            ? {
                  likes: Array.isArray(reactions.likes) ? reactions.likes : [],
                  likesCount: Number(reactions.likes_count ?? 0),
                  emojis: (Array.isArray(reactions.emojis) ? reactions.emojis : []).map((entry) => {
                      const emoji = asRecord(entry)
                      return {
                          senderId: String(emoji.sender_id ?? ''),
                          emoji: String(emoji.emoji ?? ''),
                          timestamp: fromMicroseconds(emoji.timestamp),
                          clientContext: emoji.client_context as string | undefined
                      }
                  })
              }
            : null

        this.animatedMedia = parseAnimatedMedia(data.animated_media)
        this.voiceMedia = parseVoiceMedia(data.voice_media)
        this.xmaClips = parseXmaClips(data.xma_clip)
        this.genericXmas = parseGenericXmas(data.generic_xma)
        this.auxiliaryText = asString(data.auxiliary_text)
        this.visualMedia = parseVisualMedia(data.visual_media ?? data.raven_media)
        this.isSentByViewer =
            typeof data.is_sent_by_viewer === 'boolean' ? data.is_sent_by_viewer : null
        this.isShhMode = typeof data.is_shh_mode === 'boolean' ? data.is_shh_mode : null
    }

    public get isReaction(): boolean {
        return this.itemType === 'reaction'
    }

    public get hasMedia(): boolean {
        return Boolean(
            this.raw.media_share ||
            this.raw.media ||
            this.raw.visual_media ||
            this.raw.raven_media ||
            this.raw.clip ||
            this.raw.xma_share ||
            this.raw.xma_clip ||
            this.raw.generic_xma ||
            this.raw.animated_media ||
            this.raw.voice_media
        )
    }

    public getVisualMediaUrl(): string | null {
        const raw = this.visualMedia?.raw ?? asRecord(this.raw.visual_media ?? this.raw.raven_media)
        const media = asRecord(asRecord(raw).media)
        const video = (Array.isArray(media.video_versions) ? media.video_versions : []).map((v) =>
            asRecord(v)
        )
        video.sort(
            (a, b) =>
                (asNumber(b.width) ?? 0) * (asNumber(b.height) ?? 0) -
                (asNumber(a.width) ?? 0) * (asNumber(a.height) ?? 0)
        )
        for (const v of video) {
            const url = asString(v.url)
            if (url) return url
        }
        const imageCandidates = asRecord(media.image_versions2).candidates
        const images = (Array.isArray(imageCandidates) ? imageCandidates : []).map((v) =>
            asRecord(v)
        )
        images.sort(
            (a, b) =>
                (asNumber(b.width) ?? 0) * (asNumber(b.height) ?? 0) -
                (asNumber(a.width) ?? 0) * (asNumber(a.height) ?? 0)
        )
        for (const img of images) {
            const url = asString(img.url)
            if (url) return url
        }
        return null
    }

    public get isNoteReply(): boolean {
        if (this.itemType !== 'generic_xma') return false
        const aux = (this.auxiliaryText ?? '').toLowerCase()
        if (aux.includes('replied to') && aux.includes('note')) return true
        return this.genericXmas.some((x) =>
            (x.targetUrl ?? '').startsWith('instagram://direct-notes')
        )
    }

    public get noteReplyPk(): string | null {
        for (const xma of this.genericXmas) {
            const target = xma.targetUrl
            if (!target) continue
            try {
                const url = new URL(target)
                const pk = url.searchParams.get('note_pk')
                if (pk) return pk
            } catch {
                const match = target.match(/[?&]note_pk=(\d+)/)
                if (match?.[1]) return match[1]
            }
        }
        return null
    }

    public replyWith(
        text: string,
        options: IGSendMessageOptions = {}
    ): Promise<IGMessagePublishResult> {
        if (!this.actions || !this.threadId) throw new Error('Message is not bound to a client')
        return this.actions.sendReply(this.threadId, this, text, options)
    }

    public react(emoji: string, action: 'created' | 'deleted' = 'created'): Promise<boolean> {
        if (!this.actions || !this.threadId) throw new Error('Message is not bound to a client')
        return this.actions.react(this.threadId, this.id, emoji, action)
    }

    public unsend(): Promise<boolean> {
        if (!this.actions || !this.threadId) throw new Error('Message is not bound to a client')
        return this.actions.unsend(this.threadId, this.id)
    }

    /** Message ids accepted by the API must be strings. */
    public static normalizeId(id: string | number | bigint | IGMessage): string {
        return id instanceof IGMessage ? id.id : idList(id)[0]
    }
}

const asString = (value: unknown): string | null => {
    if (typeof value === 'string') return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return null
}

const asNumber = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim().length > 0) {
        const parsed = Number(value)
        if (Number.isFinite(parsed)) return parsed
    }
    return null
}

const parseAnimatedMedia = (value: unknown): IGAnimatedMedia | null => {
    const raw = asRecord(value)
    if (!Object.keys(raw).length) return null
    const imagesRaw = asRecord(raw.images)
    const images: Record<string, IGAnimatedMediaImage> = {}
    for (const [key, imageValue] of Object.entries(imagesRaw)) {
        const image = asRecord(imageValue)
        const url = asString(image.url)
        if (!url) continue
        images[key] = {
            url,
            width: asNumber(image.width) ?? undefined,
            height: asNumber(image.height) ?? undefined,
            mp4: asString(image.mp4) ?? undefined,
            mp4Size: asNumber(image.mp4_size) ?? undefined,
            webp: asString(image.webp) ?? undefined,
            webpSize: asNumber(image.webp_size) ?? undefined
        }
    }
    return {
        id: asString(raw.id),
        isSticker: Boolean(raw.is_sticker),
        isRandom: Boolean(raw.is_random),
        stickerId: asString(raw.sticker_id),
        images,
        raw
    }
}

const parseVoiceMedia = (value: unknown): IGVoiceMedia | null => {
    const raw = asRecord(value)
    if (!Object.keys(raw).length) return null
    const media = asRecord(raw.media)
    const audio = asRecord(media.audio)
    const waveformRaw = Array.isArray(audio.waveform_data) ? audio.waveform_data : null
    const waveformData = waveformRaw
        ? waveformRaw.map((v) => asNumber(v)).filter((v): v is number => v !== null)
        : null
    const effectApplied = asString(raw.ai_voice_effect_applied)
    const effectName = asString(raw.ai_voice_effect_name)
    const effectType = asString(raw.ai_voice_effect_type)
    const isCustom = raw.is_custom_voice_effect === true
    const hasEffect =
        effectApplied !== null || effectName !== null || effectType !== null || isCustom
    return {
        durationMs: asNumber(audio.duration),
        waveformData: waveformData && waveformData.length ? waveformData : null,
        waveformSamplingFrequencyHz: asNumber(audio.waveform_sampling_frequency_hz),
        audioSrc: asString(audio.audio_src),
        mediaId: asString(media.id),
        mediaType: asNumber(media.media_type),
        productType: asString(media.product_type),
        viewMode: asString(raw.view_mode),
        effect: hasEffect
            ? { applied: effectApplied, name: effectName, type: effectType, isCustom }
            : null,
        raw
    }
}

const parseXmaClips = (value: unknown): readonly IGXmaClip[] => {
    if (!Array.isArray(value)) return []
    return value.map((entry) => {
        const raw = asRecord(entry)
        return {
            layoutType: asNumber(raw.xma_layout_type),
            igProductType: asNumber(raw.ig_product_type),
            targetUrl: asString(raw.target_url),
            titleText: asString(raw.title_text),
            headerTitleText: asString(raw.header_title_text),
            previewUrl: asString(raw.preview_url),
            playableUrl: asString(raw.playable_url),
            raw
        }
    })
}

const parseGenericXmas = (value: unknown): readonly IGGenericXma[] => {
    if (!Array.isArray(value)) return []
    return value.map((entry) => {
        const raw = asRecord(entry)
        return {
            layoutType: asNumber(raw.xma_layout_type),
            titleText: asString(raw.title_text),
            subtitleText: asString(raw.subtitle_text),
            targetUrl: asString(raw.target_url),
            headerTitleText: asString(raw.header_title_text),
            previewUrl: asString(raw.preview_url),
            playableUrl: asString(raw.playable_url),
            cta1Title: asString(raw.cta1_title),
            cta1Type: asString(raw.cta1_type),
            raw
        }
    })
}

const parseVisualMedia = (value: unknown): IGVisualMedia | null => {
    const raw = asRecord(value)
    if (!Object.keys(raw).length) return null
    const media = asRecord(raw.media)
    if (!Object.keys(media).length && raw.view_mode === undefined && raw.media_type === undefined) {
        return null
    }
    return {
        mediaType: asNumber(media.media_type ?? raw.media_type),
        viewMode: asString(raw.view_mode),
        replayExpiringAtUs: asNumber(raw.replay_expiring_at_us),
        seenCount: asNumber(raw.seen_count),
        urlExpireAtSecs: asNumber(raw.url_expire_at_secs),
        playbackDurationSecs: asNumber(raw.playback_duration_secs),
        raw
    }
}
