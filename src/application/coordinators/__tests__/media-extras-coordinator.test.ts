import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { RequestContext } from '@infra/http/private-api.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { MediaExtrasCoordinator } from '@application/coordinators/media-extras-coordinator.js'

interface ApiCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

type ApiHandler = (endpoint: string, options: Record<string, unknown>) => Record<string, unknown>

const makeHarness = (
    handler: ApiHandler = () => ({ status: 'ok' }),
    fetchImpl: typeof fetch = async () => {
        throw new Error('Unexpected network request')
    }
) => {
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
    const context = {
        domain: 'i.instagram.com',
        locale: 'en_US',
        country: 'US',
        countryCode: 1,
        timezoneOffset: -14400,
        userAgent: 'test-agent',
        device: IG_DEFAULT_DEVICE,
        uuids: session.uuids,
        cookies: { csrftoken: 'csrf-1' },
        token: 'csrf-1',
        userId: '42',
        logger: {
            debug: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined
        },
        fetchImpl,
        requestTimeout: 0,
        retries: 0,
        lastJson: {}
    } as unknown as RequestContext

    return {
        coordinator: new MediaExtrasCoordinator({ api, context, session }),
        calls,
        context,
        session
    }
}

const dataOf = (call: ApiCall): Record<string, unknown> =>
    (call.options.data ?? {}) as Record<string, unknown>

const paramsOf = (call: ApiCall): Record<string, unknown> =>
    (call.options.params ?? {}) as Record<string, unknown>

const headersOf = (call: ApiCall): Record<string, string> =>
    (call.options.headers ?? {}) as Record<string, string>

const bytesResponse = (bytes: Buffer, contentType: string): Response =>
    new Response(new Uint8Array(bytes), {
        status: 200,
        headers: { 'content-type': contentType }
    })

describe('MediaExtrasCoordinator live helpers', () => {
    it('creates, starts and ends a livestream with signed session data', async () => {
        const { coordinator, calls } = makeHarness((endpoint) =>
            endpoint === 'live/create/'
                ? {
                      status: 'ok',
                      broadcast_id: '77',
                      upload_url: 'rtmp://ingest.example/77/stream-key'
                  }
                : { status: 'ok' }
        )

        const created = await coordinator.createLivestream('Hello Live')
        assert.equal(created.broadcast_id, '77')
        assert.equal(created.stream_server, 'rtmp://ingest.example/')
        assert.equal(created.stream_key, '77/stream-key')
        assert.equal(await coordinator.startLivestream(77), true)
        assert.equal(await coordinator.endLivestream('77'), true)

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['live/create/', 'live/77/start/', 'live/77/end_broadcast/']
        )
        assert.equal(calls[0]?.options.method, 'POST')
        const createData = dataOf(calls[0]!)
        assert.equal(createData.broadcast_message, 'Hello Live')
        assert.equal(createData.broadcast_type, 'RTMP')
        assert.equal(createData._uuid, 'uuid-1')
        assert.equal(createData.device_id, 'android-1')
        assert.equal(createData._uid, '42')
        assert.equal(createData._csrftoken, 'csrf-1')
        assert.equal(dataOf(calls[1]!).should_send_notifications, 1)
    })

    it('reads raw livestream info, comments and viewers', async () => {
        const comments = [{ user: { username: 'viewer' }, text: 'hi' }]
        const viewers = [{ pk: 1, username: 'viewer' }]
        const { coordinator, calls } = makeHarness(() => ({
            status: 'ok',
            comments,
            users: viewers
        }))

        assert.deepEqual(await coordinator.livestreamInfo('77'), {
            status: 'ok',
            comments,
            users: viewers
        })
        assert.deepEqual(await coordinator.livestreamComments('77', 1), comments.slice(0, 1))
        assert.deepEqual(await coordinator.livestreamViewers(77), viewers)
        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['live/77/info/', 'live/77/get_comment/', 'live/77/get_viewer_list/']
        )
        assert.equal(calls[1]?.options.method, 'GET')
    })
})

describe('MediaExtrasCoordinator cross-posting', () => {
    it('queries the unified config and resolves Facebook destinations', async () => {
        const config = {
            data: {
                xcx_unified_crossposting_configs_root: {
                    services: [
                        {
                            identity_mapping: [
                                {
                                    destination_identities: [
                                        { destination_id: 'fb-1', destination_type: 'USER' }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            }
        }
        const { coordinator, calls } = makeHarness(() => ({ status: 'ok', ...config }))

        const result = await coordinator.shareToFbUnifiedConfig()
        assert.equal(result.status, 'ok')
        assert.equal(calls[0]?.endpoint, '/graphql')
        assert.equal(calls[0]?.options.method, 'POST')
        assert.equal(calls[0]?.options.signed, false)
        assert.match(String(calls[0]?.options.url), /^https:\/\/i\.instagram\.com\/graphql_www$/)
        assert.equal(
            headersOf(calls[0]!)['X-Root-Field-Name'],
            'xcxp_unified_crossposting_configs_root'
        )
        const variables = JSON.parse(String(dataOf(calls[0]!).variables)) as Record<string, unknown>
        const request = (variables.configs_request ?? {}) as Record<string, unknown>
        assert.equal(request.source_app, 'IG')
        assert.equal((request.crosspost_app_surface_list as unknown[]).length, 3)

        assert.deepEqual(await coordinator.shareToFbDestinations(), [
            { destination_id: 'fb-1', destination_type: 'USER' }
        ])
        const extra = await coordinator.shareToFbExtraData('media-9', { attemptId: 'attempt-1' })
        assert.equal(extra.share_to_facebook, '1')
        assert.equal(extra.share_to_fb_destination_id, 'fb-1')
        assert.equal(extra.share_to_fb_destination_type, 'USER')
        assert.equal(extra.attempt_id, 'attempt-1')
    })

    it('resolves the linked Threads profile and builds Threads configure fields', async () => {
        const { coordinator, calls } = makeHarness(() => ({
            status: 'ok',
            data: {
                xcx_fetch_linked_threads_profile: {
                    id: 'thread-1',
                    username: 'ig_user'
                }
            }
        }))

        assert.deepEqual(await coordinator.shareToThreadsDestinations(), [
            { destination_id: 'thread-1', username: 'ig_user' }
        ])
        const extra = await coordinator.shareToThreadsExtraData('media-2', {
            attemptId: 'attempt-2'
        })
        assert.equal(extra.share_to_threads, '1')
        assert.equal(extra.share_to_threads_destination_id, 'thread-1')
        assert.equal(calls[0]?.endpoint, '/graphql')
        assert.equal(headersOf(calls[0]!)['X-FB-Friendly-Name'], 'LinkedBarcelonaProfileQuery')
    })
})

describe('MediaExtrasCoordinator clip helpers', () => {
    it('reads mashup info, creation preflight, topics and Facebook destination', async () => {
        const { coordinator, calls } = makeHarness((endpoint) => {
            if (endpoint === 'clips/get_mashup_info_for_media/') {
                return { status: 'ok', can_remix: true }
            }
            if (endpoint === 'clips/clips_info_for_creation/') {
                return { status: 'ok', trial_config: { is_enabled: true } }
            }
            if (endpoint === 'interest_nux/list_all/') {
                return { status: 'ok', sub_interests: [{ name: 'Music', fit_id: '11' }] }
            }
            if (endpoint === 'clips/user/share_to_fb_config/') {
                return {
                    status: 'ok',
                    share_to_fb_destination_id: 'fb-2',
                    share_to_fb_destination_type: 'page'
                }
            }
            return { status: 'ok' }
        })

        assert.deepEqual(await coordinator.clipMashupInfo('123_4'), {
            status: 'ok',
            can_remix: true
        })
        assert.equal(dataOf(calls[0]!).media_id, '123')
        assert.equal(dataOf(calls[0]!)._uuid, 'uuid-1')
        assert.equal(
            await coordinator.clipSeen(['123_4'], [], {
                progress: [{ mediaId: '123_4', positionMs: 1500 }]
            }),
            true
        )
        const seenCall = calls.find((c) => c.endpoint === 'clips/write_seen_state/')
        assert.ok(seenCall)
        const seenData = dataOf(seenCall!)
        assert.equal(seenData.impressions, '["123"]')
        assert.ok(String(seenData.progress_impressions).includes('position_ms'))

        const creation = await coordinator.clipInfoForCreation('upload-1')
        assert.equal(creation.status, 'ok')
        const creationCall = calls.find((c) => c.endpoint === 'clips/clips_info_for_creation/')
        assert.ok(creationCall)
        const creationParams = paramsOf(creationCall!)
        assert.equal(JSON.parse(String(creationParams.device_status)).chip_vendor, 'others')
        assert.equal(creationParams.upload_id, 'upload-1')
        assert.equal(await coordinator.clipTrialEligible(), true)

        assert.deepEqual(await coordinator.clipInterestTopics(), [{ name: 'Music', fit_id: '11' }])
        const topicsCall = calls.find((call) => call.endpoint === 'interest_nux/list_all/')!
        assert.equal(topicsCall.options.signed, false)
        assert.equal(paramsOf(topicsCall).caller, 'INTEREST_NUX')

        const destination = await coordinator.clipShareToFbDestination()
        assert.deepEqual(destination, {
            destination_id: 'fb-2',
            destination_type: 'PAGE'
        })
        const extra = await coordinator.clipShareToFbExtraData('media-3', {
            attemptId: 'attempt-3'
        })
        assert.equal(extra.share_to_facebook, '1')
        assert.equal(extra.is_reel_shared_to_fb, true)
        assert.equal(extra.cross_app_share_type, '2')
        assert.equal(extra.xpost_surface, 'IG_REELS_COMPOSER')
        assert.equal(extra.share_to_fb_destination_id, 'fb-2')
        assert.equal(extra.share_to_fb_destination_type, 'PAGE')
    })

    it('uses the GraphQL unified config for Reel destination discovery', async () => {
        const { coordinator, calls } = makeHarness(() => ({
            status: 'ok',
            data: {
                xcx_unified_crossposting_configs_root: {
                    destination_id: 'fb-reels',
                    destination_type: 'USER',
                    source_surface: 'REELS',
                    destination_surface: 'REELS'
                }
            }
        }))

        assert.deepEqual(await coordinator.clipShareToFbUnifiedDestination(), {
            destination_id: 'fb-reels',
            destination_type: 'USER',
            destination_surface: 'REELS'
        })
        assert.ok(calls.length >= 1)
        assert.equal(calls[0]?.endpoint, '/graphql')
        assert.equal(headersOf(calls[0]!)['X-FB-Friendly-Name'], 'CrosspostingUnifiedConfigsQuery')
    })
})

describe('MediaExtrasCoordinator highlights and media extras', () => {
    it('edits highlight title, cover and story membership', async () => {
        const { coordinator, calls } = makeHarness(() => ({
            status: 'ok',
            reel: { title: 'Trip' }
        }))

        assert.deepEqual(await coordinator.highlightChangeTitle('hl-1', 'Trip'), { title: 'Trip' })
        await coordinator.highlightChangeCover('hl-1', 'story-1')
        await coordinator.highlightAddStories('hl-1', ['s1', 's2'])
        await coordinator.highlightRemoveStories('hl-1', [3])

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'highlights/highlight:hl-1/edit_reel/',
                'highlights/highlight:hl-1/edit_reel/',
                'highlights/highlight:hl-1/edit_reel/',
                'highlights/highlight:hl-1/edit_reel/'
            ]
        )
        assert.equal(dataOf(calls[0]!).title, 'Trip')
        assert.equal(dataOf(calls[0]!).source, 'self_profile')
        assert.equal(dataOf(calls[0]!)._uuid, 'uuid-1')
        assert.deepEqual(JSON.parse(String(dataOf(calls[1]!).cover)), {
            media_id: 'story-1',
            crop_rect: '[0.0,0.0,1.0,1.0]'
        })
        assert.deepEqual(JSON.parse(String(dataOf(calls[2]!).added_media_ids)), ['s1', 's2'])
        assert.deepEqual(JSON.parse(String(dataOf(calls[3]!).removed_media_ids)), ['3'])
    })

    it('reads linked reels, media authors, pinned items, templates and video resources', async () => {
        const { coordinator, calls } = makeHarness((endpoint, options) => {
            if (endpoint === 'media/123/info/') {
                return {
                    status: 'ok',
                    items: [
                        {
                            user: { pk: 42, username: 'author' },
                            linked_media_info: { media_id: '456', link_name: 'Watch Next' }
                        }
                    ]
                }
            }
            if (endpoint === 'feed/user/42/') {
                return {
                    status: 'ok',
                    items: [
                        { pk: 1, timeline_pinned_user_ids: [42] },
                        { pk: 2, timeline_pinned_user_ids: [] }
                    ]
                }
            }
            if (endpoint === 'clips/template/') {
                return { status: 'ok', clips: [{ pk: 1 }, { pk: 2 }] }
            }
            if (endpoint === 'media/123/edit_media/' && options.method === 'POST') {
                return { status: 'ok' }
            }
            return { status: 'ok', video_versions: [] }
        })

        assert.deepEqual(await coordinator.linkReel('123'), {
            media_id: '456',
            link_name: 'Watch Next'
        })
        assert.equal(await coordinator.linkReel('123', '456', 'Next'), true)
        assert.deepEqual(JSON.parse(String(dataOf(calls[1]!).linked_media_info)), {
            media_id: '456',
            link_name: 'Next'
        })
        assert.deepEqual(await coordinator.mediaUser('123'), { pk: 42, username: 'author' })

        const pinned = await coordinator.pinnedMedias(42, 1)
        assert.deepEqual(pinned, [{ pk: 1, timeline_pinned_user_ids: [42] }])
        const pinnedCall = calls.find((call) => call.endpoint === 'feed/user/42/')!
        assert.equal(
            headersOf(pinnedCall)['X-IG-Nav-Chain'],
            'MainFeedFragment:feed_timeline:12:main_home::,UserDetailFragment:profile:13:button::'
        )

        assert.deepEqual(await coordinator.templateMedia('tpl-1', 1), {
            status: 'ok',
            clips: [{ pk: 1 }]
        })
        assert.equal(
            dataOf(calls.find((call) => call.endpoint === 'clips/template/')!)
                .template_clips_media_id,
            'tpl-1'
        )

        const refreshed = await coordinator.refreshVideoResources(55, true)
        assert.deepEqual(refreshed, { status: 'ok', video_versions: [] })
        const refreshCall = calls.find((call) => call.endpoint === 'video/refresh_resources/55/')!
        assert.equal(paramsOf(refreshCall).should_fetch_all_language_variants, 'true')
    })
})

describe('MediaExtrasCoordinator downloads and search', () => {
    it('downloads photos, videos, albums and tracks through the injected fetch', async () => {
        const photo = Buffer.from([0xff, 0xd8, 0xff, 0x01])
        const video = Buffer.from('ftypvideo')
        const audio = Buffer.from('ID3audio')
        const fetchImpl = async (input: RequestInfo | URL): Promise<Response> => {
            const url = String(input)
            if (url.endsWith('/pic.jpg')) return bytesResponse(photo, 'image/jpeg')
            if (url.endsWith('/clip.mp4')) return bytesResponse(video, 'video/mp4')
            if (url.endsWith('/track.m4a')) return bytesResponse(audio, 'audio/mp4')
            throw new Error(`Unexpected URL: ${url}`)
        }
        const { coordinator } = makeHarness(
            (endpoint) =>
                endpoint === 'media/900/info/'
                    ? {
                          status: 'ok',
                          items: [
                              {
                                  resources: [
                                      {
                                          media_type: 1,
                                          thumbnail_url: 'https://cdn.example.test/pic.jpg'
                                      },
                                      {
                                          media_type: 2,
                                          video_url: 'https://cdn.example.test/clip.mp4'
                                      }
                                  ]
                              }
                          ]
                      }
                    : { status: 'ok' },
            fetchImpl as typeof fetch
        )
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-media-extras-'))
        try {
            const photoPath = await coordinator.photoDownloadByUrl(
                'https://cdn.example.test/pic.jpg',
                folder
            )
            assert.equal(basename(photoPath), 'pic.jpg')
            assert.deepEqual(await readFile(photoPath), photo)

            const videoPath = await coordinator.videoDownloadByUrl(
                'https://cdn.example.test/clip.mp4',
                folder
            )
            assert.equal(basename(videoPath), 'clip.mp4')
            assert.deepEqual(await readFile(videoPath), video)

            const albumPaths = await coordinator.albumDownloadByUrls(
                ['https://cdn.example.test/pic.jpg', 'https://cdn.example.test/clip.mp4'],
                folder
            )
            assert.deepEqual(
                albumPaths.map((path) => basename(path)),
                ['pic.jpg', 'clip.mp4']
            )

            const originPaths = await coordinator.albumDownloadOrigin(900, folder)
            assert.deepEqual(
                originPaths.map((path) => basename(path)),
                ['pic.jpg', 'clip.mp4']
            )

            const trackPath = await coordinator.trackDownloadByUrl(
                'https://cdn.example.test/track.m4a',
                folder
            )
            assert.equal(basename(trackPath), 'track.m4a')
            assert.deepEqual(await readFile(trackPath), audio)
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('reads bookmarked music, validates audio titles and searches Facebook', async () => {
        const { coordinator, calls } = makeHarness((endpoint) => {
            if (endpoint === 'music/playlist/bookmarked/') {
                return { status: 'ok', items: [{ audio_asset_id: 'a1' }], next_max_id: 'next' }
            }
            if (endpoint === 'music/verify_original_audio_title/') {
                return { status: 'ok', is_valid: true }
            }
            if (endpoint === 'fbsearch/places/') {
                return { status: 'ok', items: [{ location: { pk: 1, name: 'Cafe' } }] }
            }
            return { status: 'ok' }
        })

        const bookmarked = await coordinator.musicBookmarked(1)
        assert.deepEqual(bookmarked.items, [{ audio_asset_id: 'a1' }])
        assert.equal(bookmarked.next_max_id, 'next')
        const bookmarkCall = calls.find((call) => call.endpoint === 'music/playlist/bookmarked/')!
        assert.equal(bookmarkCall.options.signed, false)
        assert.equal(dataOf(bookmarkCall)._uuid, 'uuid-1')

        assert.equal(await coordinator.verifyOriginalAudioTitle('My song'), true)
        const verifyCall = calls.find(
            (call) => call.endpoint === 'music/verify_original_audio_title/'
        )!
        assert.equal(dataOf(verifyCall).original_audio_name, 'My song')

        assert.deepEqual(await coordinator.fbsearchPlaces('cafe'), [{ pk: 1, name: 'Cafe' }])
        const placesCall = calls.find((call) => call.endpoint === 'fbsearch/places/')!
        assert.equal(paramsOf(placesCall).search_surface, 'places_search_page')
        assert.equal(paramsOf(placesCall).query, 'cafe')
        assert.equal(paramsOf(placesCall).timezone_offset, -14400)
    })
})
