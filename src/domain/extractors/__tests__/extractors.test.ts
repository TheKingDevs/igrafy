import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    extractAboutV1,
    extractAccount,
    extractBroadcastChannel,
    extractCollection,
    extractComment,
    extractCommentGql,
    extractDirectMedia,
    extractDirectMessage,
    extractDirectResponse,
    extractDirectShortThread,
    extractDirectThread,
    extractGuideV1,
    extractHashtagGql,
    extractHashtagV1,
    extractHighlightV1,
    extractLocation,
    extractMediaCommentsPreviewGql,
    extractMediaGql,
    extractMediaInlineCommentGql,
    extractMediaOembed,
    extractMediaV1,
    extractMediaV1Xma,
    extractReplyMessage,
    extractResourceGql,
    extractResourceV1,
    extractStoryArchiveDay,
    extractStoryGql,
    extractStoryV1,
    extractStoryWeb,
    extractTrack,
    extractUserGql,
    extractUserShort,
    extractUserV1,
    extractUsertag,
    extractViewer
} from '@domain/extractors/index.js'
import { parseMedia } from '@domain/entities/media.js'
import { parseUserProfile } from '@domain/entities/user-profile.js'

const user = {
    pk: '42',
    username: 'ana',
    full_name: 'Ana',
    is_private: false,
    is_verified: true,
    profile_pic_url: 'https://example.com/a.jpg'
}
const imageVersions = {
    candidates: [
        { url: 'https://example.com/small.jpg', width: 100, height: 100 },
        { url: 'https://example.com/big.jpg', width: 800, height: 800 }
    ]
}
const mediaV1 = {
    pk: '111',
    id: '111_42',
    code: 'xyz',
    taken_at: 1_700_000_000,
    media_type: 2,
    caption: { text: 'hello' },
    user,
    like_count: 5,
    video_versions: [
        { url: 'https://example.com/low.mp4', width: 100, height: 100 },
        { url: 'https://example.com/high.mp4', width: 720, height: 1280 }
    ],
    image_versions2: imageVersions,
    location: { pk: 7, name: 'Praia', lat: -23.5, lng: -46.6 },
    usertags: { in: [{ user: { pk: '9', username: 'bob' }, position: [0.25, 0.75] }] },
    sponsor_tags: [{ sponsor: { pk: '10', username: 'brand' } }],
    carousel_media: []
}

describe('user extractors', () => {
    it('extracts short users, viewers, accounts and broadcast channels', () => {
        const short = extractUserShort({ id: 42, username: 'ana', friendship_status: {} })
        assert.equal(short.pk, '42')
        assert.equal(short.friendshipStatus?.userId, '42')
        assert.equal(short.friendshipStatus?.following, false)

        const viewer = extractViewer({ user, has_liked: true, reply_text: 'oi' })
        assert.equal(viewer.pk, '42')
        assert.equal(viewer.hasLiked, true)

        const account = extractAccount({
            ...user,
            pk: 42,
            email: 'a@example.com',
            external_url: ''
        })
        assert.equal(account.pk, '42')
        assert.equal(account.email, 'a@example.com')
        assert.equal(account.externalUrl, null)

        const channels = extractBroadcastChannel({
            pinned_channels_info: {
                pinned_channels_list: [
                    {
                        title: 'News',
                        thread_igid: '1',
                        subtitle: 'daily',
                        invite_link: 'https://example.com/i',
                        is_member: true,
                        group_image_uri: 'https://example.com/g.jpg',
                        group_image_background_uri: 'https://example.com/b.jpg',
                        thread_subtype: 1,
                        number_of_members: 10,
                        creator_username: 'ana'
                    }
                ]
            }
        })
        assert.equal(channels[0]?.title, 'News')
        assert.deepEqual(extractBroadcastChannel({}), [])
    })

    it('extracts full users from private and GraphQL payloads', () => {
        const v1 = extractUserV1({
            ...user,
            media_count: 3,
            follower_count: 10,
            following_count: 4,
            is_business: true,
            business_email: 'biz@example.com',
            hd_profile_pic_versions: [{ url: 'https://example.com/hd.jpg' }],
            bio_links: [{ url: 'https://example.com', title: 'site' }]
        })
        assert.equal(v1.publicEmail, 'biz@example.com')
        assert.equal(v1.profilePicUrlHd, 'https://example.com/hd.jpg')
        assert.equal(v1.bioLinks?.[0]?.title, 'site')

        const gql = extractUserGql({
            ...user,
            id: '42',
            is_business_account: false,
            edge_owner_to_timeline_media: { count: 3 },
            edge_followed_by: { count: 10 },
            edge_follow: { count: 4 }
        })
        assert.equal(gql.pk, '42')
        assert.equal(gql.followerCount, 10)
        assert.equal(gql.isBusiness, false)
    })

    it('extracts usertags and locations, tolerating partial payloads', () => {
        const tag = extractUsertag({ user, position: [0.1, 0.2] })
        assert.equal(tag.user.username, 'ana')
        assert.equal(tag.x, 0.1)

        const location = extractLocation({
            place: { location: { id: 7, name: 'Praia', facebook_places_id: '99' } },
            address_json: '{"street_address":"Rua A","city_name":"Santos","zip_code":"11000"}'
        })
        assert.equal(location?.pk, 7)
        assert.equal(location?.externalId, 99)
        assert.equal(location?.city, 'Santos')
        assert.equal(extractLocation({}), null)
        assert.equal(extractLocation(null), null)
    })

    it('throws only for missing essential user ids', () => {
        assert.throws(() => extractUserShort({ username: 'ana' }), TypeError)
        assert.throws(() => extractViewer({}), TypeError)
        assert.throws(() => extractUsertag({ position: [0, 0] }), TypeError)
    })
})

describe('media extractors', () => {
    it('extracts private-API media with best urls, tags and resources', () => {
        const media = extractMediaV1({
            ...mediaV1,
            media_type: 8,
            carousel_media: [
                { pk: '112', media_type: 1, image_versions2: imageVersions, usertags: { in: [] } }
            ],
            clips_metadata: { music_canonical_id: 'm1', audio_type: 'licensed_music' }
        })
        assert.equal(media.captionText, 'hello')
        assert.equal(media.thumbnailUrl, null) // albums carry no thumbnail
        assert.equal(media.videoUrl, null)
        assert.equal(media.location?.name, 'Praia')
        assert.equal(media.usertags[0]?.user.username, 'bob')
        assert.equal(media.sponsorTags[0]?.username, 'brand')
        assert.equal(media.resources[0]?.thumbnailUrl, 'https://example.com/big.jpg')
        assert.equal(media.takenAt.getTime(), 1_700_000_000_000)
        const clips = media.clipsMetadata as { musicCanonicalId?: string }
        assert.equal(clips.musicCanonicalId, 'm1')

        const video = extractMediaV1(mediaV1)
        assert.equal(video.videoUrl, 'https://example.com/high.mp4')
        assert.equal(video.thumbnailUrl, 'https://example.com/big.jpg')
        assert.equal(video.productType, 'feed')
    })

    it('extracts GraphQL media, comments preview and inline comments', () => {
        const media = extractMediaGql({
            __typename: 'XDTGraphVideo',
            id: '111',
            shortcode: 'xyz',
            taken_at_timestamp: 1_700_000_000,
            owner: user,
            display_resources: [
                { src: 'https://example.com/t.jpg', config_width: 10, config_height: 10 }
            ],
            edge_media_preview_like: { count: 5 },
            edge_media_to_comment: { count: 2 },
            edge_media_to_caption: { edges: [{ node: { text: 'hello' } }] },
            edge_media_to_parent_comment: {
                count: 1,
                page_info: { has_next_page: true, end_cursor: 'c1' },
                edges: [
                    {
                        node: {
                            id: 'c9',
                            text: 'nice',
                            created_at: 1_700_000_100,
                            owner: { id: '9', username: 'bob' },
                            edge_liked_by: { count: 3 },
                            edge_threaded_comments: {
                                count: 1,
                                edges: [
                                    {
                                        node: {
                                            id: 'c10',
                                            text: 'thanks',
                                            created_at: 1_700_000_200,
                                            owner: { id: '42', username: 'ana' }
                                        }
                                    }
                                ]
                            }
                        }
                    }
                ]
            }
        })
        assert.equal(media.mediaType, 2)
        assert.equal(media.id, '111_42')
        assert.equal(media.likeCount, 5)
        assert.equal(media.captionText, 'hello')
        assert.equal(media.commentsPreview?.endCursor, 'c1')
        assert.equal(media.commentsPreview?.comments[0]?.likeCount, 3)
        assert.equal(media.commentsPreview?.comments[0]?.replies[0]?.repliedToCommentId, 'c9')

        assert.equal(extractMediaCommentsPreviewGql(null), null)
        const inline = extractMediaInlineCommentGql({
            id: 'c1',
            text: 'hi',
            created_at: 1_700_000_000,
            owner: { id: '9', username: 'bob' }
        })
        assert.equal(inline.pk, 'c1')
        assert.equal(inline.user.username, 'bob')
    })

    it('extracts comments, collections, hashtags, oembed and xma', () => {
        const comment = extractComment({
            pk: 'c1',
            text: 'hi',
            user,
            created_at_utc: 1_700_000_000,
            content_type: 'comment',
            status: 'Active',
            has_liked_comment: true,
            comment_like_count: 4
        })
        assert.equal(comment.hasLiked, true)
        assert.equal(comment.likeCount, 4)

        const gqlComment = extractCommentGql({
            id: 'c2',
            text: 'hi',
            owner: { id: '9', username: 'bob' },
            created_at: 1_700_000_000,
            comment_like_count: 2,
            parent_comment_id: 'c1'
        })
        assert.equal(gqlComment.pk, 'c2')
        assert.equal(gqlComment.repliedToCommentId, 'c1')
        assert.equal(gqlComment.status, 'Active')
        assert.throws(() => extractCommentGql({ text: 'hi', owner: user }), TypeError)
        assert.throws(() => extractCommentGql({ id: 'c1', text: 'hi' }), TypeError)

        const collection = extractCollection({
            collection_id: '17',
            collection_name: 'Saved',
            collection_type: 'MEDIA',
            collection_media_count: 2
        })
        assert.equal(collection.name, 'Saved')
        assert.equal(collection.mediaCount, 2)

        assert.equal(
            extractHashtagGql({ id: '1', name: 'dev', edge_hashtag_to_media: { count: 9 } })
                .mediaCount,
            9
        )
        assert.equal(extractHashtagV1({ id: '1', name: 'dev', media_count: 9 }).mediaCount, 9)

        const oembed = extractMediaOembed({
            title: 'post',
            author_name: 'ana',
            author_url: 'https://example.com/ana',
            author_id: '42',
            media_id: '111',
            provider_name: 'Instagram',
            provider_url: 'https://example.com',
            type: 'rich',
            html: '<blockquote></blockquote>',
            thumbnail_url: 'https://example.com/t.jpg',
            thumbnail_width: 100,
            thumbnail_height: 100,
            can_view: true
        })
        assert.equal(oembed.authorName, 'ana')

        const xma = extractMediaV1Xma({
            target_url: 'https://example.com/v.mp4',
            title_text: 'clip',
            preview_url: 'https://example.com/p.jpg'
        })
        assert.equal(xma?.videoUrl, 'https://example.com/v.mp4')
        assert.equal(xma?.title, 'clip')
        assert.equal(extractMediaV1Xma({}), null)
    })

    it('extracts resources from both surfaces', () => {
        const v1 = extractResourceV1({
            pk: '112',
            media_type: 2,
            video_versions: mediaV1.video_versions,
            image_versions2: imageVersions
        })
        assert.equal(v1.videoUrl, 'https://example.com/high.mp4')
        const gql = extractResourceGql({
            __typename: 'GraphImage',
            id: '112',
            display_url: 'https://example.com/t.jpg'
        })
        assert.equal(gql.mediaType, 1)
        assert.equal(gql.thumbnailUrl, 'https://example.com/t.jpg')
    })
})

describe('direct extractors', () => {
    const message = {
        item_id: 'm1',
        user_id: 42,
        timestamp: 1_700_000_000_000_000,
        item_type: 'text',
        text: 'oi',
        client_context: 'ctx',
        reactions: {
            likes: [],
            likes_count: 1,
            emojis: [{ timestamp: 1_700_000_001_000_000, sender_id: 9, emoji: '❤️' }]
        },
        replied_to_message: {
            item_id: 'm0',
            user_id: 9,
            timestamp: 1_699_999_000_000_000,
            item_type: 'text',
            text: 'antes'
        }
    }

    it('extracts messages, replies and direct media', () => {
        const extracted = extractDirectMessage(message)
        assert.equal(extracted.id, 'm1')
        assert.equal(extracted.userId, '42')
        assert.equal(extracted.timestamp.getTime(), 1_700_000_000_000)
        assert.equal(extracted.reply?.text, 'antes')
        assert.equal(extracted.reactions?.emojis[0]?.emoji, '❤️')
        assert.equal(extracted.reactions?.emojis[0]?.timestamp.getTime(), 1_700_000_001_000)

        const reply = extractReplyMessage({
            ...message.replied_to_message,
            media_share: { ...mediaV1, code: undefined }
        })
        assert.equal(reply.mediaShare?.pk, '111')
        assert.ok((reply.mediaShare?.code ?? '').length > 0)

        const directMedia = extractDirectMedia({
            id: 'd1',
            media_type: 2,
            user,
            video_versions: mediaV1.video_versions,
            image_versions2: imageVersions,
            audio: { audio_src: 'https://example.com/a.m4a' }
        })
        assert.equal(directMedia.videoUrl, 'https://example.com/high.mp4')
        assert.equal(directMedia.audioUrl, 'https://example.com/a.m4a')
    })

    it('extracts threads, short threads and inbox responses', () => {
        const thread = extractDirectThread({
            thread_v2_id: 't1',
            thread_id: '3402823668417103009491281649545121',
            items: [message],
            users: [user],
            inviter: { pk: '9', username: 'bob' },
            last_activity_at: 1_700_000_000_000_000,
            muted: false,
            named: true,
            canonical: false,
            pending: false,
            archived: false,
            thread_type: 'private',
            thread_title: 'Ana',
            folder: 0,
            vc_muted: false,
            is_group: false,
            mentions_muted: false,
            approval_required_for_new_members: false,
            input_mode: 0,
            admin_user_ids: [],
            last_seen_at: {
                '42': {
                    item_id: 'm1',
                    timestamp: 1_700_000_000_000_000,
                    created_at: 1_700_000_000_000_000
                }
            }
        })
        assert.equal(thread.pk, 't1')
        assert.equal(thread.messages[0]?.threadId, thread.id)
        assert.equal(thread.inviter?.username, 'bob')
        assert.equal(thread.lastSeenAt['42']?.itemId, 'm1')

        const short = extractDirectShortThread({
            thread_id: 't2',
            users: [user],
            named: false,
            thread_title: '',
            pending: false,
            thread_type: 'private',
            viewer_id: '42',
            is_group: false
        })
        assert.equal(short.id, 't2')
        assert.equal(short.users[0]?.username, 'ana')

        const response = extractDirectResponse({ unseen_count: 2, status: 'ok' })
        assert.equal(response.unseenCount, 2)
    })
})

describe('story, guide, track and about extractors', () => {
    const story = {
        pk: '222',
        id: '222_42',
        taken_at: 1_700_000_000,
        media_type: 2,
        user,
        video_versions: mediaV1.video_versions,
        image_versions2: imageVersions,
        reel_mentions: [{ user: { pk: '9', username: 'bob' }, x: 0.5, y: 0.5 }],
        story_locations: [{ location: { pk: 7, name: 'Praia' }, x: 0.5, y: 0.5 }],
        story_hashtags: [{ hashtag: { id: '1', name: 'dev' }, x: 0.5, y: 0.5 }],
        story_link_stickers: [
            { story_link: { url: 'https://example.com' }, x: 0.5, y: 0.5, width: 0.5, height: 0.2 }
        ],
        story_polls: [
            {
                x: 0.5,
                y: 0.5,
                poll_sticker: {
                    poll_id: 'p1',
                    question: 'sim?',
                    tallies: [{ text: 'sim' }, { text: 'não' }]
                }
            }
        ],
        story_feed_media: [{ media_id: '111', x: 0.5, y: 0.5 }],
        sponsor_tags: []
    }

    it('extracts stories from private, web and GraphQL payloads', () => {
        const v1 = extractStoryV1(story)
        assert.equal(v1.videoUrl, 'https://example.com/high.mp4')
        assert.equal(v1.mentions[0]?.user.username, 'bob')
        assert.equal(v1.locations[0]?.location.name, 'Praia')
        assert.equal(v1.hashtags[0]?.hashtag.name, 'dev')
        assert.equal(v1.links[0]?.webUri, 'https://example.com')
        assert.deepEqual(v1.polls?.[0]?.options, ['sim', 'não'])
        assert.equal(v1.medias?.[0]?.mediaPk, 111)
        assert.ok(v1.code.length > 0)

        const web = extractStoryWeb({
            pk: '222',
            media_type: 1,
            user,
            taken_at: 1_700_000_000,
            image_versions2: imageVersions,
            story_feed_media: [{ id: '111_42' }],
            story_locations: [{ location: { pk: 7 } }]
        })
        assert.equal(web.medias?.[0]?.mediaPk, 111)
        assert.equal(web.locations[0]?.location.name, '')
        assert.throws(() => extractStoryWeb({ user }), TypeError)

        const gql = extractStoryGql({
            id: '222',
            owner: user,
            is_video: true,
            taken_at_timestamp: 1_700_000_000,
            display_url: 'https://example.com/t.jpg',
            video_resources: [
                { src: 'https://example.com/v.mp4', config_width: 720, config_height: 1280 }
            ],
            tappable_objects: [
                {
                    __typename: 'GraphTappableMention',
                    ...{ pk: '9', username: 'bob' },
                    x: 0.5,
                    y: 0.5
                },
                {
                    __typename: 'GraphTappableFeedMedia',
                    media: { id: '111', shortcode: 'xyz' },
                    x: 0.5,
                    y: 0.5
                }
            ],
            story_cta_url: 'https://example.com'
        })
        assert.equal(gql.mediaType, 2)
        assert.equal(gql.id, '222_42')
        assert.equal(gql.mentions[0]?.user.username, 'bob')
        assert.equal(gql.medias?.[0]?.mediaCode, 'xyz')
        assert.equal(gql.links[0]?.webUri, 'https://example.com')
    })

    it('extracts archive days, highlights, guides and tracks', () => {
        const day = extractStoryArchiveDay({
            id: '2023-11-14',
            timestamp: 1_700_000_000,
            media_count: 3,
            reel_type: 'reel',
            latest_reel_media: 1_700_000_100
        })
        assert.equal(day.mediaCount, 3)
        assert.equal(day.timestamp.getTime(), 1_700_000_000_000)

        const highlight = extractHighlightV1({
            id: 'highlight:555',
            title: 'Viagens',
            cover_media: { cropped_image_version: { url: 'https://example.com/c.jpg' } },
            user,
            created_at: 1_700_000_000,
            is_pinned_highlight: false,
            media_count: 1,
            media_ids: [222],
            items: [{ ...story, user: undefined }]
        })
        assert.equal(highlight.pk, '555')
        assert.equal(highlight.items?.[0]?.user.username, 'ana')
        assert.deepEqual(highlight.mediaIds, [222])

        const guide = extractGuideV1({
            summary: { id: 'g1', title: 'Guia', description: 'desc', cover_media: mediaV1 }
        })
        assert.equal(guide.coverMedia.pk, '111')

        const track = extractTrack({
            id: 't1',
            title: 'Song',
            subtitle: 'Ana',
            display_artist: 'Ana',
            audio_cluster_id: 1,
            highlight_start_times_in_ms: [0],
            is_explicit: false,
            dash_manifest: '<MPD><BaseURL>https://example.com/a.m4a?x=1&amp;y=2</BaseURL></MPD>',
            has_lyrics: true,
            audio_asset_id: 2,
            duration_in_ms: 180_000,
            allows_saving: true
        })
        assert.equal(track.uri, 'https://example.com/a.m4a?x=1&y=2')
        assert.deepEqual(track.territoryValidityPeriods, {})
    })

    it('extracts about info and tolerates unknown payloads', () => {
        const flat = extractAboutV1({ username: 'ana', country: 'Brazil', is_verified: true })
        assert.equal(flat.country, 'Brazil')
        assert.equal(flat.isVerified, true)
        const empty = extractAboutV1({})
        assert.equal(empty.username, '')
        assert.equal(empty.isVerified, false)
    })
})

describe('partial payload tolerance', () => {
    it('returns zero-valued models instead of throwing on empty payloads', () => {
        assert.equal(extractAccount({}).pk, '')
        assert.equal(extractCollection({}).mediaCount, 0)
        assert.equal(extractComment({}).text, '')
        assert.equal(extractDirectMedia({}).id, '')
        assert.equal(extractDirectMessage({}).id, '')
        assert.equal(extractDirectResponse({}).status, null)
        assert.equal(extractDirectShortThread({}).users.length, 0)
        assert.equal(extractDirectThread({}).messages.length, 0)
        assert.equal(extractGuideV1({}).coverMedia.pk, '')
        assert.equal(extractHashtagV1({}).name, '')
        assert.equal(extractHashtagGql({}).mediaCount, null)
        assert.equal(extractHighlightV1({}).items?.length, 0)
        assert.equal(extractMediaOembed({}).canView, false)
        assert.equal(extractReplyMessage({}).id, '')
        assert.equal(extractResourceV1({}).pk, '')
        assert.equal(extractResourceGql({}).mediaType, 0)
        assert.equal(extractStoryArchiveDay({}).mediaCount, 0)
        assert.equal(extractTrack({}).uri, null)
        assert.equal(extractUserV1({}).username, '')
        assert.equal(extractUserGql({}).followerCount, 0)
    })

    it('does not mutate its input', () => {
        const input = JSON.parse(JSON.stringify(mediaV1)) as Record<string, unknown>
        const snapshot = JSON.stringify(input)
        extractMediaV1(input)
        assert.equal(JSON.stringify(input), snapshot)
    })

    it('keeps the original payload reachable through raw', () => {
        const media = extractMediaV1({ ...mediaV1, future_field: 'x' })
        assert.equal(media.raw?.future_field, 'x')
    })
})

describe('entity optional field completion', () => {
    it('exposes the added optional fields on existing entities', () => {
        const media = parseMedia({
            pk: '111',
            media_type: 2,
            view_count: 10,
            has_liked: true,
            video_duration: 12.5
        })
        assert.equal(media.viewCount, 10)
        assert.equal(media.hasLiked, true)
        assert.equal(media.videoDuration, 12.5)
        const profile = parseUserProfile({ pk: '42', email: 'a@example.com', gender: 1 })
        assert.equal(profile.email, 'a@example.com')
        assert.equal(profile.gender, 1)
    })
})
