import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { InstantHistory } from '@domain/types/instants.js'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { pngBytes } from '../../../__tests__/factories.js'
import {
    InstantsCoordinator,
    instantMediaId
} from '@application/coordinators/instants-coordinator.js'

interface ApiCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

type ApiHandler = (endpoint: string, options: Record<string, unknown>) => Record<string, unknown>

const PNG_BYTES = pngBytes(720, 1280)

const makeHarness = (
    handler: ApiHandler = () => ({ status: 'ok' }),
    fetchImpl: typeof fetch = async () => new Response('{}', { status: 200 })
) => {
    const calls: ApiCall[] = []
    const uploads: Array<{ url: string; init: RequestInit }> = []
    const api = {
        headers: () => ({ 'X-IG-App-ID': '567067343352427' }),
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

    const context: RequestContext = {
        domain: 'i.instagram.com',
        locale: 'en_US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: 19800,
        userAgent: 'Instagram test',
        device: IG_DEFAULT_DEVICE,
        uuids: session.uuids,
        cookies: session.cookies,
        token: 'csrf-1',
        userId: '42',
        logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
        fetchImpl: (async (url, init) => {
            uploads.push({ url: String(url), init: init ?? {} })
            return fetchImpl(url, init)
        }) as typeof fetch,
        requestTimeout: 0,
        retries: 0,
        lastJson: {}
    }

    return {
        coordinator: new InstantsCoordinator({ api, session, context }),
        calls,
        uploads,
        dataOf: (call: ApiCall): Record<string, unknown> =>
            (call.options.data ?? {}) as Record<string, unknown>,
        headersOf: (call: ApiCall): Record<string, string> =>
            (call.options.headers ?? {}) as Record<string, string>
    }
}

describe('InstantsCoordinator history', () => {
    it('uses the private www GraphQL endpoint and extracts the history record', async () => {
        const history: InstantHistory = {
            edges: [{ node: { id: 'media-1' } }],
            page_info: { has_next_page: false }
        }
        const { coordinator, calls, dataOf, headersOf } = makeHarness(() => ({
            data: {
                viewer: {
                    '1$quick_snap_paginated_history(after:$after,first:$first)': history
                }
            }
        }))

        assert.deepEqual(await coordinator.history(5, 'cursor-1'), history)
        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'graphql/query')
        assert.equal(calls[0]?.options.url, 'https://b.i.instagram.com/graphql_www')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(
            dataOf(calls[0]!).fb_api_req_friendly_name,
            'IGQuickSnapGetHistoryPaginatedQuery'
        )
        assert.equal(dataOf(calls[0]!).client_doc_id, '202528380816979569862257718136')
        assert.equal(dataOf(calls[0]!).purpose, 'fetch')
        assert.deepEqual(JSON.parse(String(dataOf(calls[0]!).variables)), {
            first: 5,
            after: 'cursor-1'
        })
        assert.equal(headersOf(calls[0]!).Host, 'b.i.instagram.com')
    })

    it('fails clearly when the response has no QuickSnap history key', async () => {
        const { coordinator } = makeHarness(() => ({ data: { viewer: { id: '42' } } }))
        await assert.rejects(() => coordinator.history(), /Instants\/QuickSnap history/)
    })
})

describe('InstantsCoordinator feed', () => {
    it('fetches the active friends feed under the Moonshot app id', async () => {
        const feed = {
            items_ordered_by_time: [{ id: 'media-1', media_type: 1 }],
            sample_items: []
        }
        const { coordinator, calls, dataOf, headersOf } = makeHarness(() => ({
            data: { '1$xdt_get_quick_snaps(request:$request)': feed }
        }))

        assert.deepEqual(await coordinator.feed(), feed)
        assert.equal(calls.length, 1)
        assert.equal(dataOf(calls[0]!).fb_api_req_friendly_name, 'IGQuickSnapGetQuickSnapsQuery')
        assert.deepEqual(JSON.parse(String(dataOf(calls[0]!).variables)), {
            request: {}
        })
        assert.equal(headersOf(calls[0]!)['X-IG-App-ID'], '124024574287414')
    })

    it('tries the next persisted doc id when the feed root is missing', async () => {
        let attempt = 0
        const feed = { items_ordered_by_time: [] }
        const { coordinator, calls, dataOf } = makeHarness(() => {
            attempt += 1
            return attempt === 1 ? { data: {} } : { data: { xdt_get_quick_snaps: feed } }
        })

        assert.deepEqual(await coordinator.feed(), feed)
        assert.equal(calls.length, 2)
        assert.notEqual(dataOf(calls[0]!).client_doc_id, dataOf(calls[1]!).client_doc_id)
    })
})

describe('InstantsCoordinator publish and delete', () => {
    it('uploads a photo, configures the Instant and extracts its id', async () => {
        const configure = {
            status: 'ok',
            posts: [{ media_ids: ['media-1'] }],
            medias: [{ media_dict: { product_type: 'quick_snap' } }]
        }
        const { coordinator, calls, uploads, dataOf, headersOf } = makeHarness((endpoint) =>
            endpoint === 'media/configure_to_quick_snap/' ? configure : { status: 'ok' }
        )

        const result = await coordinator.send(
            { data: PNG_BYTES, mimeType: 'image/png', filename: 'snap.png' },
            { uploadId: 'upload-1', audience: 'all' }
        )

        assert.deepEqual(result, configure)
        assert.equal(instantMediaId(result), 'media-1')
        assert.equal(uploads.length, 1)
        assert.match(uploads[0]?.url ?? '', /^https:\/\/i\.instagram\.com\/rupload_igphoto\//)
        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'media/configure_to_quick_snap/')
        assert.equal(dataOf(calls[0]!).upload_id, 'upload-1')
        assert.equal(dataOf(calls[0]!).audience, 'all')
        assert.equal(dataOf(calls[0]!).source_type, '3')
        assert.equal(dataOf(calls[0]!).product_type, 'quick_snap')
        assert.equal(dataOf(calls[0]!)._uid, '42')
        assert.equal(dataOf(calls[0]!).original_width, '720')
        assert.equal(dataOf(calls[0]!).original_height, '1280')
        assert.notEqual(calls[0]?.options.signed, false)
        assert.match(String(dataOf(calls[0]!).nav_chain), /QuickSnapUnifiedFragment/)
        assert.match(
            String(dataOf(calls[0]!).nav_chain),
            /InsightsHostImpl:quick_snap_audience_picker/
        )
        assert.equal(
            headersOf(calls[0]!)['X-IG-Client-Endpoint'],
            'InsightsHostImpl:quick_snap_audience_picker'
        )
    })

    it('rejects non-image sources before uploading', async () => {
        const { coordinator, uploads } = makeHarness()
        await assert.rejects(
            () =>
                coordinator.send({
                    data: Buffer.from('ftyp'),
                    mimeType: 'video/mp4',
                    filename: 'clip.mp4'
                }),
            /image sources only/
        )
        assert.equal(uploads.length, 0)
    })

    it('soft-deletes an Instant and reports the confirmation', async () => {
        const { coordinator, calls, dataOf } = makeHarness(() => ({ did_delete: true }))
        assert.equal(await coordinator.delete('media-1_42'), true)
        assert.equal(calls[0]?.endpoint, 'media/media-1_42/soft_delete/')
        assert.equal(dataOf(calls[0]!).media_id, 'media-1_42')
        assert.notEqual(calls[0]?.options.signed, false)
    })
})
