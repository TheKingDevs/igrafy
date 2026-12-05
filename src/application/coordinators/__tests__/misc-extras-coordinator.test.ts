import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { MiscExtrasCoordinator } from '@application/coordinators/misc-extras-coordinator.js'

interface ApiCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

type ApiHandler = (endpoint: string, options: Record<string, unknown>) => Record<string, unknown>

const makeHarness = (handler: ApiHandler = () => ({ status: 'ok' })) => {
    const calls: ApiCall[] = []
    const api = {
        headers: () => ({}),
        request: async (endpoint: string, options: Record<string, unknown> = {}) => {
            calls.push({ endpoint, options })
            return handler(endpoint, options)
        }
    } as unknown as PrivateApiPort

    const session: SessionData = {
        version: 1,
        cookies: { csrftoken: 'csrf-1' },
        userId: '42',
        token: 'csrf-1',
        deviceSettings: IG_DEFAULT_DEVICE,
        uuids: {
            phoneId: 'phone-1',
            uuid: 'uuid-1',
            clientSessionId: 'client-1',
            advertisingId: 'adid-1',
            androidDeviceId: 'android-1',
            requestId: 'request-1',
            traySessionId: 'tray-1'
        }
    }

    return { coordinator: new MiscExtrasCoordinator({ api, session }), calls }
}

const dataOf = (call: ApiCall): Record<string, unknown> =>
    (call.options.data ?? {}) as Record<string, unknown>

const paramsOf = (call: ApiCall): Record<string, unknown> =>
    (call.options.params ?? {}) as Record<string, unknown>

const headersOf = (call: ApiCall): Record<string, string> =>
    (call.options.headers ?? {}) as Record<string, string>

describe('MiscExtrasCoordinator account helpers', () => {
    it('toggles the AI label through GraphQL and returns refreshed account info', async () => {
        const { coordinator, calls } = makeHarness((endpoint) =>
            endpoint === 'accounts/current_user/'
                ? { user: { pk: 42, is_ai_label_enabled: true } }
                : { status: 'ok' }
        )

        assert.deepEqual(await coordinator.setAiInfo(true), {
            pk: 42,
            is_ai_label_enabled: true
        })
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['graphql/query', 'accounts/current_user/']
        )
        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(calls[0]?.options.method, 'POST')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(
            dataOf(calls[0]!).fb_api_req_friendly_name,
            'AIGMUpdateAccountLabelVisibilityMutation'
        )
        assert.deepEqual(JSON.parse(String(dataOf(calls[0]!).variables)), { is_enabled: true })
        assert.equal(headersOf(calls[0]!)['X-Client-Doc-Id'], '85502578717429613610069073956')
        assert.equal(paramsOf(calls[1]!).edit, 'true')
    })

    it('converts to business, creator and custom professional targets', async () => {
        const { coordinator, calls } = makeHarness((endpoint) =>
            endpoint === 'accounts/current_user/' ? { user: { pk: 42 } } : { status: 'ok' }
        )

        assert.deepEqual(await coordinator.convertToBusiness({ shouldShowPublicContacts: true }), {
            pk: 42
        })
        await coordinator.convertToCreator()
        await coordinator.convertToProfessional({
            toAccountType: 2,
            categoryId: 'cat-9',
            entryPoint: 'settings_page',
            extraData: { custom_flag: 'yes' }
        })

        const convertCalls = calls.filter(
            (call) => call.endpoint === 'business/account/convert_account/'
        )
        assert.equal(convertCalls.length, 3)
        assert.equal(dataOf(convertCalls[0]!).to_account_type, '2')
        assert.equal(dataOf(convertCalls[0]!).should_show_public_contacts, '1')
        assert.equal(dataOf(convertCalls[0]!).should_show_category, '1')
        assert.equal(dataOf(convertCalls[0]!).category_id, '2347428775505624')
        assert.equal(dataOf(convertCalls[0]!).creator_destination_migration, 'false')
        assert.equal(dataOf(convertCalls[0]!)._uuid, 'uuid-1')
        assert.equal(dataOf(convertCalls[0]!).device_id, 'android-1')

        assert.equal(dataOf(convertCalls[1]!).to_account_type, '3')
        assert.equal(dataOf(convertCalls[1]!).should_show_public_contacts, '0')

        assert.equal(dataOf(convertCalls[2]!).to_account_type, '2')
        assert.equal(dataOf(convertCalls[2]!).category_id, 'cat-9')
        assert.equal(dataOf(convertCalls[2]!).entry_point, 'settings_page')
        assert.equal(dataOf(convertCalls[2]!).custom_flag, 'yes')
    })
})

describe('MiscExtrasCoordinator collections', () => {
    it('resolves a collection by name and paginates its media', async () => {
        const { coordinator, calls } = makeHarness((endpoint, options) => {
            const params = paramsOf({ endpoint, options })
            if (endpoint === 'collections/list/') {
                if (params.max_id === '') {
                    return {
                        status: 'ok',
                        items: [{ name: 'Other', collection_id: '10' }],
                        next_max_id: 'more'
                    }
                }
                if (params.max_id === 'more') {
                    return {
                        status: 'ok',
                        items: [{ name: 'Favorites', collection_id: '11' }],
                        max_id: 'done'
                    }
                }
                return { status: 'ok', items: [] }
            }
            if (endpoint === 'feed/collection/11/') {
                if (params.max_id === '') {
                    return {
                        status: 'ok',
                        items: [{ media: { pk: 1 } }, { media: { pk: 2 } }],
                        next_max_id: 'cursor-2'
                    }
                }
                return { status: 'ok', items: [{ media: { pk: 3 } }] }
            }
            return { status: 'ok' }
        })

        assert.deepEqual(await coordinator.collectionMediasByName('Favorites', 3), [
            { pk: 1 },
            { pk: 2 },
            { pk: 3 }
        ])
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'collections/list/',
                'collections/list/',
                'collections/list/',
                'feed/collection/11/',
                'feed/collection/11/'
            ]
        )
        assert.equal(
            paramsOf(calls[0]!).collection_types,
            '["ALL_MEDIA_AUTO_COLLECTION","PRODUCT_AUTO_COLLECTION","MEDIA"]'
        )
        assert.equal(paramsOf(calls[1]!).max_id, 'more')
        assert.equal(paramsOf(calls[3]!).max_id, '')
        assert.equal(paramsOf(calls[3]!).include_igtv_preview, 'false')
        assert.equal(paramsOf(calls[4]!).max_id, 'cursor-2')
    })

    it('uses liked and saved feed endpoints and honors a zero amount', async () => {
        const { coordinator, calls } = makeHarness((_endpoint) => ({
            status: 'ok',
            items: [{ pk: 9 }]
        }))

        assert.deepEqual(await coordinator.collectionMediasV1('liked', 0), [])
        assert.equal(calls.length, 0)

        assert.deepEqual(await coordinator.collectionMediasV1('liked', 1), [{ pk: 9 }])
        assert.deepEqual(await coordinator.collectionMediasV1('custom-collection', 1), [{ pk: 9 }])
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['feed/liked/', 'feed/saved/posts/']
        )
    })
})

describe('MiscExtrasCoordinator comments and discovery', () => {
    it('reads one comment and the bulk comment digest', async () => {
        const { coordinator, calls } = makeHarness((endpoint) => {
            if (endpoint === 'media/123/comment/456/info/') {
                return { status: 'ok', comment: { pk: 456, text: 'nice' } }
            }
            return { status: 'ok', comment_infos: { '123_456': { comment_count: 1 } } }
        })

        assert.deepEqual(await coordinator.commentInfo('123_9', 456), {
            pk: 456,
            text: 'nice'
        })
        assert.equal(calls[0]?.endpoint, 'media/123/comment/456/info/')

        const digest = await coordinator.commentInfos(123, [456, 457])
        assert.deepEqual(digest.comment_infos, { '123_456': { comment_count: 1 } })
        assert.equal(calls[1]?.endpoint, 'media/comment_infos/')
        assert.equal(paramsOf(calls[1]!).media_ids, '123,456,457')
        assert.equal(paramsOf(calls[1]!).can_support_carousel_mentions, 'false')
    })

    it('reads explore metadata, builds location data and shares media to a story', async () => {
        const { coordinator, calls } = makeHarness((endpoint) => {
            if (endpoint === '/v1/discover/media_metadata/') {
                return { status: 'ok', media_or_ad: { pk: 77 } }
            }
            if (endpoint === 'locations/88/location_info/') {
                return {
                    status: 'ok',
                    name: 'Cafe',
                    address: 'Main Street',
                    lat: 1.5,
                    lng: -2.5,
                    facebook_places_id: 'fb-88'
                }
            }
            return { status: 'ok', media: { pk: 99 } }
        })

        assert.deepEqual(await coordinator.explorePageMediaInfo('77_42'), { pk: 77 })
        assert.equal(paramsOf(calls[0]!).media_id, '77')

        assert.deepEqual(await coordinator.locationBuild(88), {
            name: 'Cafe',
            address: 'Main Street',
            lat: 1.5,
            lng: -2.5,
            facebook_places_id: 'fb-88',
            external_source: 'facebook_places'
        })

        assert.deepEqual(await coordinator.shareToStory('77_42'), {
            status: 'ok',
            media: { pk: 99 }
        })
        assert.equal(calls[2]?.endpoint, 'media/77/share_to_story/')
        assert.equal(dataOf(calls[2]!).media_id, '77')
        assert.equal(dataOf(calls[2]!).container_module, 'reel_feed_timeline')
        assert.equal(dataOf(calls[2]!)._uuid, 'uuid-1')
    })

    it('reads the compact web profile and the new-feed flag', async () => {
        const { coordinator, calls } = makeHarness((endpoint, options) => {
            if (
                endpoint === 'graphql/query' &&
                options.url === 'https://www.instagram.com/graphql/query/'
            ) {
                return { data: { user: { pk: 42, username: 'ig_user' } } }
            }
            return { status: 'ok', new_feed_posts_exist: true }
        })

        assert.deepEqual(await coordinator.userShortGql(42), { pk: 42, username: 'ig_user' })
        assert.equal(calls[0]?.options.url, 'https://www.instagram.com/graphql/query/')
        assert.equal(dataOf(calls[0]!).doc_id, '28036671149327607')
        const variables = JSON.parse(String(dataOf(calls[0]!).variables)) as Record<string, unknown>
        assert.equal(variables.id, '42')
        assert.equal(variables.render_surface, 'PROFILE')
        assert.equal(headersOf(calls[0]!).Referer, 'https://www.instagram.com/42/')
        assert.equal(headersOf(calls[0]!)['X-CSRFToken'], 'csrf-1')

        assert.equal(await coordinator.newFeedExist(), true)
        assert.equal(calls[1]?.endpoint, 'feed/new_feed_posts_exist/')
    })
})

describe('MiscExtrasCoordinator fundraiser, GraphQL and search', () => {
    it('reads standalone fundraiser info', async () => {
        const { coordinator, calls } = makeHarness(() => ({
            status: 'ok',
            fundraiser: { id: 'f1' }
        }))

        assert.deepEqual(await coordinator.standaloneFundraiserInfo('f1'), {
            status: 'ok',
            fundraiser: { id: 'f1' }
        })
        assert.equal(calls[0]?.endpoint, 'fundraiser/f1/standalone_fundraiser_info/')
    })

    it('sends the private GraphQL queries with their friendly names and root fields', async () => {
        const { coordinator, calls } = makeHarness(() => ({ data: { ok: true } }))

        await coordinator.memoriesPog()
        await coordinator.realtimeRegionHint()
        await coordinator.topAudioTrendsEligibleCategories()
        await coordinator.updateInboxTrayLastSeen()

        assert.deepEqual(
            calls.map((call) => dataOf(call).fb_api_req_friendly_name),
            [
                'MemoriesPogQuery',
                'IGRealtimeRegionHintQuery',
                'GetTopAudioTrendsEligibleCategories',
                'UpdateInboxTrayLastSeenTimestamp'
            ]
        )
        assert.deepEqual(
            calls.map((call) => headersOf(call)['X-Root-Field-Name']),
            [
                'xdt_get_story_memories_pog',
                'xdt_igd_msg_region',
                'xdt_top_audio_trends_eligible_tabs',
                '__typename'
            ]
        )
        assert.deepEqual(
            calls.map((call) => dataOf(call).client_doc_id),
            [
                '4160563056814166588457451196',
                '52232106018313849661757113193',
                '10243243298540497152200027985',
                '41048505499858972910914091441'
            ]
        )
        assert.deepEqual(JSON.parse(String(dataOf(calls[0]!).variables)), {
            request: { user_id: 0 }
        })
        assert.equal(headersOf(calls[1]!).Priority, 'u=3, i')
        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(calls[0]?.options.signed, false)
    })

    it('queries both typeahead surfaces with the search payload', async () => {
        const { coordinator, calls } = makeHarness(() => ({ status: 'ok', list: [] }))

        await coordinator.typeahead('coffee')
        await coordinator.typeaheadStream('coffee', 5)

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['fbsearch/keyword_typeahead/', 'fbsearch/typeahead_stream/']
        )
        assert.equal(paramsOf(calls[0]!).search_surface, 'typeahead_search_page')
        assert.equal(paramsOf(calls[0]!).context, 'blended')
        assert.equal(paramsOf(calls[0]!).query, 'coffee')
        assert.equal(paramsOf(calls[0]!).count, 30)
        assert.equal(paramsOf(calls[1]!).count, 5)
    })
})
