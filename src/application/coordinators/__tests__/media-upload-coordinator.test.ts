import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { createNoopLogger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { jpegBytes, mp4Bytes, pngBytes } from '../../../__tests__/factories.js'
import {
    MediaUploadCoordinator,
    type MediaUploadOptions
} from '@application/coordinators/media-upload-coordinator.js'

interface ApiCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

interface FetchCall {
    readonly url: string
    readonly init: RequestInit
}

const makeSession = (): SessionData =>
    ({
        version: 1,
        cookies: { sessionid: 'session-1' },
        userId: '42',
        deviceSettings: IG_DEFAULT_DEVICE,
        uuids: {
            phoneId: 'phone-1',
            uuid: 'uuid-1',
            clientSessionId: 'client-session-1',
            advertisingId: 'adid-1',
            androidDeviceId: 'android-1',
            requestId: 'request-1',
            traySessionId: 'tray-1'
        }
    }) as SessionData

const makeContext = (fetchImpl: typeof fetch): RequestContext =>
    ({
        domain: 'i.instagram.com',
        locale: 'en-US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: 3600,
        userAgent: 'test-agent',
        device: IG_DEFAULT_DEVICE,
        uuids: makeSession().uuids,
        cookies: { sessionid: 'session-1' },
        token: 'csrf',
        userId: '42',
        logger: createNoopLogger(),
        fetchImpl,
        requestTimeout: 0,
        retries: 0,
        lastJson: {}
    }) as RequestContext

const makeApi = (response: Record<string, unknown> = { status: 'ok', media: { pk: 1 } }) => {
    const calls: ApiCall[] = []
    const api = {
        headers: (url: string) => ({ Authorization: 'Bearer test', Host: new URL(url).host }),
        request: async (
            endpoint: string,
            optionsOrData: Record<string, unknown> = {},
            extra: Record<string, unknown> = {}
        ): Promise<Record<string, unknown>> => {
            const options =
                'data' in optionsOrData ? optionsOrData : { ...extra, data: optionsOrData }
            calls.push({ endpoint, options })
            return response
        }
    } as unknown as PrivateApiPort
    return { api, calls }
}

const makeFetch = (handler: (url: string, init: RequestInit) => Promise<Response>) => {
    const calls: FetchCall[] = []
    const fetchImpl = async (
        input: RequestInfo | URL,
        init: RequestInit = {}
    ): Promise<Response> => {
        const url = String(input)
        calls.push({ url, init })
        return handler(url, init)
    }
    return { fetchImpl: fetchImpl as typeof fetch, calls }
}

const jsonResponse = (value: unknown, status = 200): Response =>
    new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json' }
    })

const dataOf = (call: ApiCall): Record<string, unknown> =>
    call.options.data as Record<string, unknown>

const headersOf = (call: FetchCall): Record<string, string> =>
    call.init.headers as Record<string, string>

const makeCoordinator = (fetchImpl: typeof fetch, api: PrivateApiPort) =>
    new MediaUploadCoordinator({ api, context: makeContext(fetchImpl), session: makeSession() })

describe('MediaUploadCoordinator', () => {
    it('uploads a photo with rupload headers and configures the feed post', async () => {
        const bytes = jpegBytes(1080, 1350)
        const { fetchImpl, calls: http } = makeFetch(async (url, init) => {
            assert.match(url, /^https:\/\/i\.instagram\.com\/rupload_igphoto\//)
            assert.equal(init.method, 'POST')
            return jsonResponse({})
        })
        const { api, calls } = makeApi()
        const options: MediaUploadOptions = {
            uploadId: '111',
            caption: 'hello',
            hideFromFeed: true,
            usertags: [{ userId: 7, x: 0.1, y: 0.2 }],
            location: { name: 'Praça', lat: -23.55, lng: -46.63, external_id: '123' }
        }

        const result = await makeCoordinator(fetchImpl, api).photoUpload(bytes, options)

        assert.equal(result.status, 'ok')
        assert.equal(http.length, 1)
        assert.match(http[0]?.url ?? '', /\/rupload_igphoto\/111_0_/)
        const headers = headersOf(http[0]!)
        assert.equal(headers['X-Entity-Length'], String(bytes.length))
        assert.equal(headers['X-Entity-Name']?.startsWith('111_0_'), true)
        assert.equal(headers['Content-Type'], 'application/octet-stream')
        assert.equal(headers.Authorization, 'Bearer test')
        const params = JSON.parse(headers['X-Instagram-Rupload-Params'] ?? '{}') as Record<
            string,
            unknown
        >
        assert.equal(params.upload_id, '111')
        assert.equal(params.media_type, '1')

        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'media/configure/')
        const data = dataOf(calls[0]!)
        assert.equal(data.upload_id, '111')
        assert.equal(data.caption, 'hello')
        assert.equal(data.hide_from_feed, '1')
        assert.equal(data._uuid, 'uuid-1')
        assert.equal(data.device_id, 'android-1')
        assert.equal(data._uid, '42')
        assert.deepEqual(JSON.parse(String(data.usertags)), {
            in: [{ user_id: '7', position: [0.1, 0.2] }]
        })
        assert.deepEqual(JSON.parse(String(data.location)), {
            name: 'Praça',
            lat: -23.55,
            lng: -46.63,
            external_id: '123'
        })
        assert.deepEqual(data.extra, { source_width: 1080, source_height: 1350 })
        const device = data.device as Record<string, unknown>
        assert.equal(device.android_version, IG_DEFAULT_DEVICE.androidVersion)
        assert.equal(device.androidVersion, undefined)
    })

    it('probes and uploads a video from a URL, then configures with video fields', async () => {
        const sourceUrl = 'https://cdn.example.test/clip.mp4'
        const bytes = mp4Bytes({ width: 720, height: 1280, durationMs: 12_500 })
        const { fetchImpl, calls: http } = makeFetch(async (url, init) => {
            if (url === sourceUrl) {
                return new Response(bytes as unknown as BodyInit, {
                    headers: { 'content-type': 'video/mp4' }
                })
            }
            assert.match(url, /^https:\/\/i\.instagram\.com\/rupload_ig(video|photo)\//)
            if (init.method === 'GET') return jsonResponse({ offset: 0 })
            return jsonResponse({})
        })
        const { api, calls } = makeApi()

        await makeCoordinator(fetchImpl, api).videoUpload(sourceUrl, {
            uploadId: '222',
            hideFromFeed: true
        })

        assert.deepEqual(
            http.map((call) => call.init.method),
            [undefined, 'GET', 'POST', 'POST']
        )
        assert.match(http[1]?.url ?? '', /\/rupload_igvideo\/222_0_/)
        const params = JSON.parse(
            headersOf(http[1]!)['X-Instagram-Rupload-Params'] ?? '{}'
        ) as Record<string, unknown>
        assert.equal(params.media_type, '2')
        assert.equal(params.upload_media_duration_ms, '12500')
        assert.equal(headersOf(http[2]!)['X-Entity-Type'], 'video/mp4')

        assert.equal(calls[0]?.endpoint, 'media/configure/?video=1')
        const data = dataOf(calls[0]!)
        assert.equal(data.upload_id, '222')
        assert.deepEqual(data.clips, [{ length: 12.5, source_type: '4' }])
        assert.equal(data.length, 12.5)
        assert.match(http[3]?.url ?? '', /\/rupload_igphoto\/222_0_/)
        const coverParams = JSON.parse(
            headersOf(http[3]!)['X-Instagram-Rupload-Params'] ?? '{}'
        ) as Record<string, unknown>
        assert.equal(coverParams.upload_id, '222')
        assert.equal(data.hide_from_feed, '1')
    })

    it('uploads each album source and configures the sidecar', async () => {
        const { fetchImpl, calls: http } = makeFetch(async (url, init) => {
            assert.match(url, /^https:\/\/i\.instagram\.com\/rupload_igphoto\//)
            assert.equal(init.method, 'POST')
            return jsonResponse({})
        })
        const { api, calls } = makeApi()

        await makeCoordinator(fetchImpl, api).albumUpload(
            [jpegBytes(1080, 1080), pngBytes(720, 900)],
            { caption: 'album' }
        )

        assert.equal(http.length, 2)
        assert.equal(calls[0]?.endpoint, 'media/configure_sidecar/')
        const data = dataOf(calls[0]!)
        assert.equal(data.caption, 'album')
        const children = data.children_metadata as Array<Record<string, unknown>>
        assert.equal(children.length, 2)
        const uploadIds = http.map(
            (call) => new URL(call.url).pathname.split('/').pop()?.split('_')[0]
        )
        assert.deepEqual(
            children.map((child) => child.upload_id),
            uploadIds
        )
        assert.equal(data._uuid, 'uuid-1')
        assert.deepEqual(
            children.map((child) => JSON.parse(String(child.extra))),
            [
                { source_width: 1080, source_height: 1080 },
                { source_width: 720, source_height: 900 }
            ]
        )
    })

    it('hits the configure endpoints for photo, video, album, story, igtv, and clip', async () => {
        const { fetchImpl } = makeFetch(async () => jsonResponse({}))
        const { api, calls } = makeApi()
        const coordinator = makeCoordinator(fetchImpl, api)

        const size = { width: 1080, height: 1920 }
        await coordinator.photoConfigure('p1', { caption: 'one', ...size })
        await coordinator.videoConfigure('v1', { duration: 12.5, ...size })
        await coordinator.albumConfigure(['a1', 'a2'], { ...size })
        await coordinator.storyConfigure('s1', { ...size })
        await coordinator.igtvConfigure('i1', { title: 'Title', duration: 30, ...size })
        await coordinator.clipConfigure('c1', { hideFromFeed: true, duration: 9.5, ...size })

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'media/configure/',
                'media/configure/?video=1',
                'media/configure_sidecar/',
                'media/configure_to_story/',
                'media/configure_to_igtv/?video=1',
                'media/configure_to_clips/?video=1'
            ]
        )
        assert.equal(dataOf(calls[1]!).length, 12.5)
        assert.equal(
            (dataOf(calls[2]!).children_metadata as Array<Record<string, unknown>>).length,
            2
        )
        assert.equal(dataOf(calls[3]!).configure_mode, '1')
        assert.equal(dataOf(calls[4]!).title, 'Title')
        assert.equal(dataOf(calls[5]!).clips_share_preview_to_feed, '0')
        for (const call of calls) {
            assert.equal(dataOf(call)._uuid, 'uuid-1')
            assert.equal(dataOf(call).device_id, 'android-1')
        }
    })

    it('routes story upload and configure aliases to the story endpoints', async () => {
        const { fetchImpl, calls: http } = makeFetch(async (url, init) => {
            assert.match(url, /\/rupload_ig(photo|video)\//)
            if (url.includes('igvideo') && init.method === 'GET') return jsonResponse({ offset: 0 })
            return jsonResponse({})
        })
        const { api, calls } = makeApi()
        const coordinator = makeCoordinator(fetchImpl, api)

        await coordinator.photoUploadToStory(jpegBytes(1080, 1920), { uploadId: 'sp' })
        await coordinator.videoUploadToStory(mp4Bytes(), { uploadId: 'sv' })
        await coordinator.photoConfigureToStory('s2', { width: 1080, height: 1920 })

        assert.equal(http.length, 4)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'media/configure_to_story/',
                'media/configure_to_story/?video=1',
                'media/configure_to_story/'
            ]
        )
        assert.equal(dataOf(calls[1]!).original_media_type, 'video')
        assert.equal(dataOf(calls[2]!).upload_id, 's2')
    })

    it('downloads media through the injected fetch implementation', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-media-'))
        try {
            const { fetchImpl, calls: http } = makeFetch(
                async () =>
                    new Response(Buffer.from('picture') as unknown as BodyInit, {
                        headers: { 'content-type': 'image/jpeg' }
                    })
            )
            const { api } = makeApi()

            const path = await makeCoordinator(fetchImpl, api).download(
                'https://cdn.example.test/pic.jpg',
                folder
            )

            assert.equal(path, join(folder, 'pic.jpg'))
            assert.equal((await readFile(path)).toString(), 'picture')
            assert.equal(http[0]?.url, 'https://cdn.example.test/pic.jpg')
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })
})
