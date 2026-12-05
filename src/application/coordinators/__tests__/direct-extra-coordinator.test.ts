import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { DirectExtraCoordinator } from '@application/coordinators/direct-extra-coordinator.js'

interface Call {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

const makeSession = (): SessionData => ({
    version: 1,
    cookies: {},
    userId: '10',
    deviceSettings: {} as SessionData['deviceSettings'],
    uuids: {
        phoneId: 'phone',
        uuid: 'uuid',
        clientSessionId: 'client',
        advertisingId: 'adid',
        androidDeviceId: 'android',
        requestId: 'request',
        traySessionId: 'tray'
    }
})

const makeApi = (response: Record<string, unknown> = { status: 'ok' }) => {
    const calls: Call[] = []
    const api = {
        request: async (endpoint: string, options: Record<string, unknown> = {}) => {
            calls.push({ endpoint, options })
            return response
        }
    }
    return { api, calls }
}

describe('DirectExtraCoordinator', () => {
    it('updates a thread title with an unsigned request', async () => {
        const { api, calls } = makeApi()
        const coordinator = new DirectExtraCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.equal(await coordinator.updateTitle(42, 'Novo título'), true)
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/42/update_title/')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal((calls[0]?.options.data as Record<string, unknown>).title, 'Novo título')
    })

    it('creates a group thread and returns its id', async () => {
        const { api, calls } = makeApi({ status: 'ok', thread: { thread_id: 99 } })
        const coordinator = new DirectExtraCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.equal(await coordinator.createThread([1, 2], 'Grupo'), '99')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.thread_title, 'Grupo')
        assert.equal(data.recipient_users, '[1,2]')
    })

    it('validates share recipients', async () => {
        const { api } = makeApi()
        const coordinator = new DirectExtraCoordinator({
            api: api as never,
            session: makeSession()
        })

        await assert.rejects(() => coordinator.shareStory(1, {}))
        await assert.rejects(() => coordinator.shareStory(1, { userIds: [2], threadIds: [3] }))
    })

    it('reads active presence and thread media', async () => {
        const { api } = makeApi({
            status: 'ok',
            user_presence: { 1: true },
            items: [{ media: { pk: 5 } }]
        })
        const coordinator = new DirectExtraCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.deepEqual(await coordinator.activePresence(), { 1: true })
        const media = await coordinator.threadMedia(42, 5)
        assert.deepEqual(media, [{ pk: 5 }])
    })

    it('sends and removes message reactions', async () => {
        const { api, calls } = makeApi()
        const coordinator = new DirectExtraCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.equal(await coordinator.likeMessage(42, 7, { clientContext: 'original' }), true)
        assert.equal(await coordinator.unlikeMessage(42, 7), true)
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/broadcast/reaction/')
        const created = calls[0]?.options.data as Record<string, unknown>
        const deleted = calls[1]?.options.data as Record<string, unknown>
        assert.equal(created.reaction_status, 'created')
        assert.equal(created.original_message_client_context, 'original')
        assert.equal(deleted.reaction_status, 'deleted')
    })

    it('shares feed media to a thread', async () => {
        const { api, calls } = makeApi({ status: 'ok', payload: { item_id: 'm-1' } })
        const coordinator = new DirectExtraCoordinator({
            api: api as never,
            session: makeSession()
        })

        const message = await coordinator.shareMedia('123_456', { threadIds: [9] })

        assert.deepEqual(message, { item_id: 'm-1' })
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/broadcast/media_share/')
        assert.deepEqual(calls[0]?.options.params, { media_type: 'photo' })
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.media_id, '123')
        assert.equal(data.thread_ids, '[9]')
        assert.equal(data.inventory_source, 'media_or_ad')
    })
})
