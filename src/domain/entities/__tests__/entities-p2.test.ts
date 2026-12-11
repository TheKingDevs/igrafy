import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseHighlight } from '@domain/entities/highlight.js'
import { IGInsight, parseInsight, parseStoryInsight } from '@domain/entities/insight.js'
import { parseMedia } from '@domain/entities/media.js'
import { parseNote } from '@domain/entities/note.js'
import { parseStory } from '@domain/entities/story.js'
import { parseTrack } from '@domain/entities/track.js'

describe('IGMedia', () => {
    it('parses a media payload with carousel children and best urls', () => {
        const media = parseMedia({
            pk: '111',
            id: '111_42',
            code: 'xyz',
            media_type: 8,
            product_type: 'carousel_container',
            caption: { text: 'album' },
            user: { pk: '42', username: 'ana' },
            like_count: 5,
            play_count: 9,
            taken_at: 1_700_000_000,
            image_versions2: {
                candidates: [{ url: 'https://example.com/a.jpg', width: 100, height: 100 }]
            },
            carousel_media: [
                { pk: '112', media_type: 1, image_versions2: { candidates: [] } },
                {
                    pk: '113',
                    media_type: 2,
                    video_versions: [{ url: 'https://example.com/v.mp4', width: 10, height: 10 }]
                }
            ]
        })

        assert.equal(media.pk, '111')
        assert.equal(media.caption, 'album')
        assert.equal(media.playCount, 9)
        assert.equal(media.carouselMedia.length, 2)
        assert.equal(media.carouselMedia[1]?.videoUrl, 'https://example.com/v.mp4')
        assert.equal(media.raw.pk as string | number, '111')
    })

    it('unwraps a media envelope', () => {
        const media = parseMedia({ media: { pk: '7', media_type: 1 } })
        assert.equal(media.pk, '7')
    })
})

describe('IGHighlight', () => {
    it('parses a highlight tray item with story items', () => {
        const highlight = parseHighlight({
            pk: '999',
            title: 'Viagem',
            user: { pk: '42', username: 'ana' },
            cover_media: {
                image_versions2: {
                    candidates: [{ url: 'https://example.com/c.jpg', width: 10, height: 10 }]
                }
            },
            items: [{ pk: '1', media_type: 1 }],
            latest_reel_media: 1_700_000_000
        })

        assert.equal(highlight.pk, '999')
        assert.equal(highlight.title, 'Viagem')
        assert.equal(highlight.coverUrl, 'https://example.com/c.jpg')
        assert.equal(highlight.items.length, 1)
        assert.equal(highlight.itemCount, 1)
        assert.equal(highlight.takenAt?.getTime(), 1_700_000_000_000)
    })
})

describe('IGNote', () => {
    it('parses a text note and a music note from a tray item', () => {
        const text = parseNote({
            note_id: 'n1',
            text: 'oi',
            user: { pk: '42', username: 'ana' },
            audience: 0,
            created_at: 1_700_000_000,
            expires_at: 1_700_086_400,
            note_style: 0
        })
        assert.equal(text.id, 'n1')
        assert.equal(text.text, 'oi')
        assert.equal(text.isMusicNote, false)
        assert.equal(text.expiresAt?.getTime(), 1_700_086_400_000)

        const music = parseNote({ note_dict: { id: 'n2', note_style: 1 } })
        assert.equal(music.id, 'n2')
        assert.equal(music.isMusicNote, true)
    })
})

describe('IGInsight', () => {
    it('collects flat metrics and resolves them by name', () => {
        const insight = parseInsight(
            { media_pk: '123', impressions: 100, reach: 80, profile_visits: 3 },
            'media'
        )
        assert.equal(insight.surface, 'media')
        assert.equal(insight.mediaPk, '123')
        assert.equal(insight.metric('impressions'), 100)
        assert.equal(insight.metric('reach'), 80)
        assert.equal(insight.metric('missing'), null)
    })

    it('flattens GraphQL metric arrays', () => {
        const insight = new IGInsight({
            data: [
                { name: 'impressions', values: [{ value: 42 }] },
                { name: 'reach', values: [{ value: 30 }] }
            ]
        })
        assert.equal(insight.metric('impressions'), 42)
        assert.equal(insight.metric('reach'), 30)
    })
})

describe('IGStoryInsight', () => {
    it('parses flat story metrics and metric arrays', () => {
        const insight = parseStoryInsight({
            story_pk: '555',
            impressions: 200,
            taps_forward: 10,
            taps_back: 2,
            exits: 5,
            replies: 1,
            shares: 3,
            profile_visits: 4,
            follows: 1,
            link_clicks: 7
        })
        assert.equal(insight.storyPk, '555')
        assert.equal(insight.impressions, 200)
        assert.equal(insight.tapsForward, 10)
        assert.equal(insight.linkClicks, 7)

        const fromArray = parseStoryInsight({
            media_pk: '556',
            data: [
                { name: 'impressions', values: [{ value: 11 }] },
                { name: 'reach', values: [{ value: 9 }] }
            ]
        })
        assert.equal(fromArray.storyPk, '556')
        assert.equal(fromArray.impressions, 11)
        assert.equal(fromArray.reach, 9)
    })
})

describe('IGTrack', () => {
    it('parses a track payload with artist and duration', () => {
        const track = parseTrack({
            audio_asset_id: 'a1',
            audio_cluster_id: 'c1',
            music_canonical_id: 'canon-1',
            title: 'Song',
            display_artist: [{ artist_name: 'Ana' }, { artist_name: 'Bob' }],
            duration_in_ms: 30000,
            cover_artwork_uri: 'https://example.com/cover.jpg'
        })
        assert.equal(track.id, 'a1')
        assert.equal(track.canonicalId, 'canon-1')
        assert.equal(track.title, 'Song')
        assert.equal(track.artist, 'Ana, Bob')
        assert.equal(track.durationMs, 30000)
        assert.equal(track.coverUrl, 'https://example.com/cover.jpg')
    })

    it('unwraps a track envelope', () => {
        const track = parseTrack({ track: { id: 't9', title: 'X' } })
        assert.equal(track.id, 't9')
        assert.equal(track.title, 'X')
    })
})

describe('IGStory completion', () => {
    it('parses caption, link, mentions, hashtags, location and counts', () => {
        const story = parseStory({
            pk: '77',
            media_type: 1,
            caption: { text: 'bom dia' },
            story_link: { url: 'https://example.com' },
            reel_mentions: [{ user: { username: 'ana' } }, { user: { username: 'bob' } }],
            story_hashtags: [{ hashtag: { name: 'viagem' } }],
            location: { name: 'São Paulo' },
            viewer_count: 12,
            like_count: 3,
            is_paid_partnership: true
        })
        assert.equal(story.caption, 'bom dia')
        assert.equal(story.linkUrl, 'https://example.com')
        assert.deepEqual(story.mentions, ['ana', 'bob'])
        assert.deepEqual(story.hashtags, ['viagem'])
        assert.equal(story.locationName, 'São Paulo')
        assert.equal(story.viewerCount, 12)
        assert.equal(story.likeCount, 3)
        assert.equal(story.isPaidPartnership, true)
    })
})
