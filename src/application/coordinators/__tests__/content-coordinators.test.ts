import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IG_DEFAULT_DEVICE } from '../../../infrastructure/config/constants.js'
import type { SessionData } from '../../../domain/types/session.js'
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
} from '../content-coordinators.js'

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

    it('CommentsCoordinator.add posts comment text', async () => {
        const { api, calls } = makeApi({ comment: { pk: 1 }, status: 'ok' })
        const coordinator = new CommentsCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.add(555, 'hello')

        assert.equal(result.status, 'ok')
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
        const { api, calls } = makeApi({ note: { id: 'n1' }, status: 'ok' })
        const coordinator = new NotesCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.create('hi', 0)

        assert.equal(result.status, 'ok')
        assert.equal(calls[0]?.endpoint, 'notes/create_note/')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.text, 'hi')
        assert.equal(data.audience, 0)
        assert.equal(data._uuid, 'uuid-1')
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
        const graphql = calls.find((call) => call.endpoint === 'graphql')
        assert.ok(graphql)
        assert.equal(graphql.options.url, 'https://i.instagram.com/api/graphql')
        assert.equal(graphql.options.signed, false)
        const headers = graphql.options.headers as Record<string, string>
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

    it('StoriesCoordinator.like posts story like', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new StoriesCoordinator({ api: api as never, session: makeSession() })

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

    it('InsightsCoordinator.account posts graphql request', async () => {
        const { api, calls } = makeApi({ data: { user: {} } })
        const coordinator = new InsightsCoordinator({ api: api as never, session: makeSession() })

        const result = await coordinator.account()

        assert.deepEqual(result, { data: { user: {} } })
        assert.equal(calls[0]?.endpoint, 'ads/graphql/')
        assert.equal(calls[0]?.options.method, 'POST')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.surface, 'account')
        assert.equal(calls[0]?.options.signed, false)
    })
})
