import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asArray, asRecord } from '../../shared/utils.js'
import {
    boolFromStatus,
    get,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface NotesCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export class NotesCoordinator {
    public constructor(private readonly deps: NotesCoordinatorDependencies) {}

    public async list(): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'notes/get_notes/')
        return asArray(response.items ?? response.notes).map((item) => asRecord(item))
    }

    public create(text: string, audience = 0): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'notes/create_note/', {
            text,
            audience,
            note_style: 0
        })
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
}
