import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { SessionData } from '@domain/types/session.js'
import {
    AccountCoordinator,
    CollectionsCoordinator,
    CommentsCoordinator,
    DiscoveryCoordinator,
    InsightsCoordinator,
    NotesCoordinator,
    PostsCoordinator,
    StoriesCoordinator,
    UsersCoordinator,
    NotificationsCoordinator
} from '@application/coordinators/content-coordinators.js'

interface RecordedCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

const makeSession = (): SessionData =>
    ({
        version: 1,
        cookies: {},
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

const makeApi = (response: unknown = { status: 'ok' }) => {
    const calls: RecordedCall[] = []
    const api = {
        headers: () => ({}),
        request: async (
            endpoint: string,
            optionsOrData: Record<string, unknown> = {},
            extra: Record<string, unknown> = {}
        ) => {
            const isOptions =
                'data' in optionsOrData ||
                'params' in optionsOrData ||
                'method' in optionsOrData ||
                'signed' in optionsOrData
            const options = isOptions
                ? { ...optionsOrData, ...extra }
                : { ...extra, data: optionsOrData }
            calls.push({ endpoint, options })
            return response as Record<string, unknown>
        }
    }
    return { api, calls }
}

describe('content coordinators', () => {
    it('AccountCoordinator.info requests current user', async () => {
        const { api, calls } = makeApi({ user: { pk: 1 } })
        const coordinator = new AccountCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.info()

        assert.deepEqual(result, { user: { pk: 1 } })
        assert.equal(calls[0]?.endpoint, 'accounts/current_user/')
        assert.equal((calls[0]?.options.params as Record<string, unknown>).edit, 'true')
        assert.equal(calls[0]?.options.method, 'GET')
    })

    it('AccountCoordinator parity methods map to expected endpoints', async () => {
        const calls: RecordedCall[] = []
        const api = {
            headers: () => ({}),
            request: async (
                endpoint: string,
                optionsOrData: Record<string, unknown> = {},
                extra: Record<string, unknown> = {}
            ) => {
                const isOptions =
                    'data' in optionsOrData ||
                    'params' in optionsOrData ||
                    'method' in optionsOrData ||
                    'signed' in optionsOrData
                const options = isOptions
                    ? { ...optionsOrData, ...extra }
                    : { ...extra, data: optionsOrData }
                calls.push({ endpoint, options })
                if (endpoint === 'accounts/current_user/')
                    return { user: { pk: 42, email: 'a@b.c', phone_number: '1' } }
                if (endpoint === 'graphql/query') return { status: 'ok' }
                return { status: 'ok', user: { pk: 42 } }
            }
        }
        const coordinator = new AccountCoordinator({ api: api as never, session: makeSession() })

        assert.deepEqual(await coordinator.accountInfo(), {
            pk: 42,
            email: 'a@b.c',
            phone_number: '1'
        })
        assert.equal(await coordinator.accountSetPrivate(), true)
        assert.equal(await coordinator.accountSetPublic(), true)
        assert.equal(await coordinator.accountSetBiography('bio'), true)
        await coordinator.sendConfirmEmail('a@b.c')
        await coordinator.confirmEmail('a@b.c', '123')
        await coordinator.sendConfirmPhone('+1')
        await coordinator.confirmPhone('+1', '123', true)
        await coordinator.newsInbox(true)
        await coordinator.accountSetAiInfo(true)
        await coordinator.accountConvertToBusiness({ categoryId: 1 })

        const endpoints = calls.map((c) => c.endpoint)
        assert.ok(endpoints.includes('accounts/set_private/'))
        assert.ok(endpoints.includes('accounts/set_public/'))
        assert.ok(endpoints.includes('accounts/set_biography/'))
        assert.ok(endpoints.includes('accounts/send_confirm_email/'))
        assert.ok(endpoints.includes('accounts/verify_email_code/'))
        assert.ok(endpoints.includes('accounts/initiate_phone_number_confirmation/'))
        assert.ok(endpoints.includes('accounts/verify_sms_code/'))
        assert.ok(endpoints.includes('news/inbox/'))
        assert.ok(endpoints.includes('graphql/query'))
        assert.ok(endpoints.includes('business/account/convert_account/'))
        const sms = calls.find((c) => c.endpoint === 'accounts/verify_sms_code/')
        assert.equal((sms?.options.data as any).has_sms_consent, 'true')
    })

    it('UsersCoordinator.follow posts friendship create', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new UsersCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.follow(123)

        assert.equal(result, true)
        assert.equal(calls[0]?.endpoint, 'friendships/create/123/')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.user_id, '123')
        assert.equal(data._uuid, 'uuid-1')
        assert.equal(data.device_id, 'android-1')
    })

    it('PostsCoordinator.like posts media like', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new PostsCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.like('987_42')

        assert.equal(result, true)
        assert.equal(calls[0]?.endpoint, 'media/987/like/')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.media_id, '987')
        assert.equal(data._uuid, 'uuid-1')
    })

    it('PostsCoordinator.pin supports main grid and any media, with optional profileGrid', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new PostsCoordinator({ api: api as never, session: makeSession() })

        assert.equal(await coordinator.pin('987_42'), true)
        assert.equal(await coordinator.unpin('987_42'), true)
        assert.equal(await coordinator.pin('987_42', false, { profileGrid: 'clips' }), true)

        assert.equal(calls[0]?.endpoint, 'users/pin_timeline_media/')
        assert.equal(calls[1]?.endpoint, 'users/unpin_timeline_media/')
        assert.equal(calls[2]?.endpoint, 'users/pin_timeline_media/')
        const pinData = calls[0]?.options.data as Record<string, unknown>
        const unpinData = calls[1]?.options.data as Record<string, unknown>
        const clipPinData = calls[2]?.options.data as Record<string, unknown>
        assert.equal(pinData.post_id, '987')
        assert.equal(unpinData.post_id, '987')
        assert.equal(pinData.profile_grid, undefined)
        assert.equal(clipPinData.profile_grid, 'clips')
    })

    it('PostsCoordinator.clipPin pins Reels with the clips grid', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new PostsCoordinator({ api: api as never, session: makeSession() })

        assert.equal(await coordinator.clipPin('987_42'), true)
        assert.equal(await coordinator.clipUnpin('987_42'), true)

        assert.equal(calls[0]?.endpoint, 'users/pin_timeline_media/')
        assert.equal(calls[1]?.endpoint, 'users/unpin_timeline_media/')
        const pinData = calls[0]?.options.data as Record<string, unknown>
        assert.equal(pinData.post_id, '987')
        assert.equal(pinData.profile_grid, 'clips')
    })

    it('CommentsCoordinator.add posts comment text', async () => {
        const { api, calls } = makeApi({ comment: { pk: 1 }, status: 'ok' })
        const coordinator = new CommentsCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.add(555, 'hello')

        assert.deepEqual(result, { pk: 1 })
        assert.equal(calls[0]?.endpoint, 'media/555/comment/')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.comment_text, 'hello')
        assert.equal(data._uuid, 'uuid-1')
    })

    it('CollectionsCoordinator.list returns collections', async () => {
        const { api, calls } = makeApi({ items: [{ name: 'All Posts', collection_id: '1' }] })
        const coordinator = new CollectionsCoordinator({
            api: api as never,
            session: makeSession()
        })

        const result = await coordinator.list()

        assert.deepEqual(result, [{ name: 'All Posts', collection_id: '1' }])
        assert.equal(calls[0]?.endpoint, 'collections/list/')
        assert.equal(calls[0]?.options.method, 'GET')
    })

    it('NotesCoordinator.create posts note', async () => {
        const { api, calls } = makeApi({
            data: {
                xdt_create_inbox_tray_item: {
                    success: true,
                    inbox_tray_item: {
                        inbox_tray_item_id: 'n1',
                        note_dict: { note_id: 'n1', text: 'hi', note_style: 0 }
                    }
                }
            }
        })
        const coordinator = new NotesCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.create('hi', 0)

        assert.equal(result.id, 'n1')
        assert.equal(result.text, 'hi')
        assert.equal(result.note_style, 0)
        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'graphql/query')
        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(calls[0]?.options.signed, false)
        const headers = calls[0]?.options.headers as Record<string, string>
        assert.equal(headers['X-FB-Friendly-Name'], 'CreateInboxTrayItemRequest')
        assert.equal(headers['X-Root-Field-Name'], 'xdt_create_inbox_tray_item')
        assert.equal(headers['X-GraphQL-Client-Library'], 'pando')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.client_doc_id, '3510400299951610199199089856')
        assert.equal(data.fb_api_req_friendly_name, 'CreateInboxTrayItemRequest')
        const variables = JSON.parse(String(data.variables)) as Record<string, unknown>
        assert.deepEqual(variables, {
            should_fetch_content_note_stack_video_info: false,
            request: {
                inbox_tray_item_type: 'note',
                audience: 0,
                additional_params: {
                    note_create_params: { text: 'hi', note_style: 0 }
                }
            }
        })
    })

    it('NotesCoordinator.createMusic creates a style 1 note through GraphQL', async () => {
        const calls: RecordedCall[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string, options: Record<string, unknown> = {}) => {
                calls.push({ endpoint, options })
                if (endpoint === 'music/notes_audio_browser/') {
                    return { alacorn_session_id: 'alacorn-1', status: 'ok' }
                }
                return {
                    data: {
                        payload: {
                            success: true,
                            inbox_tray_item: {
                                inbox_tray_item_id: 'note-2',
                                note_dict: { text: '', note_style: 1 }
                            }
                        }
                    }
                }
            }
        }
        const coordinator = new NotesCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.createMusic(
            {
                audio_asset_id: 'audio-1',
                audio_cluster_id: 'cluster-1',
                highlight_start_times_in_ms: [1500]
            },
            { text: 'oi', audience: 1, browseSessionId: 'browse-1' }
        )

        assert.equal(result.id, 'note-2')
        const graphql = calls.find((call) => call.endpoint === 'graphql/query')
        assert.ok(graphql)
        assert.equal(graphql.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(graphql.options.signed, false)
        const headers = graphql.options.headers as Record<string, string>
        assert.equal(headers['X-FB-Friendly-Name'], 'CreateInboxTrayItemRequest')
        assert.equal(headers['X-Root-Field-Name'], 'xdt_create_inbox_tray_item')
        assert.equal(headers['X-GraphQL-Client-Library'], 'pando')
        const data = graphql.options.data as Record<string, unknown>
        assert.equal(data.client_doc_id, '3510400299951610199199089856')
        const variables = JSON.parse(String(data.variables)) as {
            request: {
                audience: number
                additional_params: {
                    note_create_params: {
                        note_style: number
                        note_create_info: {
                            music_note_create_info: {
                                start_time: number
                                audio_asset_id: string
                                audio_cluster_id: string
                                browse_session_id: string
                                alacorn_session_id: string
                            }
                        }
                    }
                }
            }
        }
        const params = variables.request.additional_params.note_create_params
        assert.equal(variables.request.audience, 1)
        assert.equal(params.note_style, 1)
        const music = params.note_create_info.music_note_create_info
        assert.equal(music.start_time, 1500)
        assert.equal(music.audio_asset_id, 'audio-1')
        assert.equal(music.audio_cluster_id, 'cluster-1')
        assert.equal(music.browse_session_id, 'browse-1')
        assert.equal(music.alacorn_session_id, 'alacorn-1')
    })

    it('NotesCoordinator.musicTracks flattens browser playlists', async () => {
        const { api } = makeApi({
            status: 'ok',
            items: [
                {
                    playlist: {
                        preview_items: [
                            { track: { id: 'a-1' } },
                            { track: { id: 'a-2', audio_cluster_id: 'c-2' } }
                        ]
                    }
                }
            ]
        })
        const coordinator = new NotesCoordinator({ api: api as never, session: makeSession() })

        const tracks = await coordinator.musicTracks()

        assert.deepEqual(tracks, [{ id: 'a-1' }, { id: 'a-2', audio_cluster_id: 'c-2' }])
    })

    it('NotesCoordinator.directMusicTracks uses the Direct sticker browser', async () => {
        const { api, calls } = makeApi({
            status: 'ok',
            items: [
                {
                    playlist: {
                        preview_items: [
                            { metadata: { audio_asset_id: 'direct-1', audio_cluster_id: 'c-1' } }
                        ]
                    }
                }
            ]
        })
        const coordinator = new NotesCoordinator({ api: api as never, session: makeSession() })

        const tracks = await coordinator.directMusicTracks()

        assert.equal(calls[0]?.endpoint, 'music/direct_music_sticker_audio_browser/')
        assert.deepEqual(tracks, [{ audio_asset_id: 'direct-1', audio_cluster_id: 'c-1' }])
    })

    it('StoriesCoordinator.pkFromUrl extracts story pk', () => {
        const coordinator = new StoriesCoordinator({
            api: {} as never,
            session: makeSession(),
            context: { fetchImpl: fetch as never } as never
        })
        assert.equal(
            coordinator.pkFromUrl(
                'https://www.instagram.com/stories/dhbastards/2581281926631793076/'
            ),
            '2581281926631793076'
        )
    })

    it('StoriesCoordinator.download uses best candidate and context fetch', async () => {
        const { api } = makeApi({
            items: [
                {
                    pk: 777,
                    image_versions2: {
                        candidates: [
                            { width: 100, url: 'https://cdn/small.jpg' },
                            { width: 1080, url: 'https://cdn/big.jpg' }
                        ]
                    }
                }
            ]
        })
        let seenUrl = ''
        const fetchImpl: typeof fetch = async (input) => {
            seenUrl = String(input)
            return new Response(new Uint8Array([1, 2, 3]), {
                headers: { 'content-type': 'image/jpeg' }
            })
        }
        const coordinator = new StoriesCoordinator({
            api: api as never,
            session: makeSession(),
            context: { fetchImpl } as never
        })
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-stories-'))
        try {
            const out = await coordinator.download('777_42', folder)
            assert.equal(seenUrl, 'https://cdn/big.jpg')
            assert.match(out, /\/777-.*\.jpg$/)
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('StoriesCoordinator.download falls back to story item URL when info fails', async () => {
        const api = {
            request: async () => {
                throw new Error('Media not found or unavailable')
            }
        }
        let seenUrl = ''
        const fetchImpl: typeof fetch = async (input) => {
            seenUrl = String(input)
            return new Response(new Uint8Array([9, 9]), {
                headers: { 'content-type': 'video/mp4' }
            })
        }
        const coordinator = new StoriesCoordinator({
            api: api as never,
            session: makeSession(),
            context: { fetchImpl } as never
        })
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-stories-'))
        try {
            const out = await coordinator.download('4044742481659031000', folder, {
                pk: 4044742481659031000,
                video_versions: [{ width: 720, url: 'https://cdn/story.mp4' }]
            })
            assert.equal(seenUrl, 'https://cdn/story.mp4')
            assert.match(out, /4044742481659031000-.*\.mp4$/)
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('StoriesCoordinator.like posts story like', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new StoriesCoordinator({
            api: api as never,
            session: makeSession(),
            context: { fetchImpl: fetch as never } as never
        })

        const result = await coordinator.like('777_42')

        assert.equal(result, true)
        assert.equal(calls[0]?.endpoint, 'story_interactions/send_story_like')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.media_id, '777')
        assert.equal(data.tray_session_id, 'tray-1')
    })

    it('DiscoveryCoordinator.searchUsers queries users search', async () => {
        const { api, calls } = makeApi({ users: [{ pk: 1, username: 'a' }] })
        const coordinator = new DiscoveryCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.searchUsers('alice')

        assert.deepEqual(result, [{ pk: 1, username: 'a' }])
        assert.equal(calls[0]?.endpoint, 'users/search/')
        assert.equal((calls[0]?.options.params as Record<string, unknown>).q, 'alice')
    })

    it('DiscoveryCoordinator.webSearchUsers reads users from the web doc-id query', async () => {
        const docCalls: Record<string, unknown>[] = []
        const publicApi = {
            docIdGraphqlRequest: async (
                docId: string,
                variables: Record<string, unknown>,
                options: Record<string, unknown>
            ) => {
                docCalls.push({ docId, variables, options })
                return {
                    xdt_api__v1__fbsearch__topsearch_connection: {
                        users: [{ user: { pk: 7, username: 'bob' } }]
                    }
                }
            }
        }
        const coordinator = new DiscoveryCoordinator({
            api: {} as never,
            session: makeSession(),
            publicApi: publicApi as never
        })

        const result = await coordinator.webSearchUsers('bob')

        assert.deepEqual(result, [{ pk: 7, username: 'bob' }])
        assert.equal(docCalls[0]?.docId, '27706427925724183')
        assert.equal((docCalls[0]?.options as Record<string, unknown>).includeFbDtsg, true)
    })

    it('DiscoveryCoordinator.mediaSearchTopGql flattens TopSerpQuery media', async () => {
        const { api, calls } = makeApi({
            data: {
                xdt_fbsearch__top_serp_graphql: {
                    edges: [
                        {
                            node: {
                                __typename: 'XDTTopSerpMediaGridUnit',
                                items: [
                                    {
                                        __typename: 'XDTMediaDict',
                                        pk: '111',
                                        id: '111_222',
                                        user: { pk: '222', username: 'u' },
                                        usertags: {
                                            in: [
                                                { user_id: '1', position: [0.1, 0.2] },
                                                { user_id: '2', position: 'bad' }
                                            ]
                                        }
                                    }
                                ]
                            }
                        }
                    ]
                }
            }
        })
        const coordinator = new DiscoveryCoordinator({ api: api as never, session: makeSession() })

        const media = await coordinator.mediaSearchTopGql('cat')

        assert.equal(media.length, 1)
        assert.equal(media[0]?.pk, '111')
        assert.equal((media[0]?.user as Record<string, unknown>).id, '222')
        assert.equal(((media[0]?.usertags as Record<string, unknown>).in as unknown[]).length, 1)
        assert.equal(calls[0]?.endpoint, 'graphql/query')
        assert.equal(
            (calls[0]?.options.headers as Record<string, unknown>)['X-Root-Field-Name'],
            'xdt_fbsearch__top_serp_graphql'
        )
    })

    it('StoriesCoordinator.userStoriesWeb reads reels media items', async () => {
        const publicApi = {
            docIdGraphqlRequest: async () => ({
                xdt_api__v1__feed__reels_media: {
                    reels_media: [{ items: [{ pk: '1' }, { pk: '2' }] }]
                }
            })
        }
        const coordinator = new StoriesCoordinator({
            api: {} as never,
            session: makeSession(),
            context: {} as never,
            publicApi: publicApi as never
        })

        const stories = await coordinator.userStoriesWeb('42', 1)

        assert.deepEqual(stories, [{ pk: '1' }])
    })

    it('NotificationsCoordinator.set posts setting', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new NotificationsCoordinator({
            api: api as never,
            session: makeSession()
        })

        const result = await coordinator.set('likes', 'off')

        assert.equal(result, true)
        assert.equal(calls[0]?.endpoint, 'notifications/change_notification_settings/')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.content_type, 'likes')
        assert.equal(data.setting_value, 'off')
    })

    it('InsightsCoordinator.account posts signed graphql and unwraps the node', async () => {
        const business = { activity: { reach: 10 } }
        const { api, calls } = makeApi({
            data: { shadow_instagram_user: { business_manager: business } }
        })
        const coordinator = new InsightsCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.account()

        assert.deepEqual(result, business)
        assert.equal(calls[0]?.endpoint, 'ads/graphql/')
        assert.equal(calls[0]?.options.method, 'POST')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.surface, 'account')
        assert.equal(data.doc_id, '2449243051851783')
        assert.notEqual(calls[0]?.options.signed, false)
        const queryParams = JSON.parse(String(data.query_params)) as Record<string, unknown>
        assert.deepEqual(queryParams.query_params, { access_token: '', id: '42' })
        assert.equal(queryParams.activityTab, true)
    })
    it('UsersCoordinator exposes friendship, bulk notifications and follow batches', async () => {
        const calls: RecordedCall[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string, options: Record<string, unknown> = {}) => {
                calls.push({ endpoint, options })
                if (endpoint === 'friendships/show_many/') {
                    return { status: 'ok', friendship_statuses: { '2': { following: true } } }
                }
                return { status: 'ok', user: { pk: 1 } }
            }
        }
        const coordinator = new UsersCoordinator({ api: api as never, session: makeSession() })

        assert.deepEqual(await coordinator.friendship(1), { status: 'ok', user: { pk: 1 } })
        assert.deepEqual(await coordinator.friendships([2, 3]), [{ user_id: '2', following: true }])
        assert.equal(await coordinator.enablePostsNotifications(2), true)
        assert.equal(await coordinator.disablePostsNotifications(2), true)
        assert.equal(await coordinator.enableVideosNotifications(3), true)
        assert.equal(await coordinator.enableReelsNotifications(4), true)
        assert.equal(await coordinator.enableStoriesNotifications(5), true)
        assert.deepEqual(await coordinator.approveRequests([6]), { '6': true })
        assert.deepEqual(await coordinator.declineRequests([7]), { '7': true })

        const endpoints = calls.map((call) => call.endpoint)
        assert.ok(endpoints.includes('friendships/show/1/'))
        assert.ok(endpoints.includes('friendships/show_many/'))
        assert.ok(endpoints.includes('friendships/favorite/2/'))
        assert.ok(endpoints.includes('friendships/unfavorite/2/'))
        assert.ok(endpoints.includes('friendships/favorite_for_igtv/3/'))
        assert.ok(endpoints.includes('friendships/favorite_for_clips/4/'))
        assert.ok(endpoints.includes('friendships/favorite_for_stories/5/'))
        assert.ok(endpoints.includes('friendships/approve/6/'))
        assert.ok(endpoints.includes('friendships/ignore/7/'))
        const many = calls.find((call) => call.endpoint === 'friendships/show_many/')
        assert.equal((many?.options.data as Record<string, unknown>).user_ids, '2,3')
    })

    it('DiscoveryCoordinator improves music, track, location and hashtag helpers', async () => {
        const calls: RecordedCall[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string, options: Record<string, unknown> = {}) => {
                calls.push({ endpoint, options })
                if (endpoint === 'locations/9/location_info/') {
                    return {
                        status: 'ok',
                        location: {
                            pk: 9,
                            name: 'Place',
                            lat: 1,
                            lng: 2,
                            external_id: 123,
                            external_id_source: 'facebook_places'
                        }
                    }
                }
                if (endpoint === 'locations/search/') return { venues: [{ pk: 9, name: 'Place' }] }
                if (endpoint === 'guides/location/9/') return { guides: [{ id: 'g1' }] }
                if (endpoint === 'tags/travel/sections/') return { sections: [{ medias: [] }] }
                if (endpoint === 'music/search_v2/') return { items: [{ id: 'track' }] }
                return { status: 'ok', track: { pk: 'track' } }
            }
        }
        const coordinator = new DiscoveryCoordinator({ api: api as never, session: makeSession() })

        const completed = await coordinator.locationComplete({ pk: 9 })
        assert.equal(completed.lat, 1)
        assert.equal(completed.external_id, 123)
        assert.equal(await coordinator.locationStoryStickerId({ external_id: 123 }), '123')
        assert.deepEqual(await coordinator.locationGuides(9), [{ id: 'g1' }])
        await coordinator.locationMediasTop(9, 1)
        await coordinator.locationMediasRecent(9, 1)
        await coordinator.hashtagMediasTop('travel', 1)
        await coordinator.hashtagMediasRecent('travel', 1)
        await coordinator.hashtagMediasReels('travel', 1)
        await coordinator.musicTrending()
        await coordinator.musicTopTrends()
        assert.deepEqual(await coordinator.musicSearch('q'), [{ id: 'track' }])
        await coordinator.musicInFeedAudioBrowser('browse-1')
        await coordinator.musicClipsAudioBrowser()
        await coordinator.musicKeywordSearch('q', { searchSessionId: 'search-1' })
        await coordinator.trackInfoByCanonicalId('canonical-1')
        await coordinator.trackInfoById('track-1')
        await coordinator.trackStreamInfoById('track-1')

        const endpoints = calls.map((call) => call.endpoint)
        assert.ok(endpoints.includes('music/trending/'))
        assert.ok(endpoints.includes('music/top_trends/'))
        assert.ok(endpoints.includes('music/search_v2/'))
        assert.ok(endpoints.includes('music/music_in_feed_audio_browser/'))
        assert.ok(endpoints.includes('music/clips_audio_browser/'))
        assert.ok(endpoints.includes('music/keyword_search/'))
        assert.ok(endpoints.includes('clips/music/'))
        assert.ok(endpoints.includes('clips/stream_clips_pivot_page/'))
        const trending = calls.find((call) => call.endpoint === 'music/trending/')
        assert.equal(trending?.options.method, 'POST')
        assert.equal(trending?.options.signed, false)
        const track = calls.find((call) => call.endpoint === 'clips/music/')
        assert.equal(
            (track?.options.data as Record<string, unknown>).music_canonical_id,
            'canonical-1'
        )
    })

    it('CommentsCoordinator fetches comment infos and stream comments', async () => {
        const calls: RecordedCall[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string, options: Record<string, unknown> = {}) => {
                calls.push({ endpoint, options })
                if (endpoint === 'media/555/stream_comments/') {
                    return {
                        stream_rows: [{ comments: [{ pk: 1 }, { pk: 2 }] }],
                        next_min_id: 'min',
                        next_max_id: 'max'
                    }
                }
                return { status: 'ok' }
            }
        }
        const coordinator = new CommentsCoordinator({ api: api as never, session: makeSession() })

        assert.deepEqual(await coordinator.commentInfos([555, 666]), { status: 'ok' })
        const streamed = await coordinator.streamComments(555, { amount: 1 })
        assert.deepEqual(streamed, { comments: [{ pk: 1 }], minId: 'min', maxId: 'max' })
        assert.equal(calls[0]?.endpoint, 'media/comment_infos/')
        assert.equal((calls[0]?.options.params as Record<string, unknown>).media_ids, '555,666')
        assert.equal(calls[1]?.endpoint, 'media/555/stream_comments/')
    })

    it('PostsCoordinator uses metadata fallback, media notes and share codes', async () => {
        const calls: RecordedCall[] = []
        const api = {
            headers: () => ({}),
            request: async (endpoint: string, options: Record<string, unknown> = {}) => {
                calls.push({ endpoint, options })
                if (endpoint === 'media/987/info/') return { status: 'ok', items: [] }
                if (endpoint === 'discover/media_metadata/') {
                    return { media_or_ad: { pk: 987, code: 'abc' } }
                }
                return { status: 'ok' }
            }
        }
        const coordinator = new PostsCoordinator({ api: api as never, session: makeSession() })

        assert.deepEqual(await coordinator.info('987_42'), { pk: 987, code: 'abc' })
        await coordinator.createNote('987_42', 'note')
        assert.equal(await coordinator.deleteNote('note-1'), true)
        const code = Buffer.from('1\x1d12345').toString('base64')
        assert.deepEqual(coordinator.shareInfo(code), { type: '1', pk: '12345' })
        assert.deepEqual(coordinator.shareInfoByUrl(`https://www.instagram.com/share/${code}`), {
            type: '1',
            pk: '12345'
        })
        assert.deepEqual(await coordinator.infoV2('987_42'), { pk: 987, code: 'abc' })
        const note = calls.find((call) => call.endpoint === 'media/create_note/v2/')
        assert.equal((note?.options.data as Record<string, unknown>).media_id, '987')
        assert.equal(note?.options.signed, false)
    })

    it('PostsCoordinator.shareInfo accepts base64url share codes', () => {
        const coordinator = new PostsCoordinator({ api: {} as never, session: makeSession() })
        const padded = Buffer.from('1\x1d12345').toString('base64')
        const unpadded = padded.replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_')
        assert.deepEqual(coordinator.shareInfo(unpadded), { type: '1', pk: '12345' })
    })

    it('UsersCoordinator.streamByUsername rejects empty username', async () => {
        const coordinator = new UsersCoordinator({
            api: makeApi().api as never,
            session: makeSession()
        })
        await assert.rejects(() => coordinator.streamByUsername('  @  '), /username is required/)
    })

    it('NotesCoordinator filters notes by username', () => {
        const coordinator = new NotesCoordinator({ api: {} as never, session: makeSession() })
        const notes = [
            { text: 'a', user: { username: 'alice' } },
            { text: 'b', user: { username: 'bob' } }
        ]
        assert.deepEqual(coordinator.byUser(notes, '@ALICE'), [notes[0]])
        assert.equal(coordinator.textByUser(notes, 'bob'), 'b')
    })
})
