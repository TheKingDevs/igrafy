import { asRecord } from '@shared/utils.js'

/** Domain entity for a music track (audio asset used by Reels, stories and notes). */
export class IGTrack {
    public readonly id: string
    public readonly canonicalId: string | null
    public readonly title: string | null
    public readonly artist: string | null
    public readonly album: string | null
    public readonly durationMs: number | null
    public readonly audioAssetId: string | null
    public readonly audioClusterId: string | null
    public readonly coverUrl: string | null
    public readonly isExplicit: boolean
    public readonly subtitle?: string | null
    public readonly displayArtist?: string | null
    public readonly hasLyrics?: boolean | null
    public readonly allowsSaving?: boolean | null
    public readonly progressiveDownloadUrl?: string | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.id = String(data.audio_asset_id ?? data.id ?? data.pk ?? '')
        this.canonicalId = asString(data.music_canonical_id ?? data.canonical_id)
        const metadata = asRecord(data.metadata)
        this.title = asString(data.title ?? metadata.title)
        this.artist = asString(data.artist ?? data.subtitle ?? metadata.artist ?? artistFrom(data))
        this.album = asString(data.album ?? metadata.album)
        this.durationMs = asNumber(data.duration_in_ms ?? data.duration_ms ?? metadata.duration)
        this.audioAssetId = asString(data.audio_asset_id)
        this.audioClusterId = asString(data.audio_cluster_id)
        const cover = asRecord(data.cover_artwork_thumbnail_uri ?? data.cover)
        this.coverUrl = asString(
            data.cover_artwork_uri ?? data.display_image_uri ?? cover.url ?? data.cover_url
        )
        this.isExplicit = data.is_explicit === true || data.explicit === true
        this.subtitle = asString(data.subtitle)
        this.displayArtist = asString(data.display_artist)
        this.hasLyrics = typeof data.has_lyrics === 'boolean' ? data.has_lyrics : null
        this.allowsSaving = typeof data.allows_saving === 'boolean' ? data.allows_saving : null
        this.progressiveDownloadUrl = asString(data.progressive_download_url)
    }

    /** Build from a raw track payload, or from an envelope holding it. */
    public static from(value: unknown): IGTrack {
        const record = asRecord(value)
        const nested = asRecord(record.track ?? record.original_sound)
        return new IGTrack(Object.keys(nested).length > 0 ? nested : record)
    }
}

/** Parse a raw track payload (or an envelope holding one) into an {@link IGTrack}. */
export const parseTrack = (value: unknown): IGTrack => IGTrack.from(value)

const asString = (value: unknown): string | null => {
    if (typeof value === 'string' && value.length > 0) return value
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

/** Artist names sometimes arrive as a list of display artist objects. */
const artistFrom = (data: Record<string, unknown>): string | null => {
    const artists = data.display_artist
    if (Array.isArray(artists)) {
        const names = artists
            .map((entry) => asString(asRecord(entry).artist_name ?? asRecord(entry).name))
            .filter((name): name is string => name !== null)
        if (names.length > 0) return names.join(', ')
    }
    return null
}
