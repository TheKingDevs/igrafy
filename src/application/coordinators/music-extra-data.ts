import { generateUuid } from '@shared/utils.js'
import type { JsonRecord } from './content-shared.js'

/** Track fields accepted by the music `extra_data` builders. */
export interface MusicTrackInput {
    readonly audio_asset_id?: string | number
    readonly id?: string | number
    readonly audio_cluster_id?: string | number
    readonly display_artist?: string
    readonly title?: string
    readonly music_canonical_id?: string | number
    readonly highlight_start_times_in_ms?: readonly number[]
    readonly [key: string]: unknown
}

/** Options shared by {@link clipMusicExtraData} and {@link storyMusicExtraData}. */
export interface MusicExtraDataOptions {
    /** Existing `extra_data` entries to preserve and extend. */
    readonly extraData?: Readonly<Record<string, unknown>>
    /** Start offset inside the track; defaults to its first highlight time. */
    readonly audioAssetStartTime?: number
    readonly overlapDuration?: number
    readonly originalVolume?: number
    readonly musicVolume?: number
    readonly product?: string
    readonly alacornSessionId?: string
    /** Story overlay identifier; generated when omitted. */
    readonly audioOverlayUuid?: string
}

interface ResolvedTrack {
    readonly audioAssetId: string
    readonly audioClusterId: string
    readonly artistName: string
    readonly trackName: string
    readonly startTime: number
    readonly musicCanonicalId?: string | number
}

const resolveTrack = (track: MusicTrackInput, options: MusicExtraDataOptions): ResolvedTrack => {
    const audioAssetId = track.audio_asset_id ?? track.id
    const audioClusterId = track.audio_cluster_id
    if (audioAssetId === undefined || audioAssetId === '') {
        throw new TypeError('track.audio_asset_id or track.id is required')
    }
    if (audioClusterId === undefined || audioClusterId === '') {
        throw new TypeError('track.audio_cluster_id is required')
    }
    const highlight = track.highlight_start_times_in_ms?.[0]
    return {
        audioAssetId: String(audioAssetId),
        audioClusterId: String(audioClusterId),
        artistName: track.display_artist ?? '',
        trackName: track.title ?? '',
        startTime: Math.trunc(options.audioAssetStartTime ?? highlight ?? 0),
        musicCanonicalId: track.music_canonical_id
    }
}

const musicParams = (
    track: ResolvedTrack,
    options: MusicExtraDataOptions,
    product: string
): JsonRecord => {
    const params: JsonRecord = {
        audio_asset_id: track.audioAssetId,
        audio_cluster_id: track.audioClusterId,
        audio_asset_start_time_in_ms: track.startTime,
        overlap_duration_in_ms: Math.trunc(options.overlapDuration ?? 30000),
        product,
        song_name: track.trackName,
        artist_name: track.artistName,
        alacorn_session_id: options.alacornSessionId ?? 'null'
    }
    if (track.musicCanonicalId) params.music_canonical_id = track.musicCanonicalId
    return params
}

/**
 * Build the `extra_data` payload that attaches a music track to a clip
 * upload (`clips_audio_metadata` + `music_params`).
 */
export const clipMusicExtraData = (
    track: MusicTrackInput,
    options: MusicExtraDataOptions = {}
): JsonRecord => {
    const resolved = resolveTrack(track, options)
    const song: JsonRecord = {
        volume_level: options.musicVolume ?? 1.0,
        is_saved: '0',
        artist_name: resolved.artistName,
        audio_asset_id: resolved.audioAssetId,
        audio_cluster_id: resolved.audioClusterId,
        track_name: resolved.trackName,
        is_picked_precapture: '1'
    }
    if (resolved.musicCanonicalId) song.music_canonical_id = resolved.musicCanonicalId
    const params = musicParams(resolved, options, options.product ?? 'story_camera_clips_v2')
    params.derived_content_start_time_in_ms = 0
    return {
        ...(options.extraData ?? {}),
        clips_audio_metadata: {
            original: { volume_level: options.originalVolume ?? 1.0 },
            song
        },
        music_params: params
    }
}

/**
 * Build the `extra_data` payload that burns a music track into a story
 * video (`music_burnin_params`, `music_params` and audio overlay edits).
 * Existing `edits` entries in `extraData` are preserved.
 */
export const storyMusicExtraData = (
    track: MusicTrackInput,
    options: MusicExtraDataOptions = {}
): JsonRecord => {
    const resolved = resolveTrack(track, options)
    const originalVolume = options.originalVolume ?? 0.0
    const overlapDuration = Math.trunc(options.overlapDuration ?? 30000)
    const data: JsonRecord = {
        ...(options.extraData ?? {}),
        music_burnin_params: JSON.stringify({
            asset_fbid: resolved.audioAssetId,
            offset_ms: resolved.startTime
        }),
        audio_muted: false,
        has_original_sound: originalVolume === 0 ? '0' : '1',
        music_params: musicParams(
            resolved,
            options,
            options.product ?? 'story_camera_music_overlay_post_capture'
        )
    }
    const edits: JsonRecord = {
        ...((options.extraData?.edits as JsonRecord | undefined) ?? {}),
        audio_state_edits: {
            has_music_sticker: true,
            is_music_burned_into_video: true,
            is_video_muted: false,
            did_user_mute_audio: false,
            force_play_video_audio: true
        }
    }
    const previousOverlay =
        ((options.extraData?.edits as JsonRecord | undefined)?.media_audio_overlay_info as
            JsonRecord | undefined) ?? {}
    edits.media_audio_overlay_info = {
        ...previousOverlay,
        audio_mix_burned_in: true,
        video_volume: originalVolume,
        media_audio_overlays: [
            {
                audio_asset_id: resolved.audioAssetId,
                audio_overlay_uuid: options.audioOverlayUuid ?? generateUuid(),
                audio_volume: options.musicVolume ?? 1.0,
                seek_time_ms: resolved.startTime,
                start_at_time_ms: 0,
                audio_duration_ms: overlapDuration,
                media_audio_overlay_type: 'audio_track'
            }
        ]
    }
    data.edits = edits
    return data
}
