import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IGClient } from '../../client/IGClient.js'
import { COMPAT_METHOD_COUNT, ReferenceClient } from '../reference-client.js'

const makeClient = (): IGClient =>
    new IGClient({
        sessionStore: 'memory',
        fetchImpl: async () => new Response('{}'),
        realtime: { autoConnect: false }
    })

describe('ReferenceClient', () => {
    it('exposes every reference method as a documented camelCase alias', () => {
        const methods = Object.getOwnPropertyNames(ReferenceClient.prototype).filter(
            (name) => name !== 'constructor' && name !== 'invoke'
        )

        assert.equal(methods.length, COMPAT_METHOD_COUNT)
        assert.equal(COMPAT_METHOD_COUNT, 548)
        for (const name of [
            'accountChangePicture',
            'userInfoByUsername',
            'mediaCommentInfos',
            'directSendPhoto',
            'notificationLikes',
            'bloksCaaLogin'
        ]) {
            assert.ok(methods.includes(name), `${name} must be available`)
        }
    })

    it('forwards positional arguments to the owning coordinator', async () => {
        const client = makeClient()
        const calls: unknown[][] = []
        Object.assign(client.users, {
            infoByUsername: async (...args: unknown[]) => {
                calls.push(args)
                return { pk: 42, username: args[0] }
            }
        })
        const ref = new ReferenceClient(client)

        const result = await ref.userInfoByUsername('tester')

        assert.deepEqual(calls, [['tester']])
        assert.deepEqual(result, { pk: 42, username: 'tester' })
    })

    it('maps notification shortcuts to the shared notification setter', async () => {
        const client = makeClient()
        const calls: unknown[][] = []
        Object.assign(client.notifications, {
            set: async (...args: unknown[]) => {
                calls.push(args)
                return true
            }
        })
        const ref = new ReferenceClient(client)

        assert.equal(await ref.notificationLikes('off'), true)
        assert.deepEqual(calls, [['likes', 'off']])
    })

    it('appends mode flags required by the modern coordinator', async () => {
        const client = makeClient()
        const calls: unknown[][] = []
        Object.assign(client.users, {
            mutePosts: async (...args: unknown[]) => {
                calls.push(args)
                return true
            }
        })
        Object.assign(client.discovery, {
            hashtagFollow: async (...args: unknown[]) => {
                calls.push(args)
                return true
            }
        })
        const ref = new ReferenceClient(client)

        await ref.unmutePostsFromFollow(7)
        await ref.hashtagUnfollow('igrafy')

        assert.deepEqual(calls, [
            [7, true],
            ['igrafy', true]
        ])
    })

    it('rejects instead of throwing synchronously when a target is missing', async () => {
        const ref = new ReferenceClient({ users: {} } as unknown as IGClient)

        await assert.rejects(() => ref.userInfoByUsername('tester'), /unavailable/)
    })
})
