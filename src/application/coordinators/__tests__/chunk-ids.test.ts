import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeApi, makeSession } from '../../../__tests__/factories.js'
import { collectChunks, cursorString } from '../content-chunk.js'
import { UsersCoordinator } from '../content-users.js'
import { ThreadCoordinator } from '../thread-coordinator.js'

describe('chunk pagination', () => {
    it('preserves numeric cursors instead of dropping them', async () => {
        assert.equal(cursorString(123456789), '123456789')
        assert.equal(cursorString('9007199254740993'), '9007199254740993')
        assert.equal(cursorString(''), undefined)
        assert.equal(cursorString(undefined), undefined)

        const { api, calls } = makeApi((call) =>
            call.options.params?.max_id === undefined
                ? { users: [{ pk: 1 }], next_max_id: 987654321 }
                : { users: [{ pk: 2 }] }
        )
        const users = new UsersCoordinator({ api, session: makeSession() })
        const chunk = await users.followersV1Chunk(7, 0)
        assert.equal(chunk.nextMaxId, '987654321')
        const drained = await users.followersV1(7, 0)
        assert.deepEqual(
            drained.map((user) => user.pk),
            [1, 2]
        )
        assert.equal(calls.at(-1)?.options.params?.max_id, '987654321')
    })

    it('stops on a repeated cursor and deduplicates items', async () => {
        let page = 0
        const items = await collectChunks(async () => {
            page += 1
            return { items: [{ pk: 1 }, { pk: 1 }, { pk: page + 1 }], nextMaxId: 'same' }
        })
        assert.equal(page, 2)
        assert.deepEqual(
            items.map((item) => item.pk),
            [1, 2, 3]
        )
    })

    it('treats amount 0 as all and a positive amount as a cap', async () => {
        const fetchChunk = async (cursor?: string) =>
            cursor ? { items: [{ pk: 3 }] } : { items: [{ pk: 1 }, { pk: 2 }], nextMaxId: 'next' }
        assert.equal((await collectChunks(fetchChunk, 0)).length, 3)
        assert.equal((await collectChunks(fetchChunk)).length, 3)
        assert.equal((await collectChunks(fetchChunk, 2)).length, 2)
    })
})

describe('id precision', () => {
    it('sends recipient_users without rounding large ids', async () => {
        const { api, calls } = makeApi(() => ({ status: 'ok', thread_id: '1' }))
        const threads = new ThreadCoordinator({
            api,
            session: makeSession(),
            actions: {} as never
        } as never)
        const big = '9007199254740993'
        await threads.createGroup([big, '42'])
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.recipient_users, `[${big},42]`)
    })
})
