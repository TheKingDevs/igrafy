import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { SessionData, SessionStore } from '@domain/types/session.js'

/** In-memory store, the default for short-lived workers and tests. */
export class MemorySessionStore implements SessionStore {
    private session: SessionData | null = null

    public async load(): Promise<SessionData | null> {
        return this.session ? structuredClone(this.session) : null
    }

    public async save(session: SessionData): Promise<void> {
        this.session = structuredClone(session)
    }

    public async clear(): Promise<void> {
        this.session = null
    }
}

/** JSON file store, equivalent to reference implementation `dump_settings`/`load_settings`. */
export class FileSessionStore implements SessionStore {
    public constructor(private readonly path: string) {}

    public async load(): Promise<SessionData | null> {
        try {
            return JSON.parse(await readFile(this.path, 'utf8')) as SessionData
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
            throw error
        }
    }

    public async save(session: SessionData): Promise<void> {
        await mkdir(dirname(this.path), { recursive: true })
        await writeFile(this.path, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 })
        // `mode` only applies when the file is created; restrict it even
        // when it already existed with looser permissions.
        await chmod(this.path, 0o600).catch(() => undefined)
    }

    public async clear(): Promise<void> {
        await rm(this.path, { force: true })
    }
}
