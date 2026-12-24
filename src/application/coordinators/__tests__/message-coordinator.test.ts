import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import type { MessageCoordinatorDependencies } from '@application/coordinators/message-coordinator.js'
import { MessageCoordinator } from '@application/coordinators/message-coordinator.js'
import { IGMessage } from '@domain/entities/message.js'
import { makeApi, makeRequestContext, makeSession, mp4Bytes } from '../../../__tests__/factories.js'

const makeDependencies = () => {
    const events: Array<{ event: string; payload: unknown }> = []
    const uploads: Array<{
        kind: string
        entityName: string
        size: number
        mimeType?: string
        data: Uint8Array
        ephemeralMediaViewMode?: string
    }> = []
    const stickerUploads: unknown[] = []

    const { api, calls } = makeApi(async ({ options }) => ({
        status: 'ok',
        payload: {
            item_id: 'msg-1',
            thread_id: 123,
            client_context: options.data?.client_context
        }
    }))
    const uploader = {
        upload: async (
            kind: string,
            data: Uint8Array,
            entityName: string,
            options?: { mimeType?: string; ephemeralMediaViewMode?: string }
        ) => {
            uploads.push({
                kind,
                entityName,
                size: data.length,
                mimeType: options?.mimeType,
                data,
                ephemeralMediaViewMode: options?.ephemeralMediaViewMode
            })
            return 'attachment-1'
        }
    }
    const stickers = {
        upload: async (source: unknown) => {
            stickerUploads.push(source)
            return { uploadId: 'up-1', stickerPk: 'sticker-1', media: {} }
        },
        tray: async () => ({ status: 'ok' })
    }
    const session = makeSession()
    const deps = {
        // MessageCoordinator depends on `PrivateApiPort`; the fake implements
        // it directly, no cast needed.
        api,
        context: makeRequestContext(),
        session,
        logger: createNoopLogger(),
        uploader,
        stickers,
        emit: (event: string, payload: unknown) => events.push({ event, payload }),
        resolveThreadId: async () => null
    } as unknown as MessageCoordinatorDependencies

    return { calls, events, uploads, stickerUploads, deps }
}

describe('MessageCoordinator', () => {
    it('downloadVisualMedia downloads when URL exists and tryDownload returns null when missing', async () => {
        const { deps } = makeDependencies()
        const originalFetch = (deps as unknown as { context: { fetchImpl: typeof fetch } }).context
            .fetchImpl
        ;(deps as unknown as { context: { fetchImpl: typeof fetch } }).context.fetchImpl =
            (async () =>
                new Response(new Uint8Array([1, 2, 3]), {
                    headers: { 'content-type': 'image/jpeg' }
                })) as typeof fetch
        const coordinator = new MessageCoordinator(deps)
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-message-'))
        try {
            const path = await coordinator.downloadVisualMedia(
                {
                    visual_media: {
                        view_mode: 'once',
                        media: {
                            image_versions2: {
                                candidates: [{ width: 100, url: 'https://cdn/viewonce.jpg' }]
                            }
                        }
                    }
                },
                folder,
                'viewOnce.jpg'
            )
            assert.match(path, /viewOnce\.jpg$/)
            const missing = await coordinator.tryDownloadVisualMedia(
                { visual_media: { view_mode: 'once', seen_count: 1, media: {} } },
                folder
            )
            assert.equal(missing, null)
        } finally {
            ;(deps as unknown as { context: { fetchImpl: typeof fetch } }).context.fetchImpl =
                originalFetch
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('sends text through the text broadcast endpoint', async () => {
        const { calls, deps, events } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        const result = await coordinator.sendText({ threadId: 123 }, 'Olá, mundo!', {
            clientContext: 'ctx-1'
        })

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/text/')
        const data = calls[0].options.data ?? {}
        assert.equal(data.action, 'send_item')
        assert.equal(data.text, 'Olá, mundo!')
        assert.equal(data.client_context, 'ctx-1')
        assert.equal(data.thread_ids, '[123]')
        assert.equal(data._uuid, 'uuid-1')
        assert.equal(data.device_id, 'android-1')
        assert.equal(result.id, 'msg-1')
        assert.equal(result.clientContext, 'ctx-1')
        assert.equal(events[0].event, 'message_send')
    })

    it('rejects a bare thread id passed as a user recipient', async () => {
        const { calls, deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)
        const threadId = '340282366841710301281181493150876212526'

        await assert.rejects(
            () => coordinator.sendText(threadId, 'oi'),
            /looks like a Direct thread id/
        )
        await assert.rejects(
            () => coordinator.sendText({ userId: threadId }, 'oi'),
            /looks like a Direct thread id/
        )
        assert.equal(calls.length, 0)

        // The explicit thread form still sends.
        await coordinator.sendText({ threadId }, 'oi')
        assert.equal(calls[0].options.data?.thread_ids, `[${threadId}]`)
    })

    it('uses the link endpoint for text containing URLs', async () => {
        const { calls, deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.sendText({ threadId: 123 }, 'veja https://example.com/a')

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/link/')
        assert.equal(calls[0].options.data?.link_urls, '["https://example.com/a"]')
    })

    it('replies with the swipe payload expected by Direct', async () => {
        const { calls, deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)
        const quote = new IGMessage({ id: 'm-1', client_context: 'q-ctx', thread_id: 123 })

        await coordinator.sendReply({ threadId: 123 }, quote, 'respondendo')

        const data = calls[0].options.data ?? {}
        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/text/')
        assert.equal(data.replied_to_action_source, 'swipe')
        assert.equal(data.replied_to_item_id, 'm-1')
        assert.equal(data.replied_to_client_context, 'q-ctx')
    })

    it('uploads audio and sends a voice attachment', async () => {
        const { calls, deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.send(
            { threadId: 123 },
            {
                type: 'audio',
                media: Buffer.from([1, 2, 3, 4]),
                mimetype: 'audio/mp4',
                fileName: 'voice.m4a'
            },
            { waveform: [0.1, 0.2] }
        )

        assert.equal(uploads[0].kind, 'audio')
        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/voice_attachment/')
        const data = calls[0].options.data ?? {}
        assert.equal(data.attachment_fbid, 'attachment-1')
        assert.equal(data.waveform_sampling_frequency_hz, '10')
        assert.equal(data.waveform, '[0.1,0.2]')
    })

    it('sends view-once images through raven_attachment with once mode', async () => {
        const { calls, deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.send(
            { threadId: 123 },
            { type: 'image', media: Buffer.from([1, 2, 3]), mimetype: 'image/jpeg' },
            { viewOnce: true }
        )

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/raven_attachment/')
        assert.equal(calls[0].options.data?.view_mode, 'once')
        assert.equal(calls[0].options.data?.original_media_type, '1')
        assert.equal(uploads[0].ephemeralMediaViewMode, '0')
    })

    it('sends replayable videos through raven_attachment with replayable mode', async () => {
        const { calls, deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.send(
            { threadId: 123 },
            { type: 'video', media: mp4Bytes(), mimetype: 'video/mp4' },
            { viewMode: 'replayable' }
        )

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/raven_attachment/?video=1')
        assert.equal(calls[0].options.data?.view_mode, 'replayable')
        assert.equal(uploads[0].ephemeralMediaViewMode, '1')
    })

    it('rejects conflicting viewOnce and viewMode options', async () => {
        const { deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await assert.rejects(
            coordinator.send(
                { threadId: 123 },
                { type: 'image', media: Buffer.from([1, 2, 3]), mimetype: 'image/jpeg' },
                { viewOnce: true, viewMode: 'replayable' }
            ),
            /viewOnce conflicts with viewMode/
        )
    })

    it('rejects disappearing view modes for audio', async () => {
        const { deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await assert.rejects(
            coordinator.send(
                { threadId: 123 },
                { type: 'audio', media: Buffer.from([1, 2]), mimetype: 'audio/mp4' },
                { viewOnce: true }
            ),
            /only supported for image and video/
        )
    })

    it('sends explicit link content through link endpoint', async () => {
        const { calls, deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.send(
            { threadId: 123 },
            { type: 'link', text: 'olha isso', links: ['https://example.com'] }
        )

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/link/')
        assert.equal(calls[0].options.data?.link_text, 'olha isso')
        assert.equal(calls[0].options.data?.link_urls, '["https://example.com"]')
    })

    it('sends document attachments through the file broadcast endpoint', async () => {
        const { calls, deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.send(
            { threadId: 123 },
            {
                type: 'document',
                media: Buffer.from('%PDF-1.4 fake'),
                mimetype: 'application/pdf',
                fileName: 'report.pdf'
            }
        )

        assert.equal(uploads[0]?.kind, 'document')
        assert.equal(uploads[0]?.entityName, 'report.pdf')
        assert.equal(uploads[0]?.mimeType, 'application/pdf')
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/broadcast/file_attachment/')
        assert.equal(calls[0]?.options.data?.attachment_fbid, 'attachment-1')
    })

    it('rejects unsupported mentions option explicitly', async () => {
        const { deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await assert.rejects(
            coordinator.sendText({ threadId: 123 }, 'oi', { mentions: [1] }),
            /Direct mentions are not supported/
        )
    })

    it('emits a sanitized media_upload event for explicit uploads', async () => {
        const { deps, events } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.upload(Buffer.from([1, 2, 3]), {
            type: 'audio',
            mimetype: 'audio/mp4'
        })

        const upload = events.find((entry) => entry.event === 'media_upload')
        assert.ok(upload)
        const payload = upload.payload as Record<string, unknown>
        assert.equal(payload.type, 'audio')
        assert.equal(payload.attachmentFbid, 'attachment-1')
        assert.equal(typeof payload.uploadId, 'string')
    })

    it('applies a recording effect before uploading the voice attachment', async () => {
        const { calls, deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)
        const source = Buffer.from([1, 2, 3, 4])
        const transformed = Buffer.from([9, 8, 7])
        const adapter = {
            name: 'test-effect',
            apply: async () => ({
                data: Uint8Array.from(transformed),
                mimeType: 'audio/mp4',
                fileName: 'voice-test.m4a'
            })
        }

        await coordinator.send(
            { threadId: 123 },
            { type: 'audio', media: source, mimetype: 'audio/mp4', fileName: 'voice.m4a' },
            { recordingEffect: adapter }
        )

        assert.equal(uploads[0].kind, 'audio')
        assert.deepEqual(uploads[0].data, transformed)
        assert.equal(uploads[0].mimeType, 'audio/mp4')
        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/voice_attachment/')
    })

    it('accepts voiceEffect as an alias for recordingEffect', async () => {
        const { deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)
        const transformed = Buffer.from([5, 6, 7])
        const adapter = {
            name: 'alias-effect',
            apply: async () => ({ data: Uint8Array.from(transformed) })
        }

        await coordinator.send(
            { threadId: 123 },
            { type: 'audio', media: Buffer.from([1, 2, 3]), mimetype: 'audio/mp4' },
            { voiceEffect: adapter }
        )

        assert.deepEqual(uploads[0].data, transformed)
    })

    it('merges native voice effect fields without applying a local effect', async () => {
        const { calls, deps, uploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)
        const source = Buffer.from([1, 2, 3, 4])

        await coordinator.send(
            { threadId: 123 },
            { type: 'audio', media: source, mimetype: 'audio/mp4' },
            {
                nativeVoiceEffect: {
                    effect: 'robot',
                    mapper: {
                        map: async (context) => ({
                            voice_effect: context.effect,
                            attachment_fbid_from_mapper: context.attachmentFbid
                        })
                    }
                }
            }
        )

        assert.deepEqual(uploads[0].data, source)
        const data = calls[0].options.data ?? {}
        assert.equal(data.voice_effect, 'robot')
        assert.equal(data.attachment_fbid_from_mapper, 'attachment-1')
    })

    it('rejects conflicting local and native voice effects', async () => {
        const { deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await assert.rejects(
            coordinator.send(
                { threadId: 123 },
                { type: 'audio', media: Buffer.from([1, 2, 3]), mimetype: 'audio/mp4' },
                {
                    recordingEffect: 'chipmunk',
                    nativeVoiceEffect: {
                        effect: 'robot',
                        mapper: { map: () => ({}) }
                    }
                }
            ),
            /cannot be combined/
        )
    })

    it('sends reactions and revokes through their dedicated endpoints', async () => {
        const { calls, deps, events } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.sendReaction({ threadId: 123 }, 'm-1', '❤')
        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/reaction/')
        assert.equal(calls[0].options.data?.item_id, 'm-1')

        assert.equal(await coordinator.unsend(123, 'm-1'), true)
        assert.equal(calls[1].endpoint, 'direct_v2/threads/123/items/m-1/delete/')
        const reaction = events.find((entry) => entry.event === 'message_reaction')
        assert.ok(reaction)
        assert.equal((reaction.payload as Record<string, unknown>).messageId, 'm-1')
        assert.ok(events.some((entry) => entry.event === 'revoke_message'))
    })

    it('uploads an image and sends it as a cutout sticker', async () => {
        const { calls, deps, stickerUploads } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.sendStickerFromFile({ threadId: 123 }, './sticker.png')

        assert.equal(stickerUploads.length, 1)
        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/generic_share/')
        const data = calls[0].options.data ?? {}
        assert.equal(data.embedded_ent_type, '101')
        assert.equal(
            data.json_params,
            '{"sticker_id":"cutout_photo_sticker-1","embedded_ent_type":101}'
        )
    })

    it('sends an existing cutout sticker to a user recipient', async () => {
        const { calls, deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.sendCutoutSticker({ userId: 42 }, 'sticker-9')

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/generic_share/')
        assert.equal(calls[0].options.data?.recipient_users, '[[42]]')
    })

    it('sends a reels audio card using the audio cluster id', async () => {
        const { calls, deps, events } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.sendReelsAudioCard(
            { threadId: 123 },
            {
                audio_asset_id: 'audio-1',
                audio_cluster_id: 'cluster-1'
            }
        )

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/reels_audio_share/')
        const data = calls[0].options.data ?? {}
        assert.equal(data.audio_id, 'cluster-1')
        assert.equal(data.audio_cluster_id, 'cluster-1')
        assert.equal(data.audio_asset_id, 'audio-1')
        assert.equal(data.json_params, undefined)
        assert.equal(events[0].event, 'message_send')
    })

    it('keeps sendMusicCard as an alias for reels audio card', async () => {
        const { calls, deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await coordinator.sendMusicCard({ threadId: 123 }, 'cluster-2')

        assert.equal(calls[0].endpoint, 'direct_v2/threads/broadcast/reels_audio_share/')
        const data = calls[0].options.data ?? {}
        assert.equal(data.audio_id, 'cluster-2')
        assert.equal(data.audio_cluster_id, 'cluster-2')
    })

    it('rejects a reels audio card without an audio cluster id', async () => {
        const { deps } = makeDependencies()
        const coordinator = new MessageCoordinator(deps)

        await assert.rejects(
            coordinator.sendReelsAudioCard({ threadId: 123 }, {}),
            /Reels audio card requires an audio cluster id/i
        )
    })
})
