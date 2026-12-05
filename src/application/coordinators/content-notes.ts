import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asArray, asRecord } from '../../shared/utils.js'
import { compactJson } from '../../utils/json.js'
import { INSTAGRAM_PRIVATE_DOC_ID_GRAPHQL_URL } from '../../shared/instagram-links.js'
import { generateUuid } from '../../utils/random.js'
import {
    boolFromStatus,
    get,
    post,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface NotesCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

/** Audiences supported by Instagram Notes. */
export type NoteAudience = 0 | 1

/** Options for a music note; track fields come from `musicBrowser()`/`musicTracks()`. */
export interface MusicNoteOptions {
    readonly text?: string
    readonly audience?: NoteAudience
    readonly startTime?: number
    readonly duration?: number
    readonly browseSessionId?: string
    readonly alacornSessionId?: string
    readonly signal?: AbortSignal
}

const NOTE_CREATE_CLIENT_DOC_ID = '3510400299951610199199089856'
const NOTE_CREATE_FRIENDLY_NAME = 'CreateInboxTrayItemRequest'
const NOTE_CREATE_ROOT_FIELD = 'xdt_create_inbox_tray_item'
const DEFAULT_MUSIC_DURATION_MS = 30000

const extractCreatedNote = (result: JsonRecord): JsonRecord => {
    const data = asRecord(result.data)
    for (const value of Object.values(data)) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue
        const payload = value as JsonRecord
        if (payload.success !== true) continue
        const item = asRecord(payload.inbox_tray_item)
        const note = asRecord(item.note_dict)
        const record = Object.keys(note).length > 0 ? note : item
        const id = record.note_id ?? record.id ?? item.inbox_tray_item_id ?? item.id
        if (id !== undefined && id !== null) return { ...record, id: String(id) }
    }
    throw new Error('Failed to retrieve the created Instagram Note')
}

export class NotesCoordinator {
    public constructor(private readonly deps: NotesCoordinatorDependencies) {}

    public async list(): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'notes/get_notes/')
        return asArray(response.items ?? response.notes).map((item) => asRecord(item))
    }

    /** Filter notes authored by a username. */
    public byUser(notes: ReadonlyArray<JsonRecord>, username: string): JsonRecord[] {
        const target = username.replace(/^@+/, '').toLowerCase()
        return notes.filter((note) => {
            const user = asRecord(note.user)
            return String(user.username ?? '').toLowerCase() === target
        })
    }

    /** First note text authored by a username. */
    public textByUser(notes: ReadonlyArray<JsonRecord>, username: string): string {
        const note = this.byUser(notes, username)[0]
        return note && typeof note.text === 'string' ? note.text : ''
    }

    /** Create a text note (`note_style: 0`). */
    public create(text: string, audience: NoteAudience = 0): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'notes/create_note/', {
            text,
            audience,
            note_style: 0
        })
    }

    /**
     * Create a music note (`note_style: 1`) from a track returned by
     * `musicBrowser()` or `musicTracks()`.
     */
    public async createMusic(
        track: JsonRecord,
        options: MusicNoteOptions = {}
    ): Promise<JsonRecord> {
        const source = asRecord(track)
        const audioAssetId = source.audio_asset_id ?? source.id
        const audioClusterId = source.audio_cluster_id
        if (audioAssetId === undefined || audioAssetId === null) {
            throw new TypeError('Music note requires `audio_asset_id` or `id` on the track')
        }
        if (audioClusterId === undefined || audioClusterId === null) {
            throw new TypeError('Music note requires `audio_cluster_id` on the track')
        }

        const alacornSessionId =
            options.alacornSessionId ?? asRecord(await this.musicBrowser()).alacorn_session_id
        if (!alacornSessionId) throw new Error('Failed to retrieve a music note session')
        const highlights = asArray(source.highlight_start_times_in_ms)
        const start = options.startTime ?? (typeof highlights[0] === 'number' ? highlights[0] : 0)
        const duration = options.duration ?? DEFAULT_MUSIC_DURATION_MS

        const variables: JsonRecord = {
            should_fetch_content_note_stack_video_info: false,
            request: {
                inbox_tray_item_type: 'note',
                audience: options.audience ?? 0,
                additional_params: {
                    note_create_params: {
                        text: options.text ?? '',
                        note_style: 1,
                        note_create_info: {
                            music_note_create_info: {
                                start_time: Math.max(0, Math.trunc(start)),
                                is_reshare_eligible: false,
                                selected_lyrics: null,
                                audio_asset_id: String(audioAssetId),
                                duration: Math.max(1000, Math.trunc(duration)),
                                original_note_id: null,
                                original_author_id: null,
                                audio_cluster_id: String(audioClusterId),
                                browse_session_id: options.browseSessionId ?? generateUuid(),
                                alacorn_session_id: String(alacornSessionId)
                            }
                        }
                    }
                }
            }
        }

        const result = await post(
            this.deps.api,
            'graphql',
            {
                client_doc_id: NOTE_CREATE_CLIENT_DOC_ID,
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                fb_api_req_friendly_name: NOTE_CREATE_FRIENDLY_NAME,
                variables: compactJson(variables),
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                locale: String(this.deps.session.locale ?? 'en_US')
            },
            {
                url: INSTAGRAM_PRIVATE_DOC_ID_GRAPHQL_URL,
                signed: false,
                headers: {
                    'X-Root-Field-Name': NOTE_CREATE_ROOT_FIELD,
                    'X-GraphQL-Client-Library': 'pando'
                },
                signal: options.signal
            }
        )
        return extractCreatedNote(result)
    }

    public async delete(noteId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, 'notes/delete_note/', { id: String(noteId) })
        )
    }

    public async updateLastSeen(): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, 'notes/update_notes_last_seen_timestamp/', {})
        )
    }

    public musicBrowser(): Promise<JsonRecord> {
        return get(this.deps.api, 'music/notes_audio_browser/', { product: 'music_notes' })
    }

    /** Flatten the music browser playlists into selectable tracks. */
    public async musicTracks(): Promise<JsonRecord[]> {
        return flattenTracks(await this.musicBrowser())
    }

    /** Raw audio browser used by Direct music stickers. */
    public directMusicBrowser(): Promise<JsonRecord> {
        return get(this.deps.api, 'music/direct_music_sticker_audio_browser/', {
            product: 'direct_music_sticker'
        })
    }

    /** Tracks ready for `client.sendMusicCard(...)`. */
    public async directMusicTracks(): Promise<JsonRecord[]> {
        return flattenTracks(await this.directMusicBrowser())
    }
}

const flattenTracks = (browser: JsonRecord): JsonRecord[] => {
    const tracks: JsonRecord[] = []
    for (const entry of asArray(browser.items)) {
        const playlist = asRecord(asRecord(entry).playlist)
        for (const preview of asArray(playlist.preview_items)) {
            const item = asRecord(preview)
            const track = asRecord(item.track ?? item.metadata ?? item.original_sound)
            if (Object.keys(track).length > 0) tracks.push(track)
        }
    }
    return tracks
}
