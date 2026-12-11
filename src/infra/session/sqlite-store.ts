import { chmod, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { SessionData, SessionStore } from '@domain/types/session.js'
import { FileSessionStore, MemorySessionStore } from './session-store.js'

const SESSION_KEY = 'default'
const SQLITE_MODULE_NAME = 'node:sqlite'
const CREATE_TABLE =
    'CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, json TEXT NOT NULL)'

type SqliteParameter = string | number | bigint | null | Uint8Array

interface SqliteRow {
    readonly [column: string]: unknown
}

interface SqliteStatementLike {
    readonly get: (
        ...parameters: readonly SqliteParameter[]
    ) => SqliteRow | undefined | Promise<SqliteRow | undefined>
    readonly run: (...parameters: readonly SqliteParameter[]) => unknown | Promise<unknown>
}

interface SqliteDatabaseLike {
    readonly exec: (sql: string) => unknown | Promise<unknown>
    readonly prepare: (sql: string) => SqliteStatementLike | Promise<SqliteStatementLike>
    readonly close: () => unknown | Promise<unknown>
}

type SqliteDatabaseConstructor = new (path: string) => SqliteDatabaseLike

interface SqliteModuleLike {
    readonly Database?: SqliteDatabaseConstructor
    readonly DatabaseSync?: SqliteDatabaseConstructor
}

/** Options for the SQLite-backed session store. */
export interface SqliteSessionStoreOptions {
    /** File path for the database. When omitted the store falls back to memory if node:sqlite is missing. */
    readonly path?: string
}

/**
 * Loads node:sqlite through a variable specifier so TypeScript does not try to
 * resolve typings that are absent on older Node versions.
 */
async function loadSqliteModule(): Promise<SqliteModuleLike | null> {
    try {
        const moduleName: string = SQLITE_MODULE_NAME
        const imported: unknown = await import(moduleName)
        return imported && typeof imported === 'object' ? (imported as SqliteModuleLike) : null
    } catch {
        // node:sqlite is not available in this runtime.
        return null
    }
}

async function probeConstructor(constructor: SqliteDatabaseConstructor): Promise<boolean> {
    try {
        const database = new constructor(':memory:')
        await database.exec('SELECT 1')
        await database.close()
        return true
    } catch {
        // The constructor exists but cannot open a usable database.
        return false
    }
}

async function selectConstructor(): Promise<SqliteDatabaseConstructor | null> {
    const sqlite = await loadSqliteModule()
    if (!sqlite) return null

    const asyncConstructor = sqlite.Database
    if (asyncConstructor && (await probeConstructor(asyncConstructor))) return asyncConstructor

    const syncConstructor = sqlite.DatabaseSync
    if (syncConstructor && (await probeConstructor(syncConstructor))) return syncConstructor

    return null
}

/** Session store backed by node:sqlite when present, with JSON/memory fallback. */
export class SqliteSessionStore implements SessionStore {
    private readonly path: string | undefined
    private database: SqliteDatabaseLike | null = null
    private fallback: SessionStore | null = null
    private initialization: Promise<void> | null = null

    public constructor(options: SqliteSessionStoreOptions = {}) {
        this.path = options.path
    }

    public async load(): Promise<SessionData | null> {
        await this.initialize()
        if (this.fallback) return this.fallback.load()

        const statement = await this.activeDatabase.prepare(
            'SELECT json FROM sessions WHERE key = ?'
        )
        const row = await statement.get(SESSION_KEY)
        const json = row?.['json']
        return typeof json === 'string' ? (JSON.parse(json) as SessionData) : null
    }

    public async save(session: SessionData): Promise<void> {
        await this.initialize()
        if (this.fallback) return this.fallback.save(session)

        const statement = await this.activeDatabase.prepare(
            'INSERT OR REPLACE INTO sessions (key, json) VALUES (?, ?)'
        )
        await statement.run(SESSION_KEY, JSON.stringify(session))
    }

    public async clear(): Promise<void> {
        await this.initialize()
        if (this.fallback) return this.fallback.clear()

        const statement = await this.activeDatabase.prepare('DELETE FROM sessions WHERE key = ?')
        await statement.run(SESSION_KEY)
    }

    /** Releases the database handle. Calling it twice is safe. */
    public async close(): Promise<void> {
        if (this.initialization) await this.initialization
        const database = this.database
        this.database = null
        this.initialization = null
        if (database) await database.close()
    }

    private get activeDatabase(): SqliteDatabaseLike {
        if (!this.database) throw new Error('SQLite session store is closed')
        return this.database
    }

    private initialize(): Promise<void> {
        if (!this.initialization) {
            this.initialization = this.initializeOnce().catch((error: unknown) => {
                this.initialization = null
                throw error
            })
        }
        return this.initialization
    }

    private async initializeOnce(): Promise<void> {
        const constructor = await selectConstructor()
        if (!constructor) {
            this.useFallback()
            return
        }

        try {
            if (this.path) {
                const directory = dirname(this.path)
                await mkdir(directory, { recursive: true })
                // The directory holds a session database; restrict it even
                // when it already existed with looser permissions.
                await chmod(directory, 0o700).catch(() => undefined)
            }
            const database = new constructor(this.path ?? ':memory:')
            await database.exec(CREATE_TABLE)
            this.database = database
            if (this.path) {
                // Restrict the database file even when it already existed.
                await chmod(this.path, 0o600).catch(() => undefined)
            }
        } catch {
            // An unusable path is treated the same as a missing node:sqlite module.
            this.useFallback()
        }
    }

    private useFallback(): void {
        if (!this.fallback) {
            this.fallback = this.path ? new FileSessionStore(this.path) : new MemorySessionStore()
        }
    }
}
