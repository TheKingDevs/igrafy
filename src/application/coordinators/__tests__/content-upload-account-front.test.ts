import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { AccountCoordinator } from '@application/coordinators/content-account.js'
import { CommentsCoordinator } from '@application/coordinators/content-comments.js'
import { DiscoveryCoordinator } from '@application/coordinators/content-discovery.js'
import { InsightsCoordinator } from '@application/coordinators/content-insights.js'
import { NotesCoordinator } from '@application/coordinators/content-notes.js'
import { PostsCoordinator } from '@application/coordinators/content-posts.js'
import { UsersCoordinator } from '@application/coordinators/content-users.js'
import { DirectThreadActionsCoordinator } from '@application/coordinators/direct-extra-coordinator.js'
import { MediaExtrasCoordinator } from '@application/coordinators/media-extras-coordinator.js'
import { MediaUploadCoordinator } from '@application/coordinators/media-upload-coordinator.js'
import { MessageCoordinator } from '@application/coordinators/message-coordinator.js'
import type { MessageCoordinatorDependencies } from '@application/coordinators/message-coordinator.js'
import { RuploadClient } from '@infra/media/rupload-client.js'
import {
    jpegBytes,
    makeApi,
    makeRequestContext,
    makeSession,
    mp4Bytes,
    pngBytes
} from '../../../__tests__/factories.js'

const dataOf = (call: { options: { data?: Record<string, unknown> } }): Record<string, unknown> =>
    call.options.data ?? {}

describe('insights account/media/feed', () => {
    it('media unwraps instagram_post_by_igid with nested query_params, signed', async () => {
        const node = { reach: 5 }
        const { api, calls } = makeApi({ data: { instagram_post_by_igid: node } })
        const coordinator = new InsightsCoordinator({ api, session: makeSession() })

        assert.deepEqual(await coordinator.media('999_42'), node)
        const data = dataOf(calls[0]!)
        assert.equal(data.surface, 'post')
        assert.equal(data.doc_id, '3221905377882880')
        assert.notEqual(calls[0]?.options.signed, false)
        assert.deepEqual(JSON.parse(String(data.query_params)), {
            query_params: { access_token: '', id: '999' }
        })
    })

    it('mediaFeedAll accepts all ten orderings and pages with pacing', async () => {
        const orderings = [
            'REACH_COUNT',
            'LIKE_COUNT',
            'FOLLOW',
            'SHARE_COUNT',
            'BIO_LINK_CLICK',
            'COMMENT_COUNT',
            'IMPRESSION_COUNT',
            'PROFILE_VIEW',
            'VIDEO_VIEW_COUNT',
            'SAVE_COUNT'
        ] as const
        for (const dataOrdering of orderings) {
            const { api, calls } = makeApi({
                data: {
                    shadow_instagram_user: {
                        business_manager: {
                            top_posts_unit: {
                                top_posts: {
                                    edges: [{ node: { pk: '1' } }],
                                    page_info: { has_next_page: false, end_cursor: null }
                                }
                            }
                        }
                    }
                }
            })
            const coordinator = new InsightsCoordinator({ api, session: makeSession() })
            const edges = await coordinator.mediaFeedAll({ dataOrdering, sleepMs: 0 })
            assert.equal(edges.length, 1)
            const queryParams = JSON.parse(String(dataOf(calls[0]!).query_params)) as Record<
                string,
                unknown
            >
            assert.equal(queryParams.dataOrdering, dataOrdering)
            assert.deepEqual(queryParams.queryParams, { access_token: '', id: '42' })
            assert.notEqual(calls[0]?.options.signed, false)
        }
    })
})

describe('account edit and password', () => {
    it('edit merges over the {user} envelope and writes biography once', async () => {
        const { api, calls } = makeApi(async ({ endpoint }) =>
            endpoint === 'accounts/current_user/'
                ? {
                      user: {
                          username: 'tester',
                          email: 'a@example.com',
                          phone_number: '+55 11 99999',
                          biography: 'old',
                          external_url: 'https://example.com'
                      }
                  }
                : { status: 'ok' }
        )
        const coordinator = new AccountCoordinator({ api, session: makeSession() })

        await coordinator.edit({ biography: 'new bio' })

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['accounts/current_user/', 'accounts/edit_profile/']
        )
        const data = dataOf(calls[1]!)
        assert.equal(data.email, 'a@example.com')
        assert.equal(data.phone_number, '+55 11 99999')
        assert.equal(data.username, 'tester')
        assert.equal(data.biography, 'new bio')
    })

    it('changePassword is signed and carries the csrftoken', async () => {
        const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
        const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
        const session = makeSession()
        session.cookies = { csrftoken: 'csrf-9' }
        const calls: Array<{ endpoint: string; options: Record<string, unknown> }> = []
        const api = {
            headers: () => ({}),
            context: {
                uuids: session.uuids,
                lastHeaders: new Headers({
                    'ig-set-password-encryption-key-id': '7',
                    'ig-set-password-encryption-pub-key': Buffer.from(pem).toString('base64')
                })
            },
            request: async (endpoint: string, options: Record<string, unknown> = {}) => {
                calls.push({ endpoint, options })
                return { status: 'ok' }
            }
        }
        const coordinator = new AccountCoordinator({ api: api as never, session })

        assert.equal(await coordinator.changePassword('old-pass', 'new-pass'), true)

        const change = calls.find((call) => call.endpoint === 'accounts/change_password/')
        assert.ok(change)
        assert.notEqual(change.options.signed, false)
        const data = change.options.data as Record<string, unknown>
        assert.equal(data._csrftoken, 'csrf-9')
        assert.equal(String(data.enc_old_password).startsWith('#PWD_INSTAGRAM:4:'), true)
        assert.equal(data.enc_new_password1, data.enc_new_password2)
    })
})

describe('direct share, thread media, music browser and search', () => {
    it('shareProfile broadcasts to broadcast/profile/', async () => {
        const { api, calls } = makeApi({ payload: { item_id: '1' } })
        const coordinator = new DirectThreadActionsCoordinator({ api, session: makeSession() })

        await coordinator.shareProfile(7, { threadIds: [123] })

        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/broadcast/profile/')
        assert.equal(dataOf(calls[0]!).user_id, '7')
    })

    it('threadMedia pages past the first 20 items', async () => {
        let page = 0
        const { api, calls } = makeApi(async () => {
            page += 1
            const start = (page - 1) * 20
            return {
                items: Array.from({ length: 20 }, (_, index) => ({
                    media: { pk: String(start + index) }
                })),
                next_cursor: page === 1 ? 'cursor-2' : null
            }
        })
        const coordinator = new DirectThreadActionsCoordinator({ api, session: makeSession() })

        const items = await coordinator.threadMedia(123, 25)

        assert.equal(items.length, 25)
        assert.equal(calls.length, 2)
        assert.equal(calls[0]?.options.params?.limit, 20)
        assert.equal(calls[1]?.options.params?.limit, 5)
        assert.equal(calls[1]?.options.params?.cursor, 'cursor-2')
    })

    it('musicBrowser is an unsigned POST', async () => {
        const { api, calls } = makeApi({ items: [] })
        const coordinator = new NotesCoordinator({ api, session: makeSession() })

        await coordinator.musicBrowser()

        assert.equal(calls[0]?.endpoint, 'music/notes_audio_browser/')
        assert.equal(calls[0]?.options.method, 'POST')
        assert.equal(calls[0]?.options.signed, false)
        assert.equal(dataOf(calls[0]!).product, 'music_notes')
        assert.equal(dataOf(calls[0]!)._uuid, 'uuid-1')
    })

    it('search carries the session timezone_offset', async () => {
        const session = makeSession()
        session.timezoneOffset = -10800
        const { api, calls } = makeApi({ list: [], media_grid: { sections: [] } })
        const coordinator = new DiscoveryCoordinator({ api, session })

        await coordinator.topSearch('teste')
        await coordinator.mediaSearch('teste')

        assert.equal(calls[0]?.options.params?.timezone_offset, -10800)
        assert.equal(dataOf(calls[1]!).timezone_offset, -10800)
    })
})

describe('action payloads', () => {
    it('like, save and follow carry the complete action fields', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const session = makeSession()
        const posts = new PostsCoordinator({ api, session })
        const users = new UsersCoordinator({ api, session })

        assert.equal(await posts.like('555_42'), true)
        assert.equal(await posts.save('555_42', 9), true)
        assert.equal(await users.follow(7), true)
        assert.equal(await users.unfollow(7), true)

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'media/555/like/',
                'media/555/save/',
                'friendships/create/7/',
                'friendships/destroy/7/'
            ]
        )
        for (const call of calls) {
            const data = dataOf(call)
            assert.equal(data.radio_type, 'wifi-none')
            assert.equal(data._uuid, 'uuid-1')
            assert.equal(data.device_id, 'android-1')
            assert.equal(data._uid, '42')
            assert.notEqual(call.options.signed, false)
        }
        assert.equal(dataOf(calls[0]!).module_name, 'feed_timeline')
        assert.equal(dataOf(calls[1]!).added_collection_ids, '[9]')
        assert.equal(dataOf(calls[2]!).user_id, '7')
    })

    it('comments.add returns the created comment like mediaComment', async () => {
        const { api, calls } = makeApi({ comment: { pk: 3, text: 'oi' }, status: 'ok' })
        const coordinator = new CommentsCoordinator({ api, session: makeSession() })

        assert.deepEqual(await coordinator.add(555, 'oi', 9), { pk: 3, text: 'oi' })
        const data = dataOf(calls[0]!)
        assert.equal(data.comment_text, 'oi')
        assert.equal(data.media_id, '555')
        assert.equal(data.replied_to_comment_id, 9)
        assert.equal(typeof data.user_breadcrumb, 'string')
    })
})

describe('clips, reel url and music bookmark endpoints', () => {
    it('hits clips/connected, clips/discover, clips/discover/social and friendsReels', async () => {
        const { api, calls } = makeApi({ items: [{ pk: '1' }] })
        const coordinator = new PostsCoordinator({ api, session: makeSession() })

        await coordinator.clipsConnected(1)
        await coordinator.clipsDiscover(1)
        await coordinator.clipsDiscoverSocial(1)
        await coordinator.friendsReels(1)
        await coordinator.exploreReels(1)

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            [
                'clips/connected/',
                'clips/discover/',
                'clips/discover/social/',
                'clips/connected/',
                'clips/discover/'
            ]
        )
    })

    it('validateReelUrl posts the url with session ids', async () => {
        const { api, calls } = makeApi({ status: 'ok', valid: true })
        const coordinator = new PostsCoordinator({ api, session: makeSession() })

        const result = await coordinator.validateReelUrl('https://example.com/reel')

        assert.equal(result.valid, true)
        assert.equal(calls[0]?.endpoint, 'media/validate_reel_url/')
        assert.equal(dataOf(calls[0]!).url, 'https://example.com/reel')
        assert.equal(dataOf(calls[0]!)._uid, '42')
        assert.equal(dataOf(calls[0]!)._uuid, 'uuid-1')
    })

    it('bookmarkMusic posts to music/bookmark_music/', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new MediaExtrasCoordinator({
            api,
            context: makeRequestContext(),
            session: makeSession()
        })

        assert.equal(await coordinator.bookmarkMusic('asset-1'), true)
        assert.equal(await coordinator.unbookmarkMusic('asset-1'), true)

        assert.equal(calls[0]?.endpoint, 'music/bookmark_music/')
        assert.equal(dataOf(calls[0]!).audio_asset_id, 'asset-1')
        assert.equal(dataOf(calls[0]!).is_bookmarked, '1')
        assert.equal(dataOf(calls[1]!).is_bookmarked, '0')
    })
})

describe('direct rupload hardening', () => {
    const contextWith = (fetchImpl: typeof fetch) => {
        const context = makeRequestContext(fetchImpl)
        context.authorization = 'Bearer test'
        return context
    }

    it('clamps the probe offset and repeats video headers on the POST', async () => {
        const seen: Array<{ method: string; headers: Record<string, string>; body?: unknown }> = []
        const fetchImpl: typeof fetch = async (_input, init) => {
            seen.push({
                method: init?.method ?? 'GET',
                headers: init?.headers as Record<string, string>,
                body: init?.body
            })
            return new Response(
                init?.method === 'POST' ? '{"media_id":123}' : '{"offset":999999}',
                { status: 200 }
            )
        }
        const data = Buffer.from([1, 2, 3, 4])
        const mediaId = await new RuploadClient(contextWith(fetchImpl)).upload(
            'video',
            data,
            'entity-1',
            { mimeType: 'video/mp4' }
        )

        assert.equal(mediaId, '123')
        assert.equal(seen[1]?.headers.offset, '4')
        assert.equal((seen[1]?.body as Uint8Array).length, 0)
        for (const key of [
            'segment-start-offset',
            'segment-type',
            'ig_raven_metadata',
            'x_fb_video_waterfall_id',
            'video_type'
        ]) {
            assert.equal(seen[1]?.headers[key], seen[0]?.headers[key], key)
            assert.ok(seen[1]?.headers[key], key)
        }
        assert.match(
            seen[0]?.headers.x_fb_video_waterfall_id ?? '',
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        )
    })

    it('rejects a zero attachment id instead of broadcasting it', async () => {
        const fetchImpl: typeof fetch = async () => new Response('{"media_id":0}', { status: 200 })
        await assert.rejects(
            () =>
                new RuploadClient(contextWith(fetchImpl)).upload(
                    'document',
                    Buffer.from('%PDF-1.4'),
                    'contrato.pdf',
                    { mimeType: 'application/pdf' }
                ),
            /did not return a media id/
        )
    })

    it('document and video broadcasts carry real upload ids and device', async () => {
        const { api, calls } = makeApi(async ({ options }) => ({
            status: 'ok',
            payload: {
                item_id: 'msg-1',
                thread_id: 123,
                client_context: options.data?.client_context
            }
        }))
        const deps = {
            api,
            context: makeRequestContext(),
            session: makeSession(),
            logger: createNoopLogger(),
            uploader: { upload: async () => 'attachment-1' },
            stickers: {
                upload: async () => ({ uploadId: 'up-1', stickerPk: 's-1', media: {} }),
                tray: async () => ({ status: 'ok' })
            },
            emit: () => undefined,
            resolveThreadId: async () => null
        } as unknown as MessageCoordinatorDependencies
        const coordinator = new MessageCoordinator(deps)

        await coordinator.send(
            { threadId: 123 },
            {
                type: 'document',
                media: Buffer.from('%PDF-1.4'),
                mimetype: 'application/pdf',
                fileName: 'contrato.pdf'
            },
            { clientContext: 'ctx-doc' }
        )
        await coordinator.send(
            { threadId: 123 },
            { type: 'video', media: mp4Bytes({ durationMs: 4500 }), mimetype: 'video/mp4' },
            { clientContext: 'ctx-video' }
        )

        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/broadcast/file_attachment/')
        const docData = dataOf(calls[0]!)
        assert.equal(docData.attachment_fbid, 'attachment-1')
        assert.notEqual(docData.upload_id, 'ctx-doc')
        assert.ok(String(docData.upload_id).length > 0)

        assert.equal(calls[1]?.endpoint, 'direct_v2/threads/broadcast/raven_attachment/?video=1')
        const videoData = dataOf(calls[1]!)
        assert.equal(videoData.attachment_fbid, 'attachment-1')
        assert.equal(videoData.length, 4.5)
        const device = videoData.device as Record<string, unknown>
        assert.equal(typeof device.android_version, 'number')
        assert.equal(device.androidVersion, undefined)
        assert.notEqual(device.model, 'sdk_gphone_arm64')
    })
})

describe('upload cover, dimensions and publish options', () => {
    const makeUpload = (
        configure: (attempt: number) => Record<string, unknown> | Promise<Record<string, unknown>>
    ) => {
        const http: Array<{ url: string; method: string }> = []
        const fetchImpl: typeof fetch = async (input, init) => {
            http.push({ url: String(input), method: init?.method ?? 'GET' })
            return new Response(init?.method === 'GET' ? '{"offset":0}' : '{}', { status: 200 })
        }
        let attempt = 0
        const { api, calls } = makeApi(async () => {
            attempt += 1
            return configure(attempt)
        })
        const coordinator = new MediaUploadCoordinator({
            api,
            context: makeRequestContext(fetchImpl),
            session: makeSession()
        })
        return { coordinator, http, calls }
    }

    it('requires a cover for video without embedded art, before uploading', async () => {
        const { coordinator, http } = makeUpload(() => ({ status: 'ok' }))
        await assert.rejects(
            () => coordinator.videoUpload(mp4Bytes({ cover: null }), { configureRetryDelayMs: 0 }),
            /requires a cover/
        )
        assert.equal(http.length, 0)
    })

    it('rejects an invalid cover header', async () => {
        const { coordinator, http } = makeUpload(() => ({ status: 'ok' }))
        await assert.rejects(
            () =>
                coordinator.clipUpload(mp4Bytes({ cover: null }), {
                    cover: Buffer.from('not an image'),
                    configureRetryDelayMs: 0
                }),
            /Cover must be a JPEG, PNG, WebP or GIF/
        )
        assert.equal(http.length, 0)
    })

    it('accepts an explicit PNG cover and uploads it under the same upload id', async () => {
        const { coordinator, http } = makeUpload(() => ({ status: 'ok' }))
        await coordinator.igtvUpload(mp4Bytes({ cover: null }), {
            uploadId: 'igtv-1',
            title: 'Title',
            cover: pngBytes(720, 1280),
            configureRetryDelayMs: 0
        })
        const coverCall = http.find((call) => call.url.includes('rupload_igphoto'))
        assert.match(coverCall?.url ?? '', /rupload_igphoto\/igtv-1_0_/)
    })

    it('retries video configure up to success, re-uploading the cover each attempt', async () => {
        const { coordinator, http, calls } = makeUpload((attempt) => {
            if (attempt < 3) throw new Error('transcoding')
            return { status: 'ok' }
        })
        const result = await coordinator.clipUpload(mp4Bytes(), {
            uploadId: 'clip-9',
            configureRetryDelayMs: 0
        })
        assert.equal(result.status, 'ok')
        assert.equal(calls.length, 3)
        assert.equal(http.filter((call) => call.url.includes('rupload_igphoto')).length, 3)
    })

    it('retries photo configure at most 10 times and video at most 50', async () => {
        const photo = makeUpload(() => {
            throw new Error('not ready')
        })
        await assert.rejects(
            () => photo.coordinator.photoUpload(jpegBytes(), { configureRetryDelayMs: 0 }),
            /not ready/
        )
        assert.equal(photo.calls.length, 10)

        const video = makeUpload(() => {
            throw new Error('transcoding')
        })
        await assert.rejects(
            () => video.coordinator.videoUpload(mp4Bytes(), { configureRetryDelayMs: 0 }),
            /transcoding/
        )
        assert.equal(video.calls.length, 50)
        assert.equal(video.http.filter((call) => call.url.includes('rupload_igphoto')).length, 50)
    })

    it('rejects a bare-pk location and missing real dimensions', async () => {
        const { coordinator } = makeUpload(() => ({ status: 'ok' }))
        await assert.rejects(
            () =>
                coordinator.photoUpload(jpegBytes(), {
                    location: { pk: 9 },
                    configureRetryDelayMs: 0
                }),
            /bare pk\/id is not accepted/
        )
        await assert.rejects(
            () => coordinator.photoUpload(Buffer.from('fake'), { configureRetryDelayMs: 0 }),
            /real dimensions/
        )
        assert.throws(() => coordinator.photoConfigure('p1', {}), /Real width and height/)
        assert.throws(
            () => coordinator.clipConfigure('c1', { width: 720, height: 1280 }),
            /real duration/
        )
    })

    it('publish options are opt-in and crossposting needs a destinationId', async () => {
        const { coordinator, calls } = makeUpload(() => ({ status: 'ok' }))

        await coordinator.photoUpload(jpegBytes(), { configureRetryDelayMs: 0 })
        const plain = dataOf(calls[0]!)
        assert.equal(plain.schedule_at, undefined)
        assert.equal(plain.invite_coauthor_user_ids, undefined)
        assert.equal(plain.share_to_facebook, undefined)
        assert.equal(plain.share_to_threads, undefined)

        await coordinator.photoUpload(jpegBytes(), {
            configureRetryDelayMs: 0,
            scheduleAt: new Date('2027-01-01T00:00:00Z'),
            coauthorUserIds: [7, '8'],
            shareToFacebook: { destinationId: 'fb-1', destinationType: 'PAGE' },
            shareToThreads: { destinationId: 'th-1' }
        })
        const data = dataOf(calls[1]!)
        assert.equal(data.schedule_at, Math.floor(Date.parse('2027-01-01T00:00:00Z') / 1000))
        assert.deepEqual(data.invite_coauthor_user_ids, ['7', '8'])
        assert.equal(data.share_to_facebook, '1')
        assert.equal(data.share_to_fb_destination_id, 'fb-1')
        assert.equal(data.share_to_fb_destination_type, 'PAGE')
        assert.equal(data.share_to_threads, '1')
        assert.equal(data.share_to_threads_destination_id, 'th-1')

        await assert.rejects(
            () =>
                coordinator.photoUpload(jpegBytes(), {
                    shareToFacebook: true,
                    configureRetryDelayMs: 0
                }),
            /requires an explicit destinationId/
        )
        await assert.rejects(
            () =>
                coordinator.photoUpload(jpegBytes(), {
                    shareToThreads: true,
                    configureRetryDelayMs: 0
                }),
            /requires an explicit destinationId/
        )
    })

    it('album children carry their own metadata, including video length', async () => {
        const { coordinator, calls } = makeUpload(() => ({ status: 'ok' }))
        await coordinator.albumUpload([jpegBytes(1080, 1080), mp4Bytes({ durationMs: 6500 })], {
            caption: 'album',
            configureRetryDelayMs: 0
        })
        const children = dataOf(calls[0]!).children_metadata as Array<Record<string, unknown>>
        assert.deepEqual(JSON.parse(String(children[0]?.extra)), {
            source_width: 1080,
            source_height: 1080
        })
        assert.equal(children[1]?.length, 6.5)
        assert.deepEqual(children[1]?.clips, [{ length: 6.5, source_type: '4' }])
        const device = JSON.parse(String(children[0]?.device)) as Record<string, unknown>
        assert.equal(typeof device.android_version, 'number')
        assert.equal(device.androidVersion, undefined)
    })
})
