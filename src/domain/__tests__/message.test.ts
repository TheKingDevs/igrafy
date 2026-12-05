import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IGMessage } from '@domain/entities/message.js'

describe('IGMessage rich parsing', () => {
    it('parses animated_media sticker', () => {
        const msg = new IGMessage({
            item_id: '1',
            item_type: 'animated_media',
            user_id: 2,
            timestamp: 1_000_000,
            client_context: 'ctx',
            animated_media: {
                id: 'gif123',
                is_sticker: true,
                is_random: false,
                images: {
                    fixed_height: {
                        url: 'https://example.com/a.webp',
                        width: 200,
                        height: 200,
                        mp4: 'https://example.com/a.mp4',
                        mp4_size: 100,
                        webp: 'https://example.com/a.webp',
                        webp_size: 50
                    }
                }
            }
        })

        assert.equal(msg.itemType, 'animated_media')
        assert.ok(msg.animatedMedia)
        assert.equal(msg.animatedMedia.id, 'gif123')
        assert.equal(msg.animatedMedia.isSticker, true)
        assert.equal(msg.animatedMedia.isRandom, false)
        assert.equal(msg.animatedMedia.images.fixed_height?.mp4, 'https://example.com/a.mp4')
        assert.equal(msg.hasMedia, true)
    })

    it('parses voice_media with native app effect', () => {
        const msg = new IGMessage({
            item_id: '2',
            item_type: 'voice_media',
            user_id: 2,
            timestamp: 1_000_000,
            client_context: 'ctx',
            voice_media: {
                media: {
                    id: 'media1',
                    media_type: 11,
                    product_type: 'direct_audio',
                    audio: {
                        audio_src: 'https://example.com/a.mp4',
                        duration: 2508,
                        waveform_data: [0, 1, 2],
                        waveform_sampling_frequency_hz: 10
                    }
                },
                view_mode: 'permanent',
                ai_voice_effect_applied: 'melody',
                ai_voice_effect_name: 'Autotune',
                ai_voice_effect_type: 'server_effect',
                is_custom_voice_effect: false
            }
        })

        assert.ok(msg.voiceMedia)
        assert.equal(msg.voiceMedia.durationMs, 2508)
        assert.equal(msg.voiceMedia.mediaType, 11)
        assert.equal(msg.voiceMedia.productType, 'direct_audio')
        assert.equal(msg.voiceMedia.viewMode, 'permanent')
        assert.deepEqual(msg.voiceMedia.waveformData, [0, 1, 2])
        assert.ok(msg.voiceMedia.effect)
        assert.equal(msg.voiceMedia.effect.applied, 'melody')
        assert.equal(msg.voiceMedia.effect.name, 'Autotune')
        assert.equal(msg.voiceMedia.effect.type, 'server_effect')
        assert.equal(msg.voiceMedia.effect.isCustom, false)
        assert.equal(msg.hasMedia, true)
    })

    it('parses voice_media with client_dsp effect', () => {
        const msg = new IGMessage({
            item_id: '2b',
            item_type: 'voice_media',
            user_id: 2,
            timestamp: 1_000_000,
            client_context: 'ctx',
            voice_media: {
                media: {
                    id: 'm2',
                    media_type: 11,
                    product_type: 'direct_audio',
                    audio: { duration: 1000, waveform_data: [1] }
                },
                view_mode: 'permanent',
                ai_voice_effect_applied: 'demonic',
                ai_voice_effect_name: 'Demon',
                ai_voice_effect_type: 'client_dsp',
                is_custom_voice_effect: false
            }
        })

        assert.ok(msg.voiceMedia?.effect)
        assert.equal(msg.voiceMedia.effect.applied, 'demonic')
        assert.equal(msg.voiceMedia.effect.name, 'Demon')
        assert.equal(msg.voiceMedia.effect.type, 'client_dsp')
        assert.equal(msg.voiceMedia.effect.isCustom, false)
    })

    it('parses xma_clip items', () => {
        const msg = new IGMessage({
            item_id: '3',
            item_type: 'xma_clip',
            user_id: 2,
            timestamp: 1_000_000,
            client_context: 'ctx',
            xma_clip: [
                {
                    xma_layout_type: 4,
                    ig_product_type: 16,
                    target_url: 'https://instagram.com/reel/abc/',
                    header_title_text: 'user',
                    preview_url: 'https://example.com/p.jpg'
                }
            ]
        })

        assert.equal(msg.xmaClips.length, 1)
        assert.equal(msg.xmaClips[0].layoutType, 4)
        assert.equal(msg.xmaClips[0].igProductType, 16)
        assert.equal(msg.xmaClips[0].targetUrl, 'https://instagram.com/reel/abc/')
        assert.equal(msg.hasMedia, true)
    })

    it('parses visual_media from raven_media payload', () => {
        const msg = new IGMessage({
            item_id: '4',
            item_type: 'raven_media',
            user_id: 2,
            timestamp: 1_000_000,
            client_context: 'ctx',
            visual_media: {
                media: { media_type: 2 },
                view_mode: 'permanent',
                seen_count: 1,
                replay_expiring_at_us: null,
                url_expire_at_secs: 123
            }
        })

        assert.ok(msg.visualMedia)
        assert.equal(msg.visualMedia.mediaType, 2)
        assert.equal(msg.visualMedia.viewMode, 'permanent')
        assert.equal(msg.visualMedia.seenCount, 1)
        assert.equal(msg.hasMedia, true)
    })
})

it('parses generic_xma note reply with auxiliary text', () => {
    const msg = new IGMessage({
        item_id: '5',
        item_type: 'generic_xma',
        user_id: 2,
        timestamp: 1_000_000,
        client_context: 'ctx',
        auxiliary_text: 'You replied to their note',
        text: '😭',
        generic_xma: [
            {
                xma_layout_type: 19,
                title_text: 'Faltou o Fiel',
                subtitle_text: 'MC Neguinho do Kaxeta, MC Leozinho ZS',
                target_url: 'instagram://direct-notes?note_pk=18002350443045991&is_self_note=0',
                cta1_title: null,
                cta1_type: null
            }
        ]
    })

    assert.equal(msg.auxiliaryText, 'You replied to their note')
    assert.equal(msg.genericXmas.length, 1)
    assert.equal(msg.genericXmas[0].layoutType, 19)
    assert.equal(
        msg.genericXmas[0].targetUrl,
        'instagram://direct-notes?note_pk=18002350443045991&is_self_note=0'
    )
    assert.equal(msg.genericXmas[0].titleText, 'Faltou o Fiel')
    assert.equal(msg.isNoteReply, true)
    assert.equal(msg.noteReplyPk, '18002350443045991')
    assert.equal(msg.hasMedia, true)
})
