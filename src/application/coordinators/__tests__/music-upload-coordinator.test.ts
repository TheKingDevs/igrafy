import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'
import { createNoopLogger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { jpegBytes, mp4Bytes, pngBytes } from '../../../__tests__/factories.js'
import {
    MusicUploadCoordinator,
    type MusicTrack,
    type MusicUploadTimingOptions
} from '@application/coordinators/music-upload-coordinator.js'

interface ApiCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

interface FetchCall {
    readonly url: string
    readonly init: RequestInit
}

const session = (): SessionData =>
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

const context = (fetchImpl: typeof fetch): RequestContext =>
    ({
        domain: 'i.instagram.com',
        locale: 'en-US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: 3600,
        userAgent: 'test-agent',
        device: IG_DEFAULT_DEVICE,
        uuids: session().uuids,
        cookies: { sessionid: 'session-1' },
        token: 'csrf',
        userId: '42',
        logger: createNoopLogger(),
        fetchImpl,
        requestTimeout: 0,
        retries: 0,
        lastJson: {}
    }) as RequestContext

const makeApi = (
    handler: (
        endpoint: string,
        options: Record<string, unknown>
    ) => Record<string, unknown> = () => ({
        status: 'ok',
        media: { pk: 1 }
    })
) => {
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
            return handler(endpoint, options)
        }
    } as unknown as PrivateApiPort
    return { api, calls }
}

const makeFetch = (
    handler: (url: string, init: RequestInit) => Promise<Response> = async () => jsonResponse({})
) => {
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

const ruploadParams = (call: FetchCall): Record<string, unknown> =>
    JSON.parse(headersOf(call)['X-Instagram-Rupload-Params'] ?? '{}') as Record<string, unknown>

const recordOf = (value: unknown): Record<string, unknown> => value as Record<string, unknown>

const makeCoordinator = (
    fetchImpl: typeof fetch,
    api: PrivateApiPort,
    timings?: MusicUploadTimingOptions
): MusicUploadCoordinator =>
    new MusicUploadCoordinator({ api, context: context(fetchImpl), session: session() }, timings)

const photoBytes = (): Uint8Array => jpegBytes(1080, 1080)

const videoBytes = (): Uint8Array => mp4Bytes({ width: 1080, height: 1920, durationMs: 12_000 })

const track: MusicTrack = {
    id: 'track-1',
    audio_asset_id: 'asset-1',
    audio_cluster_id: 'cluster-1',
    music_canonical_id: 'canonical-1',
    title: 'Song',
    display_artist: 'Artist',
    alacorn_session_id: 'alacorn-1',
    highlight_start_times_in_ms: [1200]
}

const trackFile = (withSession: boolean): Uint8Array => {
    const value: Record<string, unknown> = { ...track }
    if (!withSession) delete value.alacorn_session_id
    return Buffer.from(
        JSON.stringify({ metadata: { music_info: { music_asset_info: value } } }),
        'utf8'
    )
}

describe('MusicUploadCoordinator', () => {
    it('uploads a feed photo and configures the post with feed music params', async () => {
        const { fetchImpl, calls: http } = makeFetch()
        const { api, calls } = makeApi()
        const result = await makeCoordinator(fetchImpl, api).photoUploadWithMusic(
            photoBytes(),
            track,
            {
                uploadId: '111',
                caption: 'music',
                hideFromFeed: true,
                usertags: [{ userId: 7, x: 0.1, y: 0.2 }]
            }
        )

        assert.equal(result.status, 'ok')
        assert.equal(http.length, 1)
        assert.match(http[0]?.url ?? '', /^https:\/\/i\.instagram\.com\/rupload_igphoto\/111_0_/)
        assert.equal(http[0]?.init.method, 'POST')
        assert.equal(ruploadParams(http[0]!).media_type, '1')
        assert.equal(headersOf(http[0]!)['X-Entity-Type'], 'image/jpeg')

        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'media/configure/')
        const data = dataOf(calls[0]!)
        assert.equal(data.upload_id, '111')
        assert.equal(data.caption, 'music')
        assert.equal(data.hide_from_feed, '1')
        assert.equal(data._uuid, 'uuid-1')
        assert.equal(data.device_id, 'android-1')
        assert.equal(data._uid, '42')
        assert.deepEqual(JSON.parse(String(data.usertags)), {
            in: [{ user_id: '7', position: [0.1, 0.2] }]
        })
        assert.deepEqual(data.music_params, {
            audio_asset_id: 'asset-1',
            audio_cluster_id: 'cluster-1',
            audio_asset_start_time_in_ms: 1200,
            derived_content_start_time_in_ms: 0,
            overlap_duration_in_ms: 30_000,
            browse_session_id: null,
            product: 'music_in_feed',
            song_name: 'Song',
            artist_name: 'Artist',
            alacorn_session_id: 'alacorn-1',
            audio_apply_source: 0,
            music_canonical_id: 'canonical-1'
        })
    })

    it('reads a serialized track, bootstraps a browser session and configures an album', async () => {
        const { fetchImpl, calls: http } = makeFetch()
        const { api, calls } = makeApi((endpoint) =>
            endpoint === 'music/music_in_feed_audio_browser/'
                ? { alacorn_session_id: 'browser-1' }
                : { status: 'ok' }
        )

        await makeCoordinator(fetchImpl, api).albumUploadWithMusic(
            [
                photoBytes(),
                { data: pngBytes(720, 900), mimeType: 'image/png', filename: 'second.png' }
            ],
            trackFile(false),
            { uploadId: 'sidecar-1', browseSessionId: 'browse-1' }
        )

        assert.equal(calls[0]?.endpoint, 'music/music_in_feed_audio_browser/')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(dataOf(calls[0]!).product, 'music_in_feed')
        assert.equal(dataOf(calls[0]!).browse_session_id, 'browse-1')

        assert.equal(http.length, 2)
        assert.equal(calls[1]?.endpoint, 'media/configure_sidecar/')
        const data = dataOf(calls[1]!)
        assert.equal(data.upload_id, 'sidecar-1')
        assert.equal(data.client_sidecar_id, 'sidecar-1')
        const children = data.children_metadata as Record<string, unknown>[]
        assert.equal(children.length, 2)
        assert.equal(children[0]?.upload_id !== children[1]?.upload_id, true)
        assert.equal(recordOf(data.music_params).alacorn_session_id, 'browser-1')
    })

    it('configures a story with music overlay and burn-in metadata', async () => {
        const { fetchImpl } = makeFetch()
        const { api, calls } = makeApi()

        await makeCoordinator(fetchImpl, api).photoUploadToStoryWithMusic(photoBytes(), track, {
            musicVolume: 0.5,
            overlapDurationMs: 15_000
        })

        assert.equal(calls[0]?.endpoint, 'media/configure_to_story/')
        const data = dataOf(calls[0]!)
        assert.equal(data.configure_mode, '1')
        assert.equal(data.original_media_type, 'photo')
        assert.equal(data.audio_muted, false)
        assert.equal(data.has_original_sound, '0')
        assert.deepEqual(JSON.parse(String(data.music_burnin_params)), {
            asset_fbid: 'asset-1',
            offset_ms: 1200
        })
        const params = recordOf(data.music_params)
        assert.equal(params.product, 'story_camera_music_overlay_post_capture')
        assert.equal(params.overlap_duration_in_ms, 15_000)

        const edits = recordOf(data.edits)
        assert.deepEqual(edits.crop_original_size, [1080, 1080])
        assert.equal(recordOf(edits.audio_state_edits).has_music_sticker, true)
        const info = recordOf(edits.media_audio_overlay_info)
        assert.equal(info.audio_mix_burned_in, true)
        const overlays = info.media_audio_overlays as Record<string, unknown>[]
        assert.equal(overlays[0]?.audio_volume, 0.5)
        assert.equal(overlays[0]?.audio_duration_ms, 15_000)
    })

    it('probes and uploads a video before configuring a music Reel', async () => {
        const { fetchImpl, calls: http } = makeFetch(async (url, init) => {
            assert.match(url, /^https:\/\/i\.instagram\.com\/rupload_ig(video|photo)\//)
            if (init.method === 'GET') return jsonResponse({ offset: 0 })
            return jsonResponse({})
        })
        const { api, calls } = makeApi()

        await makeCoordinator(fetchImpl, api).clipUploadWithMusic(videoBytes(), track, {
            uploadId: 'clip-1',
            hideFromFeed: true
        })

        assert.deepEqual(
            http.map((call) => call.init.method),
            ['GET', 'POST', 'POST']
        )
        assert.match(http[2]?.url ?? '', /\/rupload_igphoto\/clip-1_0_/)
        assert.match(http[0]?.url ?? '', /\/rupload_igvideo\/clip-1_0_/)
        assert.equal(ruploadParams(http[0]!).media_type, '2')
        assert.equal(ruploadParams(http[0]!).upload_media_duration_ms, '12000')

        assert.equal(calls[0]?.endpoint, 'media/configure_to_clips/?video=1')
        const data = dataOf(calls[0]!)
        assert.equal(data.upload_id, 'clip-1')
        assert.equal(data.length, 12)
        assert.equal(data.clips_share_preview_to_feed, '0')
        assert.equal(recordOf(data.music_params).product, 'story_camera_clips_v2')
        const audio = recordOf(data.clips_audio_metadata)
        const song = recordOf(audio.song)
        assert.equal(song.audio_asset_id, 'asset-1')
        assert.equal(song.track_name, 'Song')
        assert.equal(song.music_canonical_id, 'canonical-1')
        assert.equal(recordOf(audio.original).volume_level, 1)
    })

    it('mutes the original audio for the Reel variant and honors overrides', async () => {
        const { fetchImpl } = makeFetch()
        const { api, calls } = makeApi()

        await makeCoordinator(fetchImpl, api).clipUploadAsReelWithMusic(videoBytes(), track)

        const data = dataOf(calls[0]!)
        const audio = recordOf(data.clips_audio_metadata)
        assert.equal(recordOf(audio.original).volume_level, 0)
        assert.equal(recordOf(data.music_params).alacorn_session_id, 'alacorn-1')

        const override = makeApi()
        await makeCoordinator(fetchImpl, override.api).clipUploadAsReelWithMusic(
            videoBytes(),
            track,
            { originalVolume: 0.4 }
        )
        assert.equal(
            recordOf(recordOf(dataOf(override.calls[0]!).clips_audio_metadata).original)
                .volume_level,
            0.4
        )
    })

    it('uploads a video as a cutout sticker with a manual box or AI detection', async () => {
        const { fetchImpl, calls: http } = makeFetch(async (url, init) => {
            assert.match(url, /\/rupload_igvideo\//)
            if (init.method === 'GET') return jsonResponse({ offset: 0 })
            return jsonResponse({})
        })
        const { api, calls } = makeApi()
        const coordinator = makeCoordinator(fetchImpl, api)

        await coordinator.videoUploadToCutoutSticker(videoBytes(), { uploadId: 'sticker-1' })

        assert.equal(http.length, 2)
        assert.equal(calls[0]?.endpoint, 'media/configure_to_cutout_sticker/')
        const data = dataOf(calls[0]!)
        assert.equal(data.upload_id, 'sticker-1')
        assert.equal(data.source_type, 'library')
        assert.equal(data.sticker_type, 'cutout_sticker')
        assert.deepEqual(JSON.parse(String(data.cutout_sticker_data)), {
            manual_mask: { box: [0, 0, 1, 1] }
        })
        assert.equal(data.detect_subject, undefined)

        const ai = makeApi()
        await makeCoordinator(fetchImpl, ai.api).videoUploadToCutoutSticker(videoBytes(), {
            useAiDetection: true
        })
        const aiData = dataOf(ai.calls[0]!)
        assert.equal(aiData.detect_subject, 'true')
        assert.equal(aiData.cutout_sticker_data, undefined)
    })

    it('uses the injected delay function without network calls or timers', async () => {
        const delays: number[] = []
        const { fetchImpl } = makeFetch()
        const { api } = makeApi()
        const coordinator = makeCoordinator(fetchImpl, api, {
            delay: async (milliseconds) => {
                delays.push(milliseconds)
            },
            smallDelayRange: [10, 20],
            verySmallDelayRange: [1, 5]
        })

        await coordinator.smallDelay()
        await coordinator.verySmallDelay()

        assert.equal(delays.length, 2)
        assert.ok((delays[0] ?? 0) >= 10 && (delays[0] ?? 0) <= 20)
        assert.ok((delays[1] ?? 0) >= 1 && (delays[1] ?? 0) <= 5)

        const defaults = makeCoordinator(fetchImpl, api)
        await defaults.smallDelay()
        await defaults.verySmallDelay()
        assert.equal(delays.length, 2)
    })

    it('rejects incomplete tracks and failed rupload responses', async () => {
        const { fetchImpl: okFetch } = makeFetch()
        const { api } = makeApi()
        const coordinator = makeCoordinator(okFetch, api)

        await assert.rejects(
            () => coordinator.photoUploadWithMusic(photoBytes(), { title: 'Song' }),
            /audio_asset_id/
        )

        const { fetchImpl: failingFetch } = makeFetch(async () =>
            jsonResponse({ error: 'no' }, 400)
        )
        await assert.rejects(
            () => makeCoordinator(failingFetch, api).photoUploadWithMusic(photoBytes(), track),
            /rupload photo failed/
        )
    })
})
