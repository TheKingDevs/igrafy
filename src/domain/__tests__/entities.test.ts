import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IGPost, parsePost } from '@domain/entities/post.js'
import { IGStory, parseStory } from '@domain/entities/story.js'
import { IGUserProfile, parseUserProfile } from '@domain/entities/user-profile.js'

describe('IGPost', () => {
    it('parses a photo payload with caption, user and image candidates', () => {
        const post = parsePost({
            pk: '987',
            id: '987_42',
            code: 'abc',
            media_type: 1,
            product_type: 'feed',
            caption: { text: 'hello' },
            user: { pk: '42', username: 'bob', full_name: 'Bob' },
            like_count: 10,
            comment_count: 2,
            taken_at: 1_700_000_000,
            original_width: 1080,
            original_height: 1350,
            image_versions2: {
                candidates: [
                    { url: 'https://example.com/small.jpg', width: 320, height: 400 },
                    { url: 'https://example.com/big.jpg', width: 1080, height: 1350 }
                ]
            }
        })

        assert.equal(post.pk, '987')
        assert.equal(post.id, '987_42')
        assert.equal(post.code, 'abc')
        assert.equal(post.mediaType, 1)
        assert.equal(post.caption, 'hello')
        assert.equal(post.user?.username, 'bob')
        assert.equal(post.likeCount, 10)
        assert.equal(post.commentCount, 2)
        assert.equal(post.takenAt?.getTime(), 1_700_000_000_000)
        assert.equal(post.isVideo, false)
        assert.equal(post.imageUrl, 'https://example.com/big.jpg')
        assert.equal(post.videoUrl, null)
        assert.equal(post.raw.pk as string | number, '987')
    })

    it('parses a video payload and prefers the largest video version', () => {
        const post = new IGPost({
            pk: 555,
            media_type: 2,
            taken_at: '1700000000',
            video_versions: [
                { url: 'https://example.com/low.mp4', width: 480, height: 480 },
                { url: 'https://example.com/high.mp4', width: 1080, height: 1080 }
            ]
        })

        assert.equal(post.pk, '555')
        assert.equal(post.isVideo, true)
        assert.equal(post.videoUrl, 'https://example.com/high.mp4')
        assert.equal(post.takenAtTimestamp, 1_700_000_000)
    })

    it('tolerates an empty payload', () => {
        const post = IGPost.from(undefined)
        assert.equal(post.pk, '')
        assert.equal(post.caption, null)
        assert.equal(post.user, null)
        assert.equal(post.takenAt, null)
        assert.deepEqual(post.raw, {})
    })
})

describe('IGUserProfile', () => {
    it('parses a profile payload and unwraps the user envelope', () => {
        const profile = parseUserProfile({
            status: 'ok',
            user: {
                pk: 42,
                username: 'bob',
                full_name: 'Bob',
                biography: 'bio',
                profile_pic_url: 'https://example.com/pic.jpg',
                follower_count: 100,
                following_count: 50,
                media_count: 7,
                is_private: false,
                is_verified: true,
                is_business: true,
                category: 'Creator',
                external_url: 'https://example.com'
            }
        })

        assert.equal(profile.id, '42')
        assert.equal(profile.username, 'bob')
        assert.equal(profile.fullName, 'Bob')
        assert.equal(profile.biography, 'bio')
        assert.equal(profile.profilePicUrl, 'https://example.com/pic.jpg')
        assert.equal(profile.followerCount, 100)
        assert.equal(profile.followingCount, 50)
        assert.equal(profile.mediaCount, 7)
        assert.equal(profile.isPrivate, false)
        assert.equal(profile.isVerified, true)
        assert.equal(profile.isBusinessAccount, true)
        assert.equal(profile.categoryName, 'Creator')
        assert.equal(profile.externalUrl, 'https://example.com')
        assert.equal(profile.raw.username as string, 'bob')
    })

    it('parses a bare profile payload without envelope', () => {
        const profile = new IGUserProfile({ pk: '9', username: 'ana' })
        assert.equal(profile.id, '9')
        assert.equal(profile.username, 'ana')
        assert.equal(profile.followerCount, null)
    })
})

describe('IGStory', () => {
    it('parses a story item with expiry and best media urls', () => {
        const story = parseStory({
            pk: '777',
            id: '777_42',
            media_type: 2,
            taken_at: 1_700_000_000,
            expiring_at: 1_700_086_400,
            user: { pk: '42', username: 'bob' },
            image_versions2: {
                candidates: [{ url: 'https://example.com/cover.jpg', width: 720, height: 1280 }]
            },
            video_versions: [{ url: 'https://example.com/story.mp4', width: 720, height: 1280 }]
        })

        assert.equal(story.pk, '777')
        assert.equal(story.mediaType, 2)
        assert.equal(story.isVideo, true)
        assert.equal(story.takenAt?.getTime(), 1_700_000_000_000)
        assert.equal(story.expiringAt?.getTime(), 1_700_086_400_000)
        assert.equal(story.user?.username, 'bob')
        assert.equal(story.imageUrl, 'https://example.com/cover.jpg')
        assert.equal(story.videoUrl, 'https://example.com/story.mp4')
        assert.equal(story.raw.pk as string | number, '777')
    })

    it('tolerates an empty payload', () => {
        const story = IGStory.from(null)
        assert.equal(story.pk, '')
        assert.equal(story.expiringAt, null)
        assert.deepEqual(story.raw, {})
    })
})
