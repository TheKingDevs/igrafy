import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import { compactJson } from '@utils/json.js'
import { INSTAGRAM_PRIVATE_GRAPHQL_URL } from '@shared/instagram-links.js'
import { generateUuid } from '@utils/random.js'
import {
    boolFromStatus,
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
const INBOX_TRAY_CLIENT_DOC_ID = '26838444193647008103482058049'
const INBOX_TRAY_FRIENDLY_NAME = 'InboxTrayRequest'
const INBOX_TRAY_ROOT_FIELD = 'xdt_get_inbox_tray_items'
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

const assertNoteAudience = (audience: NoteAudience): void => {
    if (audience !== 0 && audience !== 1) {
        throw new TypeError('Note audience must be 0 (mutual followers) or 1 (close friends)')
    }
}

/** Normalize one inbox tray item into its note record, keeping the author. */
const noteFromInboxTrayItem = (item: JsonRecord): JsonRecord | undefined => {
    const note = asRecord(item.note_dict)
    if (Object.keys(note).length === 0) return undefined
    const record: JsonRecord = { ...note }
    const id = record.note_id ?? record.id ?? item.inbox_tray_item_id ?? item.id
    if (id !== undefined && id !== null) {
        record.id = String(id)
        record.note_id ??= String(id)
    }
    if (Object.keys(asRecord(record.author)).length === 0) {
        const authorId = String(record.author_id ?? '')
        const users = asArray(asRecord(item.pog_info).pog_users).map((user) => asRecord(user))
        const author =
            users.find((user) => String(user.id ?? user.pk ?? '') === authorId) ?? users[0]
        if (author) {
            record.author = {
                pk: author.pk ?? author.id,
                username: author.username,
                full_name: author.full_name ?? '',
                profile_pic_url: author.profile_pic_url,
                is_private: author.is_private
            }
        }
    }
    return record
}

export class NotesCoordinator {
    public constructor(private readonly deps: NotesCoordinatorDependencies) {}

    /**
     * List notes from the Direct inbox tray.
     *
     * Each entry is the note record (`note_dict`) with `id`/`note_id`
     * normalized to strings and the author filled from the tray item when
     * the note itself omits it.
     */
    public async list(options: { readonly signal?: AbortSignal } = {}): Promise<JsonRecord[]> {
        const variables: JsonRecord = {
            should_fetch_friend_map_user: true,
            should_fetch_friend_map_entrypoint: false,
            should_fetch_comment_info: false,
            request: {
                include_quicksnap_pog: false,
                include_friend_map_pog: false,
                inbox_tray_item_ids_on_client: []
            },
            is_saved_media_on_map_enabled: false,
            is_location_likes_v2_enabled: true
        }
        const result = await post(
            this.deps.api,
            'graphql/query',
            {
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: INBOX_TRAY_FRIENDLY_NAME,
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                variables: compactJson(variables),
                client_doc_id: INBOX_TRAY_CLIENT_DOC_ID
            },
            {
                url: INSTAGRAM_PRIVATE_GRAPHQL_URL,
                signed: false,
                headers: {
                    'X-FB-Friendly-Name': INBOX_TRAY_FRIENDLY_NAME,
                    'X-Root-Field-Name': INBOX_TRAY_ROOT_FIELD,
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'X-Client-Doc-Id': INBOX_TRAY_CLIENT_DOC_ID,
                    Priority: 'u=3, i'
                },
                signal: options.signal
            }
        )
        for (const value of Object.values(asRecord(result.data))) {
            const payload = asRecord(value)
            if (!Array.isArray(payload.inbox_tray_items)) continue
            return payload.inbox_tray_items
                .map((item) => noteFromInboxTrayItem(asRecord(item)))
                .filter((note): note is JsonRecord => note !== undefined)
        }
        throw new Error('Failed to retrieve Instagram Notes')
    }

    /** Filter notes authored by a username. */
    public byUser(notes: ReadonlyArray<JsonRecord>, username: string): JsonRecord[] {
        const target = username.replace(/^@+/, '').toLowerCase()
        return notes.filter((note) => {
            const user = asRecord(note.user ?? note.author)
            return String(user.username ?? '').toLowerCase() === target
        })
    }

    /** First note authored by a username, when present. */
    public noteByUser(notes: ReadonlyArray<JsonRecord>, username: string): JsonRecord | undefined {
        return this.byUser(notes, username)[0]
    }

    /** First note text authored by a username. */
    public textByUser(notes: ReadonlyArray<JsonRecord>, username: string): string {
        const note = this.noteByUser(notes, username)
        return note && typeof note.text === 'string' ? note.text : ''
    }

    /** First note text authored by a username, when present. */
    public noteTextByUser(notes: ReadonlyArray<JsonRecord>, username: string): string | undefined {
        const note = this.noteByUser(notes, username)
        return note && typeof note.text === 'string' ? note.text : undefined
    }

    /**
     * Create a text note (`note_style: 0`) through the inbox tray mutation,
     * which preserves emoji in `text` exactly as given.
     */
    public create(
        text: string,
        audience: NoteAudience = 0,
        options: { readonly signal?: AbortSignal } = {}
    ): Promise<JsonRecord> {
        assertNoteAudience(audience)
        return this.createInboxTrayItem({ text, note_style: 0 }, audience, options.signal)
    }

    private async createInboxTrayItem(
        noteCreateParams: JsonRecord,
        audience: NoteAudience,
        signal?: AbortSignal
    ): Promise<JsonRecord> {
        const variables: JsonRecord = {
            should_fetch_content_note_stack_video_info: false,
            request: {
                inbox_tray_item_type: 'note',
                audience,
                additional_params: { note_create_params: noteCreateParams }
            }
        }
        const result = await post(
            this.deps.api,
            'graphql/query',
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
                url: INSTAGRAM_PRIVATE_GRAPHQL_URL,
                signed: false,
                headers: {
                    'X-FB-Friendly-Name': NOTE_CREATE_FRIENDLY_NAME,
                    'X-Root-Field-Name': NOTE_CREATE_ROOT_FIELD,
                    'X-GraphQL-Client-Library': 'pando'
                },
                signal
            }
        )
        return extractCreatedNote(result)
    }

    /**
     * Create a music note (`note_style: 1`) from a track returned by
     * `musicBrowser()` or `musicTracks()`.
     */
    public async createMusic(
        track: JsonRecord,
        options: MusicNoteOptions = {}
    ): Promise<JsonRecord> {
        const audience = options.audience ?? 0
        assertNoteAudience(audience)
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

        return this.createInboxTrayItem(
            {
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
            },
            audience,
            options.signal
        )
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

    /** Music browser for notes: unsigned POST, as the app sends it. */
    public musicBrowser(): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/notes_audio_browser/',
            { product: 'music_notes', _uuid: this.deps.session.uuids.uuid },
            { signed: false }
        )
    }

    /** Flatten the music browser playlists into selectable tracks. */
    public async musicTracks(): Promise<JsonRecord[]> {
        return flattenTracks(await this.musicBrowser())
    }

    /** Raw audio browser used by Direct music stickers. */
    public directMusicBrowser(): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'music/direct_music_sticker_audio_browser/',
            { product: 'direct_music_sticker', _uuid: this.deps.session.uuids.uuid },
            { signed: false }
        )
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
