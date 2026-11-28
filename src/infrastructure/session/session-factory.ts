import type { SessionStore, SessionStoreKind } from '../../domain/types/session.js'
import { FileSessionStore, MemorySessionStore } from './session-store.js'
import { SqliteSessionStore } from './sqlite-store.js'

/** Names accepted by the session store factory. */
export type { SessionStoreKind } from '../../domain/types/session.js'

/** JSON session store alias matching the public store kind names. */
export class JsonSessionStore extends FileSessionStore {}

/**
 * Creates a session store from a kind name. An existing store is returned unchanged.
 * SQLite detection is lazy, so 'sqlite' never throws on runtimes without node:sqlite.
 */
export function createSessionStore(
    kind: SessionStoreKind | SessionStore = 'memory',
    path?: string
): SessionStore {
    if (typeof kind !== 'string') return kind

    switch (kind) {
        case 'memory':
            return new MemorySessionStore()
        case 'json':
            return new JsonSessionStore(requirePath(kind, path))
        case 'sqlite':
            return new SqliteSessionStore({ path })
        default:
            throw new Error(`Unsupported session store kind: ${String(kind)}`)
    }
}

function requirePath(kind: SessionStoreKind, path: string | undefined): string {
    if (!path) throw new Error(`A path is required for the ${kind} session store`)
    return path
}
