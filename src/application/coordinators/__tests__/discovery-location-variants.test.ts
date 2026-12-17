import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import { DiscoveryCoordinator } from '@application/coordinators/content-discovery.js'
import { MiscExtrasCoordinator } from '@application/coordinators/misc-extras-coordinator.js'

type JsonRecord = Record<string, unknown>

interface Call {
    readonly endpoint: string
    readonly options: JsonRecord
}

interface DocCall {
    readonly docId: string
    readonly variables: JsonRecord
    readonly options: JsonRecord
}

const makeSession = (cookies: Record<string, string> = {}): SessionData =>
    ({
        version: 1,
        cookies,
        userId: '42',
        deviceSettings: IG_DEFAULT_DEVICE,
        uuids: {
            phoneId: 'phone-1',
            uuid: 'uuid-1',
            clientSessionId: 'session-1',
            advertisingId: 'adid-1',
            androidDeviceId: 'android-1',
            requestId: 'request-1',
            traySessionId: 'tray-1'
        }
    }) as SessionData

const notFound = (): Error & { status: number } =>
    Object.assign(new Error('not found'), { status: 404 })

const makeDiscovery = (
    handler: (endpoint: string, options: JsonRecord) => JsonRecord,
    options: {
        cookies?: Record<string, string>
        docHandler?: (docId: string, variables: JsonRecord) => JsonRecord
    } = {}
) => {
    const calls: Call[] = []
    const docCalls: DocCall[] = []
    const api = {
        headers: () => ({}),
        request: async (endpoint: string, requestOptions: JsonRecord = {}) => {
            calls.push({ endpoint, options: requestOptions })
            return handler(endpoint, requestOptions)
        }
    }
    const publicApi = {
        docIdGraphqlRequest: async (
            docId: string,
            variables: JsonRecord,
            docOptions: JsonRecord = {}
        ) => {
            docCalls.push({ docId, variables, options: docOptions })
            if (!options.docHandler) throw new Error(`unexpected doc_id ${docId}`)
            return options.docHandler(docId, variables)
        }
    }
    const coordinator = new DiscoveryCoordinator({
        api: api as never,
        session: makeSession(options.cookies ?? { sessionid: 'saved-1' }),
        publicApi: publicApi as never
    })
    return { coordinator, calls, docCalls }
}

const placeInfo = (overrides: JsonRecord = {}): JsonRecord => ({
    status: 'ok',
    location: { pk: 123, name: 'Cafe Central', lat: 10.0, lng: 20.0, ...overrides }
})

const webPlace = (overrides: JsonRecord = {}): JsonRecord => ({
    xdt_location_get_web_info: {
        native_location_data: {
            location_info: {
                location_id: '123',
                name: 'Cafe Central',
                lat: 10.0004,
                lng: 20.0004,
                ...overrides
            }
        }
    }
})

const editorSearch = (row: JsonRecord = {}): JsonRecord => ({
    ig_place_search: {
        meta_places: [
            {
                id: '123',
                name: 'cafe  central',
                latitude: 10.0008,
                longitude: 19.9996,
                ...row
            }
        ]
    }
})

describe('location identity recovery', () => {
    it('recovers meta_places identity after a legacy 404 with a saved session', async () => {
        const { coordinator, docCalls } = makeDiscovery(
            (endpoint) => {
                if (endpoint === 'locations/123/location_info/') return placeInfo()
                if (endpoint === 'fbsearch/places/') throw notFound()
                throw new Error(`unexpected ${endpoint}`)
            },
            {
                docHandler: (docId) => (docId === '28572807415659320' ? webPlace() : editorSearch())
            }
        )
        const resolved = await coordinator.locationSearchPk(123)
        assert.equal(resolved.external_id, 123)
        assert.equal(resolved.external_id_source, 'meta_places')
        assert.equal(resolved.lat, 10.0008)
        assert.deepEqual(
            docCalls.map((call) => call.docId),
            ['28572807415659320', '39936483222632937']
        )
        assert.deepEqual(docCalls[0]?.variables, { location_id_str: '123', show_nearby: false })
        assert.equal(docCalls[0]?.options.friendlyName, 'PolarisExploreLocationsContainerQuery')
        assert.equal(docCalls[0]?.options.includeLsd, true)
        assert.equal(docCalls[0]?.options.includeFbDtsg, true)
        assert.deepEqual(docCalls[1]?.variables, {
            request: { latitude: 10.0004, longitude: 20.0004, search_query: 'Cafe Central' }
        })
        assert.equal(docCalls[1]?.options.friendlyName, 'PolarisAPILocationSearchQuery')
    })

    it('uses best_page_fbid as facebook_places external id when present', async () => {
        const { coordinator } = makeDiscovery(
            (endpoint) => {
                if (endpoint === 'locations/123/location_info/') return placeInfo()
                throw notFound()
            },
            {
                docHandler: (docId) =>
                    docId === '28572807415659320'
                        ? webPlace()
                        : editorSearch({ best_page_fbid: '987654' })
            }
        )
        const resolved = await coordinator.locationSearchPk('123')
        assert.equal(resolved.external_id, 987654)
        assert.equal(resolved.external_id_source, 'facebook_places')
    })

    it('rejects candidates with divergent pk, name or coordinates', async () => {
        const cases: Array<{ page?: JsonRecord; row?: JsonRecord }> = [
            { page: { location_id: '999' } },
            { page: { name: 'Other Place' } },
            { row: { id: '999' } },
            { row: { name: 'Other Place' } },
            // Exactly at the 0.001 degree boundary: not strictly inside.
            { row: { latitude: 10.0014 } },
            { row: { longitude: 20.0014 } },
            { row: { best_page_fbid: 'not-a-number' } }
        ]
        for (const testCase of cases) {
            const { coordinator } = makeDiscovery(
                (endpoint) => {
                    if (endpoint === 'locations/123/location_info/') return placeInfo()
                    throw notFound()
                },
                {
                    docHandler: (docId) =>
                        docId === '28572807415659320'
                            ? webPlace(testCase.page)
                            : editorSearch(testCase.row)
                }
            )
            await assert.rejects(() => coordinator.locationSearchPk(123), /not found/)
        }
    })

    it('does not call the web routes without a saved session', async () => {
        const { coordinator, docCalls } = makeDiscovery(
            (endpoint) => {
                if (endpoint === 'locations/123/location_info/') return placeInfo()
                throw notFound()
            },
            { cookies: {} }
        )
        await assert.rejects(() => coordinator.locationSearchPk(123), /not found/)
        assert.equal(docCalls.length, 0)
    })

    it('returns proven identity without extra network calls', async () => {
        const { coordinator, calls, docCalls } = makeDiscovery((endpoint) => {
            assert.equal(endpoint, 'locations/123/location_info/')
            return placeInfo({ external_id: 555, external_id_source: 'meta_places' })
        })
        const resolved = await coordinator.locationSearchPk(123)
        assert.equal(resolved.external_id, 555)
        assert.equal(resolved.external_id_source, 'meta_places')
        assert.equal(calls.length, 1)
        assert.equal(docCalls.length, 0)
    })

    it('locationResolveIdentity returns the record without inventing an id', async () => {
        const { coordinator } = makeDiscovery(
            (endpoint) => {
                if (endpoint === 'locations/123/location_info/') return placeInfo()
                throw notFound()
            },
            {
                docHandler: (docId) =>
                    docId === '28572807415659320' ? webPlace({ name: 'Different' }) : editorSearch()
            }
        )
        const resolved = await coordinator.locationResolveIdentity({
            pk: 123,
            name: 'Cafe Central'
        })
        assert.equal(resolved.pk, 123)
        assert.equal(resolved.external_id, undefined)
        assert.equal(resolved.external_id_source, undefined)
    })

    it('locationComplete adopts pk only within name/coordinate tolerance', async () => {
        const { coordinator } = makeDiscovery((endpoint) => {
            assert.equal(endpoint, 'locations/777/location_info/')
            return {
                status: 'ok',
                location: { pk: 777, name: 'Cafe Central', lat: 10.0009, lng: 19.9991 }
            }
        })
        const byCoords = await coordinator.locationComplete({
            name: 'Unrelated',
            lat: 10.0,
            lng: 20.0,
            external_id: 777
        })
        assert.equal(byCoords.pk, 777)
        const byName = await coordinator.locationComplete({
            name: '  cafe   CENTRAL ',
            lat: 0,
            lng: 0,
            external_id: 777
        })
        assert.equal(byName.pk, 777)
        const rejected = await coordinator.locationComplete({
            name: 'Unrelated',
            lat: 11.0,
            lng: 20.0,
            external_id: 777
        })
        assert.equal(rejected.pk, undefined)
    })

    it('locationInfo infers facebook source only from explicit facebook id', async () => {
        const { coordinator } = makeDiscovery((endpoint) => {
            if (endpoint === 'locations/1/location_info/') {
                return { status: 'ok', pk: 1, name: 'A', facebook_places_id: '55' }
            }
            if (endpoint === 'locations/2/location_info/') {
                return {
                    status: 'ok',
                    pk: 2,
                    name: 'B',
                    external_id: 66,
                    external_id_source: 'meta_places',
                    facebook_places_id: 66
                }
            }
            return { status: 'ok', pk: 3, name: 'C', external_id: 77 }
        })
        const inferred = await coordinator.locationInfoV1(1)
        assert.equal(inferred.external_id, 55)
        assert.equal(inferred.external_id_source, 'facebook_places')
        const preserved = await coordinator.locationInfoV1(2)
        assert.equal(preserved.external_id_source, 'meta_places')
        const unproven = await coordinator.locationInfoV1(3)
        assert.equal(unproven.external_id, 77)
        assert.equal(unproven.external_id_source, undefined)
    })

    it('locationBuild preserves meta_places and accepts a record', async () => {
        const calls: Call[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string, options: JsonRecord = {}) => {
                calls.push({ endpoint, options })
                return {
                    status: 'ok',
                    name: 'Cafe',
                    address: 'Main',
                    lat: 1,
                    lng: 2,
                    external_id: 123,
                    external_id_source: 'meta_places'
                }
            }
        }
        const misc = new MiscExtrasCoordinator({
            api: api as never,
            session: makeSession()
        })
        assert.deepEqual(await misc.locationBuild(123), {
            name: 'Cafe',
            address: 'Main',
            lat: 1,
            lng: 2,
            external_source: 'meta_places',
            facebook_places_id: 123
        })
        const fromRecord = await misc.locationBuild({
            name: 'Cafe',
            lat: 1,
            lng: 2,
            external_id: 123,
            external_id_source: 'meta_places'
        })
        assert.equal(fromRecord.external_source, 'meta_places')
        assert.equal(calls.length, 1)
    })
})

describe('hashtag and location variants', () => {
    it('hashtagMediasV1Chunk exposes and consumes the sections cursor', async () => {
        const seen: JsonRecord[] = []
        const { coordinator } = makeDiscovery((endpoint, options) => {
            assert.equal(endpoint, 'tags/travel/sections/')
            seen.push(options.data as JsonRecord)
            if (seen.length === 1) {
                return {
                    sections: [{ layout_content: { medias: [{ media: { pk: 1 } }] } }],
                    more_available: true,
                    next_max_id: 'page-2',
                    next_media_ids: ['9']
                }
            }
            return {
                sections: [{ layout_content: { medias: [{ media: { pk: 2 } }] } }],
                more_available: false
            }
        })
        const first = await coordinator.hashtagMediasV1Chunk('#travel', 27, 'recent')
        assert.deepEqual(first.items, [{ pk: 1 }])
        assert.ok(first.nextMaxId)
        const second = await coordinator.hashtagMediasV1Chunk(
            'travel',
            27,
            'recent',
            first.nextMaxId
        )
        assert.deepEqual(second.items, [{ pk: 2 }])
        assert.equal(second.nextMaxId, undefined)
        assert.equal(seen[0]?.tab, 'recent')
        assert.equal(seen[0]?.media_recency_filter, 'top_recent_posts')
        assert.equal(seen[1]?.max_id, 'page-2')
        assert.equal(seen[1]?.next_media_ids, '["9"]')
        await assert.rejects(
            () => coordinator.hashtagMediasV1Chunk('travel', 27, 'top', 'bogus-cursor'),
            /Wrong cursor/
        )
    })

    it('hashtag GraphQL variants parse the media connection', async () => {
        const { coordinator, calls } = makeDiscovery((endpoint, options) => {
            assert.equal(endpoint, 'graphql/query')
            const params = options.params as JsonRecord
            assert.equal(params.query_hash, 'f92f56d47dc7a55b606908374b43a314')
            const variables = JSON.parse(String(params.variables)) as JsonRecord
            assert.equal(variables.tag_name, 'travel')
            return {
                status: 'ok',
                data: {
                    hashtag: {
                        id: 'h1',
                        name: 'travel',
                        edge_hashtag_to_media: {
                            edges: [{ node: { id: 'm1' } }],
                            page_info: { has_next_page: true, end_cursor: 'cursor-2' }
                        }
                    }
                }
            }
        })
        const info = await coordinator.hashtagInfoGql('#travel')
        assert.equal(info.id, 'h1')
        const page = await coordinator.hashtagMediasPaginatedGql('travel', 27)
        assert.deepEqual(page.items, [{ id: 'm1' }])
        assert.equal(page.nextMaxId, 'cursor-2')
        assert.equal(calls.length, 2)
    })

    it('locationMediasV1Chunk packs the sections cursor triple', async () => {
        const seen: JsonRecord[] = []
        const { coordinator } = makeDiscovery((endpoint, options) => {
            if (endpoint === 'guides/location/123/') return { guides: [{ id: 'g1' }] }
            assert.equal(endpoint, 'locations/123/sections/')
            seen.push(options.data as JsonRecord)
            if (!(options.data as JsonRecord).max_id) {
                return {
                    sections: [{ layout_content: { medias: [{ media: { pk: 1 } }] } }],
                    next_page: 2,
                    next_max_id: 'max-2',
                    next_media_ids: ['7']
                }
            }
            return { sections: [{ layout_content: { medias: [{ media: { pk: 2 } }] } }] }
        })
        const first = await coordinator.locationMediasV1Chunk(123, 63, 'ranked')
        assert.deepEqual(first.items, [{ pk: 1 }])
        const second = await coordinator.locationMediasV1Chunk(123, 63, 'ranked', first.nextMaxId)
        assert.deepEqual(second.items, [{ pk: 2 }])
        assert.equal(seen[1]?.max_id, 'max-2')
        assert.equal(seen[1]?.page, 2)
        assert.deepEqual(seen[1]?.next_media_ids, ['7'])
        assert.deepEqual(await coordinator.locationMediasTopV1(123, 1), [{ pk: 1 }])
        assert.deepEqual(await coordinator.locationGuidesV1(123), [{ id: 'g1' }])
    })

    it('searchUsersV1 uses the query parameter', async () => {
        const { coordinator, calls } = makeDiscovery(() => ({ users: [{ pk: 1 }] }))
        assert.deepEqual(await coordinator.searchUsersV1('ana', 5), [{ pk: 1 }])
        assert.equal(calls[0]?.endpoint, 'users/search/')
        assert.deepEqual(calls[0]?.options.params, { query: 'ana', count: 5 })
    })
})
