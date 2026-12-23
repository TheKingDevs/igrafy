import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, it } from 'node:test'
import type { SessionData } from '@domain/types/session.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import { CommentsCoordinator } from '@application/coordinators/content-comments.js'
import { FundraiserCoordinator } from '@application/coordinators/content-fundraiser.js'
import { HighlightsCoordinator } from '@application/coordinators/content-highlights.js'
import { InsightsCoordinator } from '@application/coordinators/content-insights.js'
import { PostsCoordinator } from '@application/coordinators/content-posts.js'
import { StoriesCoordinator } from '@application/coordinators/content-stories.js'
import { UsersCoordinator } from '@application/coordinators/content-users.js'
import { MediaExtrasCoordinator } from '@application/coordinators/media-extras-coordinator.js'
import { RelationshipsCoordinator } from '@application/coordinators/relationships-coordinator.js'
import {
    clipMusicExtraData,
    storyMusicExtraData
} from '@application/coordinators/music-extra-data.js'

type JsonRecord = Record<string, unknown>

interface Call {
    readonly endpoint: string
    readonly options: JsonRecord
}

const makeSession = (overrides: JsonRecord = {}): SessionData =>
    ({
        version: 1,
        cookies: { sessionid: 'saved-1', csrftoken: 'csrf-1' },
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
        },
        ...overrides
    }) as SessionData

const makeApi = (handler: (endpoint: string, options: JsonRecord) => JsonRecord) => {
    const calls: Call[] = []
    const api = {
        headers: () => ({}),
        request: async (endpoint: string, options: JsonRecord = {}) => {
            calls.push({ endpoint, options })
            return handler(endpoint, options)
        }
    }
    return { api: api as never, calls }
}

const makePublicApi = (handler: (docId: string, variables: JsonRecord) => JsonRecord) => {
    const calls: Array<{ docId: string; variables: JsonRecord; options: JsonRecord }> = []
    const publicApi = {
        docIdGraphqlRequest: async (
            docId: string,
            variables: JsonRecord,
            options: JsonRecord = {}
        ) => {
            calls.push({ docId, variables, options })
            return handler(docId, variables)
        }
    }
    return { publicApi: publicApi as never, calls }
}

const paramsOf = (call: Call | undefined): JsonRecord => call?.options.params as JsonRecord
const dataOf = (call: Call | undefined): JsonRecord => call?.options.data as JsonRecord

describe('user variants', () => {
    it('info variants hit their own routes and unwrap the user', async () => {
        const { api, calls } = makeApi((endpoint) => {
            if (endpoint === 'users/web_profile_info/') {
                return { data: { user: { pk: 7, username: 'ana' } } }
            }
            return { status: 'ok', user: { pk: 7, username: 'ana' } }
        })
        const { publicApi, calls: docCalls } = makePublicApi((docId) => {
            if (docId === '26347858941511777') {
                return {
                    xdt_api__v1__fbsearch__non_profiled_serp: {
                        users: [{ pk: 7, username: 'Ana' }]
                    }
                }
            }
            return { user: { pk: 7, username: 'ana' } }
        })
        const users = new UsersCoordinator({ api, session: makeSession(), publicApi })
        assert.equal((await users.infoV1(7)).username, 'ana')
        assert.equal(paramsOf(calls[0]).entry_point, 'self_profile')
        assert.equal((await users.infoByUsernameV1('@Ana')).pk, 7)
        assert.equal(calls[1]?.endpoint, 'users/ana/usernameinfo/')
        assert.deepEqual(await users.webProfileInfoV1('ana'), {
            user: { pk: 7, username: 'ana' }
        })
        assert.equal((await users.infoByUsernameGql('ana')).pk, 7)
        assert.match(String(calls[3]?.options.url), /api\/v1\/users\/web_profile_info/)
        assert.equal((await users.infoGql(7)).username, 'ana')
        assert.equal((await users.webProfileInfoGql(7)).pk, 7)
        assert.equal((await users.infoByUsernameV2Gql('ana')).pk, 7)
        assert.equal(await users.idFromUsername('ana'), '7')
        assert.equal(await users.usernameFromUserId(7), 'ana')
        assert.equal(await users.usernameFromUserIdGql(7), 'ana')
        assert.deepEqual(
            docCalls.map((call) => call.docId),
            [
                '28036671149327607',
                '28036671149327607',
                '26347858941511777',
                '28036671149327607',
                '28036671149327607'
            ]
        )
    })

    it('web profile variants go through the web transport when available', async () => {
        const { api, calls } = makeApi(() => ({ status: 'ok' }))
        const webCalls: string[] = []
        let bootstraps = 0
        const publicApi = {
            docIdGraphqlRequest: async () => ({}),
            ensureWebSession: async () => {
                bootstraps += 1
                return true
            },
            request: async (url: string) => {
                webCalls.push(url)
                return { data: { user: { pk: 7, username: 'ana' } } }
            }
        }
        const users = new UsersCoordinator({
            api,
            session: makeSession(),
            publicApi: publicApi as never
        })

        assert.deepEqual(await users.webProfileInfoV1('ana'), {
            user: { pk: 7, username: 'ana' }
        })
        assert.equal((await users.infoByUsernameGql('ana')).pk, 7)
        assert.equal(bootstraps, 2)
        assert.equal(webCalls.length, 2)
        assert.match(
            webCalls[0] ?? '',
            /^https:\/\/www\.instagram\.com\/api\/v1\/users\/web_profile_info\//
        )
        assert.equal(calls.length, 0)
    })

    it('about, friendship, guides, suggested and related variants', async () => {
        const { api, calls } = makeApi((endpoint, options) => {
            if (endpoint.startsWith('bloks/apps/com.instagram.interactions.about_this_account')) {
                return { status: 'ok', about: true }
            }
            if (endpoint === 'friendships/show/7/') return { status: 'ok', following: true }
            if (endpoint === 'friendships/show_many/') {
                return { friendship_statuses: { '7': { following: true } } }
            }
            if (endpoint === 'guides/user/7/') return { guides: [{ id: 'g1' }] }
            if (endpoint === 'discover/chaining/') return { users: [{ pk: 8 }] }
            if (endpoint === 'discover/fetch_suggestion_details/')
                return { users: [{ pk: 8, full: true }] }
            if (endpoint === 'graphql/query') {
                assert.equal(
                    paramsOf({ endpoint, options }).query_hash,
                    'ad99dd9d3646cc3c0dda65debcd266a7'
                )
                return {
                    status: 'ok',
                    data: { user: { edge_chaining: { edges: [{ node: { pk: 9 } }] } } }
                }
            }
            throw new Error(`unexpected ${endpoint}`)
        })
        const users = new UsersCoordinator({ api, session: makeSession() })
        assert.equal((await users.aboutV1(7)).about, true)
        assert.equal(dataOf(calls[0]).target_user_id, '7')
        assert.deepEqual(await users.friendshipV1(7), {
            user_id: '7',
            status: 'ok',
            following: true
        })
        assert.deepEqual(await users.friendshipsV1([7]), [{ user_id: '7', following: true }])
        assert.deepEqual(await users.guidesV1(7), [{ id: 'g1' }])
        assert.deepEqual(await users.suggestedProfiles(7), { users: [{ pk: 8 }] })
        assert.deepEqual(await users.suggestedProfiles(7, true), {
            users: [{ pk: 8, full: true }]
        })
        assert.deepEqual(await users.relatedProfilesGql(7), [{ pk: 9 }])
    })

    it('stream flat merges stream rows by id and username', async () => {
        const { api, calls } = makeApi((endpoint) => {
            assert.match(endpoint, /info_stream\/|usernameinfo_stream\//)
            return {
                stream_rows: [
                    { user: { pk_id: 7, username: 'ana' } },
                    { user: { follower_count: 10 } }
                ]
            }
        })
        const users = new UsersCoordinator({ api, session: makeSession() })
        assert.deepEqual(await users.streamByIdFlat(7), {
            pk_id: 7,
            username: 'ana',
            follower_count: 10,
            pk: 7
        })
        assert.deepEqual(await users.streamByUsernameFlat('ana'), {
            pk_id: 7,
            username: 'ana',
            follower_count: 10,
            pk: 7
        })
        assert.equal(calls[0]?.endpoint, 'users/7/info_stream/')
        assert.equal(calls[1]?.endpoint, 'users/ana/usernameinfo_stream/')
        await users.streamByIdV1(7)
        await users.streamByUsernameV1('ana')
        assert.equal(calls.length, 4)
    })

    it('followers/following v1 chunks dedupe and expose cursors', async () => {
        let page = 0
        const { api, calls } = makeApi(() => {
            page += 1
            if (page === 1) return { users: [{ pk: 1 }, { pk: 2 }], next_max_id: 'next-1' }
            return { users: [{ pk: 2 }, { pk: 3 }] }
        })
        const users = new UsersCoordinator({ api, session: makeSession() })
        // A chunk is one page only; the cursor continues it.
        const chunk = await users.followersV1Chunk(7, 0)
        assert.deepEqual(
            chunk.items.map((user) => user.pk),
            [1, 2]
        )
        assert.equal(chunk.nextMaxId, 'next-1')
        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'friendships/7/followers/')
        assert.equal(paramsOf(calls[0]).count, 200)
        const second = await users.followersV1Chunk(7, 0, chunk.nextMaxId)
        assert.deepEqual(
            second.items.map((user) => user.pk),
            [2, 3]
        )
        assert.equal(paramsOf(calls[1]).max_id, 'next-1')
        // The drained variant follows cursors and deduplicates.
        page = 0
        const drained = await users.followersV1(7, 0)
        assert.deepEqual(
            drained.map((user) => user.pk),
            [1, 2, 3]
        )

        page = 0
        const following = await users.followingV1(7, 2)
        assert.deepEqual(
            following.map((user) => user.pk),
            [1, 2]
        )

        const requests = await users.followRequestsChunk(0)
        assert.ok(requests.items.length > 0)
        assert.equal(calls.at(-1)?.endpoint, 'friendships/pending/')
    })

    it('followers/following gql chunks parse edges and cursors', async () => {
        const { api, calls } = makeApi((_endpoint, options) => {
            const variables = JSON.parse(
                String(paramsOf({ endpoint: '', options }).variables)
            ) as JsonRecord
            const edge = variables.first === 12 ? 'edge_followed_by' : 'edge_follow'
            return {
                status: 'ok',
                data: {
                    user: {
                        [edge]: {
                            edges: [{ node: { pk: 1 } }],
                            page_info: { has_next_page: false, end_cursor: null }
                        }
                    }
                }
            }
        })
        const users = new UsersCoordinator({ api, session: makeSession() })
        const followers = await users.followersGqlChunk(7)
        assert.deepEqual(followers.items, [{ pk: 1 }])
        assert.equal(followers.nextMaxId, undefined)
        assert.deepEqual(await users.followersGql(7), [{ pk: 1 }])
        assert.deepEqual(await users.followingGql(7), [{ pk: 1 }])
        const hashes = calls.map((call) => paramsOf(call).query_hash)
        assert.deepEqual(hashes, [
            '37479f2b8209594dde7facb0d904896a',
            '37479f2b8209594dde7facb0d904896a',
            '58712303d941c6855d4e888c5f0cd22f'
        ])
        const followingChunk = await users.followingGqlChunk(7, 0, 'cursor-1')
        assert.deepEqual(followingChunk.items, [{ pk: 1 }])
    })

    it('relationships search, stream item, featured and private gql variants', async () => {
        const { api, calls } = makeApi((endpoint, options) => {
            if (endpoint === 'graphql/query') {
                const variables = JSON.parse(
                    String(dataOf({ endpoint, options }).variables)
                ) as JsonRecord
                const root = String((options.headers as JsonRecord)['X-Root-Field-Name'])
                return {
                    data: {
                        [root]: {
                            users: [{ pk: 1 }],
                            next_max_id: variables.max_id ? null : 'next-1'
                        }
                    }
                }
            }
            if (endpoint.includes('/followers/') || endpoint.includes('/following/')) {
                return { users: [{ pk: 5 }] }
            }
            return { status: 'ok', featured: true }
        })
        const relationships = new RelationshipsCoordinator({ api, session: makeSession() })
        assert.deepEqual(await relationships.searchFollowersV1(7, 'ana'), [{ pk: 5 }])
        assert.equal(paramsOf(calls[0]).query, 'ana')
        assert.deepEqual(await relationships.searchFollowingV1(7, 'ana'), [{ pk: 5 }])
        await relationships.feedUserStreamItem(99, true)
        assert.equal(calls[2]?.endpoint, 'feed/user_stream/99/')
        assert.equal(dataOf(calls[2]).is_pull_to_refresh, 'true')
        assert.equal((await relationships.featuredAccountsV1(7)).featured, true)
        assert.equal(paramsOf(calls[3]).target_user_id, '7')
        const chunk = await relationships.followersPrivateGqlChunk(7)
        assert.deepEqual(chunk.items, [{ pk: 1 }])
        assert.equal(chunk.nextMaxId, 'next-1')
        assert.deepEqual(await relationships.followersPrivateGql(7), [{ pk: 1 }])
        assert.deepEqual(await relationships.followingPrivateGql(7, 1), [{ pk: 1 }])
        const followingChunk = await relationships.followingPrivateGqlChunk(7, 0, 'next-1')
        assert.equal(followingChunk.nextMaxId, undefined)
    })
})

describe('media variants', () => {
    it('mediaPk, infoV1 and infoGql', async () => {
        const { api, calls } = makeApi(() => ({ items: [{ pk: 123, media_type: 1 }] }))
        const { publicApi, calls: docCalls } = makePublicApi(() => ({
            xdt_shortcode_media: { id: '123', user: { id: 7 }, shortcode: 'abc' }
        }))
        const posts = new PostsCoordinator({ api, session: makeSession(), publicApi })
        assert.equal(posts.mediaPk('123_7'), '123')
        assert.throws(() => posts.mediaPk(''), /mediaId is required/)
        assert.deepEqual(await posts.infoV1('123_7'), { pk: 123, media_type: 1 })
        assert.equal(calls[0]?.endpoint, 'media/123/info/')
        const gql = await posts.infoGql(123)
        assert.equal(gql.pk, '123')
        assert.equal(gql.id, '123_7')
        assert.equal(docCalls[0]?.docId, '27830990013244856')
        assert.equal(docCalls[0]?.options.friendlyName, 'PolarisPostRootQuery')
    })

    it('archive, user medias/videos/clips/usertag paginated variants', async () => {
        const { api, calls } = makeApi((endpoint, options) => {
            if (endpoint === 'feed/only_me_feed/') {
                return paramsOf({ endpoint, options }).max_id
                    ? { items: [{ media: { pk: 2 } }] }
                    : { items: [{ media: { pk: 1 } }], max_id: 'arch-2' }
            }
            if (endpoint === 'feed/user/7/') {
                return paramsOf({ endpoint, options }).max_id
                    ? { items: [{ pk: 2 }] }
                    : { items: [{ pk: 1 }], next_max_id: 'feed-2' }
            }
            if (endpoint === 'igtv/channel/') {
                assert.equal(paramsOf({ endpoint, options }).id, 'uservideo_7')
                return { items: [{ pk: 3, media_type: 2 }] }
            }
            if (endpoint === 'clips/user/') {
                return { items: [{ media: { pk: 4 } }], paging_info: { max_id: 'clip-2' } }
            }
            if (endpoint === 'usertags/7/feed/') return { items: [{ pk: 5 }], next_max_id: 'tag-2' }
            throw new Error(`unexpected ${endpoint}`)
        })
        const posts = new PostsCoordinator({ api, session: makeSession() })
        const archive = await posts.archiveMediasPaginatedV1(0, '')
        assert.deepEqual(archive.items, [{ pk: 1 }])
        assert.equal(archive.nextMaxId, 'arch-2')
        assert.deepEqual(
            (await posts.archiveMediasV1()).map((item) => item.pk),
            [1, 2]
        )
        const medias = await posts.userMediasPaginatedV1(7, 33, '')
        assert.equal(medias.nextMaxId, 'feed-2')
        assert.deepEqual((await posts.userMediasChunkV1(7, 'feed-2')).items, [{ pk: 2 }])
        assert.deepEqual(
            (await posts.userMediasV1(7)).map((item) => item.pk),
            [1, 2]
        )
        assert.deepEqual(await posts.userVideosPaginatedV1(7), {
            items: [{ pk: 3, media_type: 2 }],
            nextMaxId: undefined
        })
        assert.deepEqual((await posts.userVideosChunkV1(7)).items, [{ pk: 3, media_type: 2 }])
        assert.deepEqual(
            (await posts.userVideosV1(7)).map((item) => item.pk),
            [3]
        )
        const clips = await posts.userClipsPaginatedV1(7)
        assert.deepEqual(clips.items, [{ pk: 4 }])
        assert.equal(clips.nextMaxId, 'clip-2')
        assert.equal(dataOf(calls.find((call) => call.endpoint === 'clips/user/')).page_size, 50)
        assert.deepEqual((await posts.userClipsChunkV1(7, 'clip-2')).items, [{ pk: 4 }])
        const tag = await posts.usertagMediasPaginatedV1(7)
        assert.equal(tag.nextMaxId, 'tag-2')
        assert.deepEqual((await posts.usertagMediasV1Chunk(7, 'tag-2')).items, [{ pk: 5 }])
        assert.deepEqual(
            (await posts.usertagMediasV1(7, 1)).map((item) => item.pk),
            [5]
        )
    })

    it('user medias gql chunk routes app/public with prefixed cursors', async () => {
        const { api } = makeApi((endpoint, options) => {
            if (endpoint === 'feed/user/7/') {
                return { items: [{ pk: 10 }], next_max_id: 'feed-2' }
            }
            if (
                endpoint === 'graphql/query' &&
                options.url === 'https://i.instagram.com/graphql/query'
            ) {
                return {
                    data: {
                        timeline: {
                            profile_grid_items: [{ media: { id: '10', user: { id: 7 } } }],
                            more_available: true,
                            next_max_id: 'app-2'
                        }
                    }
                }
            }
            return {
                status: 'ok',
                data: {
                    user: {
                        edge_owner_to_timeline_media: {
                            edges: [{ node: { id: '11' } }],
                            page_info: { has_next_page: true, end_cursor: 'pub-2' }
                        }
                    }
                }
            }
        })
        const posts = new PostsCoordinator({ api, session: makeSession() })
        const chunk = await posts.userMediasChunkGql(7)
        assert.equal(chunk.items[0]?.id, '10_7')
        assert.equal(chunk.nextMaxId, 'app:app-2')
        const paginated = await posts.userMediasPaginated(7)
        assert.equal(paginated.nextMaxId, 'v1:feed-2')
        const anonymous = new PostsCoordinator({
            api,
            session: makeSession({ userId: undefined, cookies: {} })
        })
        // App route still answers first for the anonymous session in this fake.
        assert.equal((await anonymous.userMediasPaginatedGql(7)).nextMaxId, 'app:app-2')
        assert.deepEqual(
            (await posts.userMediasGql(7, 1)).map((item) => item.pk),
            ['10']
        )
        const routed = await posts.userMediasChunk(7, 'gql:app:app-2')
        assert.equal(routed.nextMaxId, 'gql:app:app-2')
    })

    it('usertag gql and paginated routing', async () => {
        const { api } = makeApi((endpoint) => {
            if (endpoint === 'graphql/query') {
                return {
                    status: 'ok',
                    data: {
                        user: {
                            edge_user_to_photos_of_you: {
                                edges: [{ node: { id: '20' } }],
                                page_info: { has_next_page: false, end_cursor: null }
                            }
                        }
                    }
                }
            }
            return { items: [{ pk: 5 }] }
        })
        const posts = new PostsCoordinator({ api, session: makeSession() })
        assert.deepEqual(await posts.usertagMediasPaginatedGql(7), {
            items: [{ id: '20' }],
            nextMaxId: undefined
        })
        assert.deepEqual(await posts.usertagMediasGql(7), [{ id: '20' }])
        assert.deepEqual((await posts.usertagMediasPaginated(7)).items, [{ pk: 5 }])
    })

    it('media likers gql chunk', async () => {
        const { api } = makeApi(() => ({ status: 'ok' }))
        const { publicApi, calls } = makePublicApi(() => ({
            xdt_api__v1__likes__media_id__likers: { users: [{ pk: 1 }] }
        }))
        const posts = new PostsCoordinator({ api, session: makeSession(), publicApi })
        assert.deepEqual(await posts.likersGqlChunk(123), { items: [{ pk: 1 }] })
        assert.deepEqual(await posts.likersGql(123, 1), [{ pk: 1 }])
        assert.equal(calls[0]?.docId, '24452425501069647')
        assert.deepEqual(calls[0]?.variables, { id: '123' })
    })
})

describe('comment variants', () => {
    it('private chunk, v1, stream chunk and replies chunk', async () => {
        const { api, calls } = makeApi((endpoint, options) => {
            if (endpoint === 'media/55/comments/') {
                const params = paramsOf({ endpoint, options })
                if (params.can_support_threading) {
                    return { comments: [{ pk: 1 }], next_min_id: 'min-2', next_max_id: 'max-2' }
                }
                return params.min_id
                    ? { comments: [{ pk: 2 }], has_more_headload_comments: false }
                    : {
                          comments: [{ pk: 1 }],
                          has_more_headload_comments: true,
                          next_min_id: 'min-2'
                      }
            }
            if (endpoint === 'media/55/stream_comments/') {
                return {
                    stream_rows: [{ comments: [{ pk: 3 }] }],
                    next_min_id: 'smin',
                    next_max_id: 'smax'
                }
            }
            if (endpoint === 'media/55/comments/9/inline_child_comments/') {
                return { child_comments: [{ pk: 4 }], next_min_child_cursor: 'child-2' }
            }
            throw new Error(`unexpected ${endpoint}`)
        })
        const comments = new CommentsCoordinator({ api, session: makeSession() })
        const chunk = await comments.listChunk(55, 20)
        assert.deepEqual(
            chunk.items.map((item) => item.pk),
            [1]
        )
        assert.equal(chunk.nextMaxId, 'min-2')
        const v1 = await comments.listV1Chunk(55)
        assert.equal(v1.minId, 'min-2')
        assert.equal(v1.maxId, 'max-2')
        assert.deepEqual(
            (await comments.listV1(55, 1)).map((item) => item.pk),
            [1]
        )
        const stream = await comments.streamCommentsV1Chunk(55)
        assert.deepEqual(stream, { items: [{ pk: 3 }], minId: 'smin', maxId: 'smax' })
        const replies = await comments.repliesChunk(55, 9)
        assert.deepEqual(replies.items, [{ pk: 4 }])
        assert.equal(replies.nextMaxId, 'child-2')
        assert.ok(calls.length >= 5)
    })

    it('graphql comments, threaded, public code and fallback list', async () => {
        const { api } = makeApi(() => ({ status: 'ok' }))
        const { publicApi, calls } = makePublicApi((docId) => {
            if (docId === '7171917939589632') {
                return {
                    xdt_api__v1__media__comments: {
                        edges: [{ node: { pk: 2 } }],
                        page_info: { has_next_page: false, end_cursor: null }
                    }
                }
            }
            return {
                xdt_api__v1__media__comments: {
                    edges: [{ node: { pk: 1 } }],
                    page_info: { has_next_page: true, end_cursor: 'c2' }
                }
            }
        })
        const comments = new CommentsCoordinator({ api, session: makeSession(), publicApi })
        const chunk = await comments.listGqlChunk(55)
        assert.deepEqual(chunk.items, [{ pk: 1 }])
        assert.equal(chunk.nextMaxId, 'c2')
        assert.equal(calls[0]?.docId, '6974885689225067')
        assert.deepEqual(
            (await comments.listGql(55, 1)).map((item) => item.pk),
            [1]
        )
        const code = comments.listPublicGqlChunk('B0xampleCod')
        assert.ok(code instanceof Promise)
        await code
        assert.deepEqual(
            (await comments.listPublicGql('B0xampleCod', 1)).map((item) => item.pk),
            [1]
        )
        assert.deepEqual((await comments.threadedGqlChunk(55, 9)).items, [{ pk: 2 }])
        assert.deepEqual(
            (await comments.threadedGql(55, 9)).map((item) => item.pk),
            [2]
        )
        assert.deepEqual(
            (await comments.listAll(55, 1)).map((item) => item.pk),
            [1]
        )

        const fallback = new CommentsCoordinator({
            api: makeApi(() => ({ comments: [{ pk: 8 }] })).api,
            session: makeSession()
        })
        assert.deepEqual(
            (await fallback.listAll(55, 1)).map((item) => item.pk),
            [8]
        )
    })

    it('mediaComment payload, offensive v2 and comment likers variants', async () => {
        const { api, calls } = makeApi((endpoint, options) => {
            if (endpoint === 'media/55/comment/') return { comment: { pk: 100, text: 'oi' } }
            if (endpoint === 'media/comment/check_offensive_comment/')
                return { is_offensive: false }
            if (endpoint === 'media/9/comment_likers/') return { users: [{ pk: 1 }, { pk: 2 }] }
            if (endpoint === 'graphql/query') {
                assert.equal(
                    paramsOf({ endpoint, options }).query_hash,
                    '5f0b1f6281e72053cbc07909c8d154ae'
                )
                return {
                    status: 'ok',
                    data: {
                        comment: {
                            edge_liked_by: {
                                edges: [{ node: { pk: 3 } }],
                                page_info: { has_next_page: false, end_cursor: null }
                            }
                        }
                    }
                }
            }
            throw new Error(`unexpected ${endpoint}`)
        })
        const comments = new CommentsCoordinator({ api, session: makeSession() })
        assert.deepEqual(await comments.mediaComment(55, 'oi', 9), { pk: 100, text: 'oi' })
        const data = dataOf(calls[0])
        assert.equal(data.comment_text, 'oi')
        assert.equal(data.replied_to_comment_id, 9)
        assert.equal(data._uid, '42')
        assert.ok(typeof data.user_breadcrumb === 'string' && data.user_breadcrumb.includes('\n'))
        assert.equal(data.idempotence_token, data.comment_creation_key)
        assert.deepEqual(await comments.checkOffensiveV2(55, 'oi'), { is_offensive: false })
        assert.deepEqual(dataOf(calls[1]), {
            comment_text: 'oi',
            media_id: '55',
            _uuid: 'uuid-1'
        })
        assert.deepEqual(await comments.likersV1(9, 1), [{ pk: 1 }])
        assert.deepEqual((await comments.likersGqlChunk(9)).items, [{ pk: 3 }])
        assert.deepEqual(await comments.likersGql(9), [{ pk: 3 }])
    })
})

describe('story, highlight, insights and fundraiser variants', () => {
    const makeStories = (handler: (endpoint: string, options: JsonRecord) => JsonRecord) => {
        const { api, calls } = makeApi(handler)
        const stories = new StoriesCoordinator({
            api,
            session: makeSession(),
            context: { fetchImpl: fetch, timezoneOffset: -10800 } as never,
            publicApi: {
                docIdGraphqlRequest: async () => ({
                    xdt_api__v1__feed__reels_media: {
                        reels_media: [{ items: [{ pk: 1, user: { pk: 7, username: 'ana' } }] }]
                    }
                })
            } as never
        })
        return { stories, calls }
    }

    it('story info v1, user stories v1/gql and users stories gql', async () => {
        const { stories, calls } = makeStories((endpoint) => {
            if (endpoint === 'feed/user/7/story/') {
                return { reel: { items: [{ pk: 100, user: { pk: 7 } }, { pk: 101 }] } }
            }
            if (endpoint === 'media/100/info/') {
                return { items: [{ pk: 100, user: { pk: 7 } }] }
            }
            throw new Error(`unexpected ${endpoint}`)
        })
        assert.equal((await stories.infoV1('100_7')).pk, 100)
        assert.equal((await stories.infoV1(100)).pk, 100)
        assert.deepEqual(
            (await stories.userStoriesV1(7, 1)).map((item) => item.pk),
            [100]
        )
        assert.ok(
            String(paramsOf(calls[0]).supported_capabilities_new).includes('SUPPORTED_SDK_VERSIONS')
        )
        const users = await stories.usersStoriesGql([7])
        assert.equal(users[0]?.username, 'ana')
        assert.equal((users[0]?.stories as JsonRecord[]).length, 1)
        assert.deepEqual(
            (await stories.userStoriesGql(7)).map((item) => item.pk),
            [1]
        )
        assert.deepEqual(await stories.usersStoriesGql([]), [])
    })

    it('archive days/stories v1 and viewers/likers chunks', async () => {
        const { stories, calls } = makeStories((endpoint, options) => {
            if (endpoint === 'archive/reel/day_shells_paginated/') {
                return paramsOf({ endpoint, options }).max_id
                    ? { items: [{ id: 'day-2' }] }
                    : { items: [{ id: 'day-1' }], max_id: 'days-2' }
            }
            if (endpoint === 'feed/reels_media_stream/') {
                return { reels: [{ items: [{ pk: 1 }, { pk: 2 }] }] }
            }
            if (endpoint === 'media/100/list_reel_media_viewer/') {
                return {
                    viewers: [
                        { pk: 1, has_liked: true, user: { pk: 1, username: 'a' } },
                        { pk: 1, has_liked: true, user: { pk: 1, username: 'a' } },
                        { pk: 2, has_liked: false, user: { pk: 2, username: 'b' } }
                    ]
                }
            }
            throw new Error(`unexpected ${endpoint}`)
        })
        const page = await stories.archiveDaysPaginatedV1(0, '')
        assert.equal(page.nextMaxId, 'days-2')
        assert.deepEqual(
            (await stories.archiveDaysV1()).map((day) => day.id),
            ['day-1', 'day-2']
        )
        assert.deepEqual(
            (await stories.archiveStoriesV1()).map((item) => item.pk),
            [1, 2]
        )
        const streamCall = calls.find((call) => call.endpoint === 'feed/reels_media_stream/')
        assert.deepEqual(dataOf(streamCall).reel_ids, ['day-1', 'day-2'])
        assert.deepEqual(
            (await stories.viewersChunk(100)).items.map((item) => item.pk),
            [1, 2]
        )
        assert.deepEqual(await stories.likersChunk(100), {
            items: [{ pk: 1, username: 'a' }],
            nextMaxId: undefined
        })
    })

    it('highlight v1 variants, fundraiser v1 and insights feed all', async () => {
        const { api, calls } = makeApi((endpoint, options) => {
            if (endpoint === 'highlights/7/highlights_tray/')
                return { tray: [{ id: 'h1' }, { id: 'h2' }] }
            if (endpoint === 'feed/reels_media/') {
                assert.deepEqual(dataOf({ endpoint, options }).user_ids, ['highlight:9'])
                return { reels: { 'highlight:9': { id: 'highlight:9', items: [] } } }
            }
            if (endpoint.startsWith('fundraiser/')) return { status: 'ok', id: 5 }
            if (endpoint === 'ads/graphql/') {
                const data = dataOf({ endpoint, options })
                assert.equal(data.surface, 'post_grid')
                assert.equal(data.doc_id, '2345520318892697')
                const queryParams = JSON.parse(String(data.query_params)) as JsonRecord
                return {
                    data: {
                        shadow_instagram_user: {
                            business_manager: {
                                top_posts_unit: {
                                    top_posts: {
                                        edges: [{ node: { id: queryParams.cursor ? '2' : '1' } }],
                                        page_info: {
                                            has_next_page: !queryParams.cursor,
                                            end_cursor: 'insights-2'
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            throw new Error(`unexpected ${endpoint}`)
        })
        const session = makeSession()
        const highlights = new HighlightsCoordinator({ api, session })
        assert.deepEqual(await highlights.userHighlightsV1(7, 1), [{ id: 'h1' }])
        assert.equal(paramsOf(calls[0]).phone_id, 'phone-1')
        assert.equal((await highlights.infoV1(9)).id, 'highlight:9')
        const fundraiser = new FundraiserCoordinator({ api, session })
        assert.deepEqual(await fundraiser.standaloneFundraiserInfoV1(5), { status: 'ok', id: 5 })
        const insights = new InsightsCoordinator({ api, session })
        const edges = await insights.mediaFeedAll({ count: 2 })
        assert.deepEqual(
            edges.map((edge) => (edge.node as JsonRecord).id),
            ['1', '2']
        )
        await assert.rejects(
            () => insights.mediaFeedAll({ postType: 'NOPE' as never }),
            /Unsupported postType/
        )
    })
})

describe('downloads by pk and music extra data', () => {
    const makeMediaExtras = (
        handler: (endpoint: string, options: JsonRecord) => JsonRecord,
        fetchImpl: typeof fetch
    ) => {
        const { api, calls } = makeApi(handler)
        const coordinator = new MediaExtrasCoordinator({
            api,
            session: makeSession(),
            context: { fetchImpl, timezoneOffset: -10800 } as never
        })
        return { coordinator, calls }
    }

    const okFetch = (async () =>
        new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { 'content-type': 'application/octet-stream' }
        })) as typeof fetch

    it('photo/video/clip/igtv/album download by pk with username filenames', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-downloads-'))
        try {
            const { coordinator } = makeMediaExtras((endpoint) => {
                const pk = endpoint.split('/')[1]
                if (pk === '10') {
                    return {
                        items: [
                            {
                                pk: 10,
                                media_type: 1,
                                user: { username: 'ana' },
                                image_versions2: {
                                    candidates: [
                                        {
                                            url: 'https://cdn.example/small.jpg',
                                            width: 10,
                                            height: 10
                                        },
                                        {
                                            url: 'https://cdn.example/big.jpg',
                                            width: 100,
                                            height: 100
                                        }
                                    ]
                                }
                            }
                        ]
                    }
                }
                if (pk === '11') {
                    return {
                        items: [
                            {
                                pk: 11,
                                media_type: 2,
                                user: { username: 'ana' },
                                video_versions: [
                                    { url: 'https://cdn.example/clip.mp4', width: 10, height: 10 }
                                ]
                            }
                        ]
                    }
                }
                return {
                    items: [
                        {
                            pk: 12,
                            media_type: 8,
                            user: { username: 'ana' },
                            carousel_media: [
                                {
                                    pk: 121,
                                    media_type: 1,
                                    thumbnail_url: 'https://cdn.example/a.jpg'
                                },
                                { pk: 122, media_type: 2, video_url: 'https://cdn.example/b.mp4' }
                            ]
                        }
                    ]
                }
            }, okFetch)
            assert.equal(basename(await coordinator.photoDownload(10, folder)), 'ana_10.jpg')
            assert.equal(basename(await coordinator.videoDownload(11, folder)), 'ana_11.mp4')
            assert.equal(basename(await coordinator.clipDownload(11, folder)), 'ana_11.mp4')
            assert.equal(basename(await coordinator.igtvDownload(11, folder)), 'ana_11.mp4')
            const album = await coordinator.albumDownload(12, folder)
            assert.deepEqual(
                album.map((path) => basename(path)),
                ['ana_121.jpg', 'ana_122.mp4']
            )
            assert.deepEqual([...(await readFile(album[0] as string))], [1, 2, 3])
            await assert.rejects(() => coordinator.photoDownload(11, folder), /Must be a photo/)
            await assert.rejects(() => coordinator.videoDownload(10, folder), /Must be a video/)
            await assert.rejects(() => coordinator.albumDownload(10, folder), /Must be an album/)

            await writeFile(join(folder, 'ana_10.jpg'), 'keep-me')
            const kept = await coordinator.photoDownload(10, folder, { overwrite: false })
            assert.equal(await readFile(kept, 'utf8'), 'keep-me')
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('mediaLinkReel delegates to the link route', async () => {
        const { coordinator, calls } = makeMediaExtras(() => ({ status: 'ok' }), okFetch)
        assert.equal(await coordinator.mediaLinkReel(10, 11), true)
        assert.equal(calls[0]?.endpoint, 'media/10/edit_media/')
        assert.equal(
            dataOf(calls[0]).linked_media_info,
            JSON.stringify({ media_id: '11', link_name: 'Watch Next' })
        )
    })

    it('clip and story music extra data builders', () => {
        const track = {
            audio_asset_id: 'asset-1',
            audio_cluster_id: 'cluster-1',
            display_artist: 'Artist',
            title: 'Song',
            music_canonical_id: 'canon-1',
            highlight_start_times_in_ms: [1500]
        }
        const clip = clipMusicExtraData(track, { extraData: { keep: true } })
        assert.equal(clip.keep, true)
        const clipParams = clip.music_params as JsonRecord
        assert.equal(clipParams.audio_asset_start_time_in_ms, 1500)
        assert.equal(clipParams.derived_content_start_time_in_ms, 0)
        assert.equal(clipParams.product, 'story_camera_clips_v2')
        assert.equal(clipParams.music_canonical_id, 'canon-1')
        const song = (clip.clips_audio_metadata as JsonRecord).song as JsonRecord
        assert.equal(song.track_name, 'Song')
        assert.equal(song.is_picked_precapture, '1')

        const story = storyMusicExtraData(track, {
            audioOverlayUuid: 'overlay-1',
            extraData: { edits: { other: 1 } }
        })
        assert.equal(story.has_original_sound, '0')
        assert.deepEqual(JSON.parse(String(story.music_burnin_params)), {
            asset_fbid: 'asset-1',
            offset_ms: 1500
        })
        const edits = story.edits as JsonRecord
        assert.equal(edits.other, 1)
        const overlay = edits.media_audio_overlay_info as JsonRecord
        const overlays = overlay.media_audio_overlays as JsonRecord[]
        assert.equal(overlays[0]?.audio_overlay_uuid, 'overlay-1')
        assert.equal(
            (story.music_params as JsonRecord).product,
            'story_camera_music_overlay_post_capture'
        )

        assert.throws(() => clipMusicExtraData({ audio_cluster_id: 'x' }), /audio_asset_id/)
        assert.throws(() => storyMusicExtraData({ id: 'x' }), /audio_cluster_id/)
    })
})
