import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { ThreadCoordinator } from '@application/coordinators/thread-coordinator.js'
import { DirectThreadNotFound, InstagramError } from '@domain/errors.js'
import { makeApi, makeSession } from '../../../__tests__/factories.js'

const threadPayload = (id: string, title = `Thread ${id}`) => ({
    thread_id: id,
    thread_title: title,
    users: [{ pk: '2', username: 'bob' }],
    items: [{ item_id: `m-${id}`, text: `hello ${id}`, thread_id: id }]
})

const makeCoordinator = (handler: Parameters<typeof makeApi>[0]) => {
    const { api, calls } = makeApi(handler)
    const coordinator = new ThreadCoordinator({
        api,
        session: makeSession(),
        logger: createNoopLogger()
    })
    return { coordinator, calls }
}

describe('ThreadCoordinator', () => {
    it('threads lists inbox threads and stops at the requested amount', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({
            inbox: { threads: [threadPayload('1'), threadPayload('2')], oldest_cursor: null }
        }))

        const threads = await coordinator.threads(1)

        assert.equal(threads.length, 1)
        assert.equal(threads[0]?.id, '1')
        assert.equal(threads[0]?.title, 'Thread 1')
        assert.equal(threads[0]?.messages[0]?.text, 'hello 1')
        assert.equal(calls[0]?.endpoint, 'direct_v2/inbox/')
        assert.equal(calls[0]?.options.params?.thread_message_limit, '10')
    })

    it('threadsChunk follows the oldest cursor for pagination', async () => {
        let page = 0
        const { coordinator, calls } = makeCoordinator(async () => {
            page += 1
            return page === 1
                ? { inbox: { threads: [threadPayload('1')], oldest_cursor: 'c1' } }
                : { inbox: { threads: [threadPayload('2')], oldest_cursor: null } }
        })

        const threads = await coordinator.threads(2)

        assert.deepEqual(
            threads.map((thread) => thread.id),
            ['1', '2']
        )
        assert.equal(calls.length, 2)
        assert.equal(calls[1]?.options.params?.cursor, 'c1')
        assert.equal(calls[1]?.options.params?.direction, 'older')
    })

    it('pendingInbox and requests read the pending inbox', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({
            inbox: { threads: [threadPayload('9')], oldest_cursor: null }
        }))

        assert.deepEqual(
            (await coordinator.pendingInbox(1)).map((thread) => thread.id),
            ['9']
        )
        assert.deepEqual(
            (await coordinator.requests(1)).map((thread) => thread.id),
            ['9']
        )
        assert.ok(calls.every((call) => call.endpoint === 'direct_v2/pending_inbox/'))
    })

    it('spamInbox reads the spam inbox', async () => {
        const { coordinator } = makeCoordinator(async () => ({
            inbox: { threads: [threadPayload('7')], oldest_cursor: null }
        }))

        assert.deepEqual(
            (await coordinator.spamInbox(1)).map((thread) => thread.id),
            ['7']
        )
    })

    it('thread accumulates messages and message finds one by id', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({
            thread: { ...threadPayload('123'), oldest_cursor: null }
        }))

        const thread = await coordinator.thread(123, 5)
        assert.equal(thread.id, '123')
        assert.equal(thread.messages.length, 1)

        const found = await coordinator.message(123, 'm-123')
        assert.equal(found.text, 'hello 123')
        await assert.rejects(() => coordinator.message(123, 'missing'), /Direct message not found/)
        assert.ok(calls.every((call) => call.endpoint === 'direct_v2/threads/123/'))
    })

    it('threadChunk maps a 404 to DirectThreadNotFound', async () => {
        const { coordinator } = makeCoordinator(async () => {
            throw new InstagramError('not found', { message: 'not found' }, 404)
        })

        await assert.rejects(() => coordinator.threadChunk(404), DirectThreadNotFound)
    })

    it('threadByParticipants requires user ids and sends them as params', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({ thread_id: '9' }))

        await assert.rejects(() => coordinator.threadByParticipants([]), /user_ids cannot be empty/)
        const result = await coordinator.threadByParticipants([1, 2])
        assert.equal(result.thread_id, '9')
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/get_by_participants/')
        assert.equal(calls[0]?.options.params?.recipient_users, '[1,2]')
    })

    it('search returns users with a username and drops the rest', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({
            user_search_results: [
                { pk: '7', username: 'bob' },
                { pk: '8' },
                { pk: '9', username: 'carol' }
            ]
        }))

        const users = await coordinator.search('bo')

        assert.deepEqual(
            users.map((user) => user.username),
            ['bob', 'carol']
        )
        assert.equal(calls[0]?.endpoint, 'direct_v2/ranked_recipients/')
        assert.equal(calls[0]?.options.params?.query, 'bo')
    })

    it('messageSearch returns messages with their threads', async () => {
        const { coordinator } = makeCoordinator(async () => ({
            results: [
                {
                    payload: { message: { item_id: 'm-1', text: 'hi' } },
                    thread: threadPayload('5')
                },
                { payload: { message: { item_id: 'm-2', text: 'yo' } }, thread: {} }
            ]
        }))

        const results = await coordinator.messageSearch('hi')

        assert.equal(results.length, 2)
        assert.equal(results[0]?.message.text, 'hi')
        assert.equal(results[0]?.thread?.id, '5')
        assert.equal(results[1]?.thread, null)
    })

    it('activePresence and presence hit their endpoints', async () => {
        const { coordinator, calls } = makeCoordinator(async ({ endpoint }) => {
            if (endpoint === 'direct_v2/get_presence_active_now/') {
                return { user_presence: { '42': { is_active: true } } }
            }
            return { status: 'ok' }
        })

        assert.deepEqual(await coordinator.activePresence(), { '42': { is_active: true } })
        await coordinator.presence([42, 43])
        assert.equal(calls[1]?.endpoint, 'direct_v2/fetch_and_subscribe_presence/')
        assert.equal(
            (calls[1]?.options.data as Record<string, unknown>).request_data,
            '["42","43"]'
        )
    })

    it('hide, title, membership and mute actions post to their endpoints', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({ status: 'ok' }))

        assert.equal(await coordinator.hide(123, true), true)
        assert.equal(await coordinator.updateTitle(123, 'New title'), true)
        assert.equal(await coordinator.addUsers(123, [2, 3]), true)
        assert.equal(await coordinator.removeUsers(123, [2]), true)
        assert.equal(await coordinator.addAdmins(123, [2]), true)
        assert.equal(await coordinator.removeAdmins(123, [2]), true)
        assert.equal(await coordinator.leaveThread(123), true)
        assert.equal(await coordinator.mute(123), true)
        assert.equal(await coordinator.unmute(123), true)
        assert.equal(await coordinator.muteVideoCall(123), true)
        assert.equal(await coordinator.unmuteVideoCall(123), true)
        assert.equal(await coordinator.muteMentions(123), true)
        assert.equal(await coordinator.unmuteMentions(123), true)
        assert.equal(await coordinator.setE2eeEligibility(4), true)
        await assert.rejects(() => coordinator.addUsers(123, []), /user_ids cannot be empty/)

        const endpoints = calls.map((call) => call.endpoint)
        for (const expected of [
            'direct_v2/threads/123/hide/',
            'direct_v2/threads/123/update_title/',
            'direct_v2/threads/123/add_user/',
            'direct_v2/threads/123/remove_users/',
            'direct_v2/threads/123/add_admins/',
            'direct_v2/threads/123/remove_admins/',
            'direct_v2/threads/123/leave/',
            'direct_v2/threads/123/mute/',
            'direct_v2/threads/123/unmute/',
            'direct_v2/threads/123/mute_video_call/',
            'direct_v2/threads/123/unmute_video_call/',
            'direct_v2/threads/123/mute_mentions/',
            'direct_v2/threads/123/unmute_mentions/',
            'direct_v2/set_e2ee_eligibility/'
        ]) {
            assert.ok(endpoints.includes(expected), `missing ${expected}`)
        }
        const hide = calls.find((call) => call.endpoint === 'direct_v2/threads/123/hide/')
        assert.equal(
            (hide?.options.data as Record<string, unknown>).should_move_future_requests_to_spam,
            true
        )
    })

    it('createGroup requires at least two users and returns the thread id', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({ thread_id: '55' }))

        await assert.rejects(() => coordinator.createGroup([1]), /At least two users are required/)
        assert.equal(await coordinator.createGroup([1, 2], 'Group'), '55')
        assert.equal(calls[0]?.endpoint, 'direct_v2/create_group_thread/')
        assert.equal((calls[0]?.options.data as Record<string, unknown>).recipient_users, '[1,2]')
    })

    it('media pages by timestamp until more_available is false', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({
            items: [{ id: 'a', timestamp: 100 }],
            more_available: false
        }))

        const items = await coordinator.media(123, 5)

        assert.deepEqual(items, [{ id: 'a', timestamp: 100 }])
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/123/media/')
    })

    it('channels, gen-ai search and interop check read their endpoints', async () => {
        const { coordinator, calls } = makeCoordinator(async ({ endpoint }) => {
            if (endpoint === 'direct_v2/get_all_channels/') {
                return { all_channels_list: [{ id: 'c1' }] }
            }
            if (endpoint === 'direct_v2/search_gen_ai_bots/') {
                return { user_search_results: [{ pk: '3', username: 'bot' }] }
            }
            if (endpoint === 'direct_v2/has_interop_upgraded/') {
                return { has_interop_upgraded: true }
            }
            return { status: 'ok' }
        })

        assert.deepEqual(await coordinator.channels(), [{ id: 'c1' }])
        assert.deepEqual(
            (await coordinator.searchGenAiBots()).map((user) => user.username),
            ['bot']
        )
        assert.equal(await coordinator.hasInteropUpgraded(), true)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'direct_v2/get_all_channels/',
                'direct_v2/search_gen_ai_bots/',
                'direct_v2/has_interop_upgraded/'
            ]
        )
    })

    it('selectableThemes parses themes and setTheme posts the theme id', async () => {
        const { coordinator, calls } = makeCoordinator(async ({ endpoint }) => {
            if (endpoint === 'direct_v2/selectable_themes/') {
                return {
                    themes: [
                        { theme_id: '123', name: 'Ocean', gradient_colors: ['#000', '#fff'] },
                        { name: 'Nameless' }
                    ]
                }
            }
            return { status: 'ok', status_code: 200 }
        })

        const themes = await coordinator.selectableThemes()
        assert.equal(themes.length, 1)
        assert.equal(themes[0]?.id, '123')
        assert.equal(themes[0]?.name, 'Ocean')

        const result = await coordinator.setTheme(123, 123)
        assert.deepEqual(result, { ok: true, status: 'ok', statusCode: 200 })
        assert.equal(calls[1]?.endpoint, 'direct_v2/threads/123/set_theme/123/')
        await assert.rejects(() => coordinator.setTheme('abc', 123), /threadId deve conter/)
    })

    it('pendingApprove approves a pending thread', async () => {
        const { coordinator, calls } = makeCoordinator(async () => ({ status: 'ok' }))

        assert.equal(await coordinator.pendingApprove(77), true)
        assert.equal(await coordinator.requestApprove(77), true)
        assert.ok(calls.every((call) => call.endpoint === 'direct_v2/threads/77/approve/'))
    })
})
