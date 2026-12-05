import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { RelationshipsCoordinator } from '@application/coordinators/relationships-coordinator.js'

type JsonRecord = Record<string, unknown>

interface Call {
    readonly endpoint: string
    readonly options: JsonRecord
}

const makeSession = (overrides: JsonRecord = {}): SessionData =>
    ({
        version: 1,
        cookies: {},
        userId: '42',
        authorization: 'Bearer parent',
        mid: 'mid-1',
        deviceSettings: { bloksVersioningId: 'bloks-1' } as SessionData['deviceSettings'],
        uuids: {
            phoneId: 'phone-1',
            uuid: 'uuid-1',
            clientSessionId: 'session-1',
            advertisingId: 'adid-1',
            androidDeviceId: 'android-1',
            requestId: 'request-1',
            traySessionId: 'tray-1'
        },
        ...overrides
    }) as SessionData

const makeApi = (responses: readonly unknown[] = []) => {
    const calls: Call[] = []
    let cursor = 0
    const api = {
        headers: () => ({}),
        request: async (endpoint: string, options: JsonRecord = {}) => {
            calls.push({ endpoint, options })
            const next = responses[cursor++] ?? { status: 'ok' }
            return next as JsonRecord
        }
    }
    return { api, calls }
}

const paramsOf = (call: Call | undefined): JsonRecord => call?.options.params as JsonRecord

const dataOf = (call: Call | undefined): JsonRecord => call?.options.data as JsonRecord

const variablesOf = (call: Call | undefined): JsonRecord =>
    JSON.parse(String(dataOf(call).variables)) as JsonRecord

describe('RelationshipsCoordinator', () => {
    it('reads a single friendship status', async () => {
        const payload = { status: 'ok', following: true }
        const { api, calls } = makeApi([payload])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.deepEqual(await coordinator.friendship(7), payload)
        assert.equal(calls[0]?.endpoint, 'friendships/show/7/')
        assert.equal(calls[0]?.options.method, 'GET')
        assert.equal(paramsOf(calls[0]).is_external_deeplink_profile_view, 'false')
    })

    it('reads bulk friendship statuses and respects the limit', async () => {
        const { api, calls } = makeApi([
            { friendship_statuses: { '1': { following: true }, '2': { following: false } } }
        ])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        const result = await coordinator.friendships([1, 2, 3], 2)

        assert.deepEqual(result, [
            { user_id: '1', following: true },
            { user_id: '2', following: false }
        ])
        assert.equal(calls[0]?.endpoint, 'friendships/show_many/')
        assert.equal(dataOf(calls[0]).user_ids, '1,2')
        assert.equal(dataOf(calls[0])._uuid, 'uuid-1')
        assert.equal(calls[0]?.options.signed, false)
    })

    it('searches followers and following with the follow-list parameters', async () => {
        const { api, calls } = makeApi([{ users: [{ pk: 1 }, { pk: 2 }] }, { users: [{ pk: 3 }] }])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        await coordinator.searchFollowers(5, 'alice')
        assert.equal(calls[0]?.endpoint, 'friendships/5/followers/')
        assert.equal(paramsOf(calls[0]).query, 'alice')
        assert.equal(paramsOf(calls[0]).search_surface, 'follow_list_page')
        assert.equal(paramsOf(calls[0]).enable_groups, 'true')

        assert.deepEqual(await coordinator.searchFollowing(5, 'bob', 1), [{ pk: 3 }])
        assert.equal(calls[1]?.endpoint, 'friendships/5/following/')
        assert.equal(paramsOf(calls[1]).includes_hashtags, 'false')
    })

    it('paginates private follower lists from GraphQL cursors', async () => {
        const page = (users: number[], next: string | null) => ({
            data: {
                xdt_api__v1__friendships__followers: {
                    users: users.map((pk) => ({ pk })),
                    next_max_id: next
                }
            }
        })
        const { api, calls } = makeApi([page([1, 2], 'cursor-2'), page([3], null)])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.deepEqual(await coordinator.privateFollowers(9, 3), [
            { pk: 1 },
            { pk: 2 },
            { pk: 3 }
        ])
        assert.equal(calls.length, 2)
        assert.equal(calls[0]?.endpoint, 'graphql/query')
        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(dataOf(calls[0]).client_doc_id, '284797047911918316998205836755')
        assert.equal(dataOf(calls[1]).client_doc_id, '284797047911918316998205836755')
        assert.equal(
            (calls[1]?.options.headers as JsonRecord)['X-Root-Field-Name'],
            'xdt_api__v1__friendships__followers'
        )
        const secondVariables = variablesOf(calls[1])
        assert.equal(String(secondVariables.max_id), 'cursor-2')
        assert.equal((secondVariables.request_data as JsonRecord).rank_token, 'uuid-1')
    })

    it('returns raw GraphQL list records and limits their users', async () => {
        const { api, calls } = makeApi([
            {
                data: {
                    xdt_api__v1__friendships__following: {
                        users: [{ pk: 1 }, { pk: 2 }],
                        next_max_id: 'next'
                    }
                }
            }
        ])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        const result = await coordinator.followingList(9, 1)

        assert.deepEqual(result, { users: [{ pk: 1 }], next_max_id: 'next' })
        assert.equal(dataOf(calls[0]).client_doc_id, '16104639286363954576550227636')
        assert.equal(variablesOf(calls[0]).user_id, '9')
    })

    it('reads profile streams and per-user feed streams', async () => {
        const { api, calls } = makeApi([
            { stream_rows: [{ user: { pk: 1 } }, { user: { pk: 2 } }] },
            { items: [{ pk: 10 }, { pk: 11 }] }
        ])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.deepEqual(await coordinator.profileStream(8, 1), {
            stream_rows: [{ user: { pk: 1 } }]
        })
        assert.equal(calls[0]?.endpoint, 'users/8/info_stream/')
        assert.equal(dataOf(calls[0]).from_module, 'feed_timeline')

        assert.deepEqual(await coordinator.userFeed(8, 1), { items: [{ pk: 10 }] })
        assert.equal(calls[1]?.endpoint, 'feed/user_stream/8/')
        assert.equal(dataOf(calls[1])._uuid, 'uuid-1')
    })

    it('calls the private GraphQL clips and inbox queries', async () => {
        const { api, calls } = makeApi([{ data: {} }, { data: {} }])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        await coordinator.clipsProfile(11, 4)
        assert.equal(dataOf(calls[0]).client_doc_id, '209049231614685382737238866578')
        assert.equal(dataOf(calls[0]).fb_api_req_friendly_name, 'ClipsProfileQuery')
        const clipsVariables = variablesOf(calls[0])
        const clipsData = clipsVariables.data as JsonRecord
        assert.equal(clipsData.target_user_id, '11')
        assert.equal(clipsData.page_size, 4)

        await coordinator.inboxTrayForUser(11)
        assert.equal(dataOf(calls[1]).client_doc_id, '2035639076042015234490020607')
        assert.equal(variablesOf(calls[1]).user_id, '11')
        assert.equal(variablesOf(calls[1]).should_fetch_content_note_stack_video_info, false)
    })

    it('walks the report prompt flow and returns its confirmation', async () => {
        const { api, calls } = makeApi([
            { response: { context: 'ctx-1' } },
            { response: { context: 'ctx-2' } },
            { response: { context: 'ctx-3' } },
            { response: { context: 'ctx-3', follow_up_actions: true } }
        ])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.equal(await coordinator.report(15), true)
        assert.equal(calls.length, 4)
        for (const call of calls) {
            assert.equal(call.endpoint, 'reports/get_frx_prompt/')
            assert.equal(call.options.signed, false)
        }
        assert.equal(dataOf(calls[0]).object_id, '15')
        assert.equal(dataOf(calls[0]).frx_prompt_request_type, '1')
        assert.equal(dataOf(calls[1]).context, 'ctx-1')
        assert.equal(dataOf(calls[1]).selected_tag_types, '["ig_report_account"]')
        assert.equal(dataOf(calls[3]).selected_tag_types, '["ig_spam_v3"]')
    })

    it('links and unlinks address book contacts', async () => {
        const contacts = [
            {
                first_name: 'Test',
                last_name: 'Contact',
                phone_numbers: [{ phone_number: '+15555550123' }],
                email_addresses: []
            }
        ]
        const { api, calls } = makeApi([{ status: 'ok' }, { status: 'ok' }])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        await coordinator.addressBookLink(contacts)
        assert.equal(calls[0]?.endpoint, 'address_book/link/')
        assert.equal(paramsOf(calls[0]).include, 'extra_display_name,thumbnails')
        assert.deepEqual(JSON.parse(String(dataOf(calls[0]).contacts)), contacts)
        assert.equal(dataOf(calls[0])._uid, '42')

        await coordinator.addressBookUnlink()
        assert.equal(calls[1]?.endpoint, 'address_book/unlink/')
        assert.equal(calls[1]?.options.method, 'POST')
    })

    it('recommends accounts by category and expands user suggestions', async () => {
        const { api, calls } = makeApi([
            { users: [{ pk: 1 }, { pk: 2 }, { pk: 3 }] },
            { users: [{ pk: 21 }, { pk: 22 }] },
            { items: [{ pk: 21 }] }
        ])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.deepEqual(await coordinator.recommendedForCategory(77, 2), {
            users: [{ pk: 1 }, { pk: 2 }]
        })
        assert.equal(calls[0]?.endpoint, 'discover/recommended_accounts_for_category/')
        assert.equal(paramsOf(calls[0]).category_id, '77')

        assert.deepEqual(await coordinator.suggestionDetails(30), { items: [{ pk: 21 }] })
        assert.equal(calls[1]?.endpoint, 'discover/chaining/')
        assert.equal(paramsOf(calls[1]).target_id, '30')
        assert.equal(calls[2]?.endpoint, 'discover/fetch_suggestion_details/')
        assert.equal(paramsOf(calls[2]).chained_ids, '21,22')
        assert.equal(paramsOf(calls[2]).include_social_context, '1')
    })

    it('reads featured accounts and the account family', async () => {
        const { api, calls } = makeApi([{ accounts: [] }, { family: [] }])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        assert.deepEqual(await coordinator.featuredAccounts(), { accounts: [] })
        assert.equal(calls[0]?.endpoint, 'multiple_accounts/get_featured_accounts/')
        assert.equal(paramsOf(calls[0]).target_user_id, '42')

        assert.deepEqual(await coordinator.accountFamily(), { family: [] })
        assert.equal(calls[1]?.endpoint, 'multiple_accounts/get_account_family/')
    })

    it('validates secondary account creation inputs', async () => {
        const { api } = makeApi()
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        await assert.rejects(() => coordinator.createSecondaryAccount('bad name!'))
        const anonymous = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession({ authorization: undefined })
        })
        await assert.rejects(() => anonymous.createSecondaryAccount('new.user'))
    })

    it('creates a secondary account through the Accounts Center flow', async () => {
        const flow = {
            flow_type: 'spc',
            flow_name: 'secondary_profile_creation_ig_default'
        }
        const continuation = (context: string) => ({
            layout: {
                bloks_payload: {
                    action: JSON.stringify({
                        reg_context: context,
                        reg_info: JSON.stringify({ waterfall_id: 'w' }),
                        flow_info: JSON.stringify(flow),
                        action: 1,
                        is_tds_reg_flow: 0,
                        should_ignore_suma_check: 0,
                        app_id: 0
                    })
                }
            }
        })
        const registration = {
            data: {
                action: JSON.stringify({
                    registration_response: JSON.stringify({
                        account_created: true,
                        status: 'ok',
                        created_user: { pk: '99', id: '99', username: 'new.user' }
                    }),
                    headers: JSON.stringify({ 'ig-set-authorization': 'Bearer IGT:2:new' })
                })
            }
        }
        const { api, calls } = makeApi([
            continuation('ctx-entry'),
            continuation('ctx-username'),
            continuation('ctx-optin'),
            registration
        ])
        const coordinator = new RelationshipsCoordinator({
            api: api as never,
            session: makeSession()
        })

        const result = await coordinator.createSecondaryAccount('new.user')

        assert.equal(result.user.pk, '99')
        assert.equal(result.settings.userId, '99')
        assert.equal(result.settings.authorization, 'Bearer IGT:2:new')
        assert.equal(calls.length, 4)
        assert.equal(calls[0]?.endpoint, 'graphql_www')
        assert.equal(calls[0]?.options.url, 'https://b.i.instagram.com/graphql_www')
        assert.equal((calls[0]?.options.headers as JsonRecord).Authorization, 'Bearer parent')
        assert.equal(dataOf(calls[0]).client_doc_id, '356548512611906258864738750706')
        const wrapper = variablesOf(calls[1]).params as JsonRecord
        const inner = JSON.parse(String(wrapper.params)) as JsonRecord
        const usernamePayload = JSON.parse(String(inner.params)) as JsonRecord
        assert.equal(
            (usernamePayload.client_input_params as JsonRecord).validation_text,
            'new.user'
        )
        assert.equal(calls[3]?.endpoint, 'graphql_www')
    })
})
