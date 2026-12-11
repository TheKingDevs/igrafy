import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import {
    createSessionStore,
    JsonSessionStore,
    MemorySessionStore,
    SqliteSessionStore
} from '@infra/session/index.js'

const TEMP_ROOT = '/tmp/igrafy-session-test'

const session: SessionData = {
    version: 1,
    username: 'session-user',
    userId: '12345',
    cookies: { sessionid: 'cookie-value' },
    deviceSettings: {
        androidVersion: 13,
        androidRelease: '13',
        dpi: '480',
        resolution: '1080x1920',
        manufacturer: 'Google',
        model: 'Pixel',
        device: 'pixel',
        cpu: 'arm64',
        appVersion: '1.0.0',
        versionCode: '100',
        bloksVersioningId: 'bloks'
    },
    uuids: {
        phoneId: 'phone-id',
        uuid: 'uuid',
        clientSessionId: 'client-session-id',
        advertisingId: 'advertising-id',
        androidDeviceId: 'android-device-id',
        requestId: 'request-id',
        traySessionId: 'tray-session-id'
    }
}

async function makeTempDirectory(): Promise<string> {
    await mkdir(TEMP_ROOT, { recursive: true })
    return mkdtemp(join(TEMP_ROOT, 'igrafy-session-'))
}

async function readUsername(path: string): Promise<string | undefined> {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as { readonly username?: string }
    return parsed.username
}

describe('session stores', () => {
    it('round-trips a session in memory', async () => {
        const store = new MemorySessionStore()
        assert.equal(await store.load(), null)

        await store.save(session)
        assert.deepEqual(await store.load(), session)

        await store.clear()
        assert.equal(await store.load(), null)
    })

    it('round-trips a session in a JSON file', async () => {
        const directory = await makeTempDirectory()
        try {
            const path = join(directory, 'session.json')
            const store = new JsonSessionStore(path)

            await store.save(session)
            assert.deepEqual(await store.load(), session)
            assert.equal(await readUsername(path), session.username)

            await store.clear()
            assert.equal(await store.load(), null)
        } finally {
            await rm(directory, { recursive: true, force: true })
        }
    })

    it('falls back gracefully when node:sqlite is unavailable', async () => {
        const directory = await makeTempDirectory()
        try {
            const path = join(directory, 'sqlite-session.json')
            const store = new SqliteSessionStore({ path })

            await store.save(session)
            assert.deepEqual(await store.load(), session)

            if (Number(process.versions.node.split('.')[0]) < 22) {
                assert.equal(await readUsername(path), session.username)
            }

            await store.clear()
            assert.equal(await store.load(), null)
            await store.close()
        } finally {
            await rm(directory, { recursive: true, force: true })
        }
    })

    it('falls back to memory when no sqlite path is available', async () => {
        const store = createSessionStore('sqlite')
        await store.save(session)
        assert.deepEqual(await store.load(), session)
        await store.clear()
        assert.equal(await store.load(), null)
    })

    it('creates stores by kind and returns supplied stores unchanged', async () => {
        const existing = new MemorySessionStore()
        assert.equal(createSessionStore(existing), existing)
        assert.ok(createSessionStore() instanceof MemorySessionStore)
        assert.ok(createSessionStore('memory') instanceof MemorySessionStore)

        const directory = await makeTempDirectory()
        try {
            const path = join(directory, 'factory-session.json')
            assert.ok(createSessionStore('json', path) instanceof JsonSessionStore)
            assert.ok(createSessionStore('sqlite', path))
        } finally {
            await rm(directory, { recursive: true, force: true })
        }
    })

    it('rejects unsupported store kinds and missing paths', () => {
        assert.throws(
            () => createSessionStore('redis' as 'memory'),
            /Unsupported session store kind: redis/
        )
        assert.throws(() => createSessionStore('json'), /path is required/)
    })
})
