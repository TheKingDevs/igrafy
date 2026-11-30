import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { IGClient } from '../IGClient.js'
import {
    deleteInstant,
    expose,
    instantHistory,
    markOnline,
    markUnread,
    reactionEffect,
    send,
    sendAudioFromFile,
    sendAudioFromURL,
    sendCutoutSticker,
    sendImageFromFile,
    sendInstant,
    sendImageFromURL,
    sendMusicCard,
    sendReaction,
    sendReply,
    sendSeen,
    sendStickerFromFile,
    sendStickerFromURL,
    sendText,
    sendVideoFromFile,
    sendVideoFromURL,
    stickerTray,
    typingEffect,
    unsend
} from '../helpers.js'

type Call = [name: string, args: unknown[]]

const fakeClient = (calls: Call[]): IGClient =>
    ({
        send: async (...args: unknown[]) => (calls.push(['send', args]), { id: 'msg' }),
        sendText: async (...args: unknown[]) => (calls.push(['sendText', args]), { id: 'msg' }),
        sendReply: async (...args: unknown[]) => (calls.push(['sendReply', args]), { id: 'msg' }),
        sendAudioFromFile: async (...args: unknown[]) => (
            calls.push(['sendAudioFromFile', args]),
            { id: 'msg' }
        ),
        sendAudioFromURL: async (...args: unknown[]) => (
            calls.push(['sendAudioFromURL', args]),
            { id: 'msg' }
        ),
        sendImageFromFile: async (...args: unknown[]) => (
            calls.push(['sendImageFromFile', args]),
            { id: 'msg' }
        ),
        sendImageFromURL: async (...args: unknown[]) => (
            calls.push(['sendImageFromURL', args]),
            { id: 'msg' }
        ),
        sendVideoFromFile: async (...args: unknown[]) => (
            calls.push(['sendVideoFromFile', args]),
            { id: 'msg' }
        ),
        sendVideoFromURL: async (...args: unknown[]) => (
            calls.push(['sendVideoFromURL', args]),
            { id: 'msg' }
        ),
        sendStickerFromFile: async (...args: unknown[]) => (
            calls.push(['sendStickerFromFile', args]),
            { id: 'msg' }
        ),
        sendStickerFromURL: async (...args: unknown[]) => (
            calls.push(['sendStickerFromURL', args]),
            { id: 'msg' }
        ),
        sendCutoutSticker: async (...args: unknown[]) => (
            calls.push(['sendCutoutSticker', args]),
            { id: 'msg' }
        ),
        sendMusicCard: async (...args: unknown[]) => (
            calls.push(['sendMusicCard', args]),
            { id: 'msg' }
        ),
        stickerTray: async () => (calls.push(['stickerTray', []]), { tray: [] }),
        sendReaction: async (...args: unknown[]) => (calls.push(['sendReaction', args]), true),
        unsend: async (...args: unknown[]) => (calls.push(['unsend', args]), true),
        sendSeen: async (...args: unknown[]) => (calls.push(['sendSeen', args]), true),
        markUnread: async (...args: unknown[]) => (calls.push(['markUnread', args]), true),
        expose: async () => (calls.push(['expose', []]), { status: 'ok' }),
        markOnline: async (...args: unknown[]) => (
            calls.push(['markOnline', args]),
            { foreground: {} }
        ),
        typingEffect: async (...args: unknown[]) => (
            calls.push(['typingEffect', args]),
            { started: {} }
        ),
        reactionEffect: async (...args: unknown[]) => (
            calls.push(['reactionEffect', args]),
            { status: 'ok' }
        ),
        instants: {
            history: async (...args: unknown[]) => (
                calls.push(['instantHistory', args]),
                { edges: [] }
            ),
            send: async (...args: unknown[]) => (
                calls.push(['sendInstant', args]),
                { status: 'ok' }
            ),
            delete: async (...args: unknown[]) => (calls.push(['deleteInstant', args]), true)
        }
    }) as unknown as IGClient

describe('public message helpers', () => {
    it('delegate to the matching client methods', async () => {
        const calls: Call[] = []
        const client = fakeClient(calls)
        const to = { threadId: 123 }
        const result = { id: 'msg' }

        assert.deepEqual(await send(client, to, { type: 'text', text: 'oi' }), result)
        assert.deepEqual(await sendText(client, to, 'oi'), result)
        assert.deepEqual(await sendReply(client, to, 'm-1', 'resposta'), result)
        assert.deepEqual(await sendAudioFromFile(client, to, './voz.m4a'), result)
        assert.deepEqual(await sendAudioFromURL(client, to, 'https://exemplo.com/voz.mp3'), result)
        assert.deepEqual(await sendImageFromFile(client, to, './foto.jpg'), result)
        assert.deepEqual(await sendImageFromURL(client, to, 'https://exemplo.com/foto.jpg'), result)
        assert.deepEqual(await sendVideoFromFile(client, to, './video.mp4'), result)
        assert.deepEqual(
            await sendVideoFromURL(client, to, 'https://exemplo.com/video.mp4'),
            result
        )
        assert.deepEqual(await sendStickerFromFile(client, to, './s.png'), result)
        assert.deepEqual(await sendStickerFromURL(client, to, 'https://e.com/s.png'), result)
        assert.deepEqual(await sendCutoutSticker(client, to, 'sticker-1'), result)
        assert.deepEqual(await sendMusicCard(client, to, 'audio-1'), result)
        assert.deepEqual(await stickerTray(client), { tray: [] })
        assert.equal(await sendReaction(client, 123, 'm-1', '❤', 'created'), true)
        assert.equal(await unsend(client, 123, 'm-1'), true)
        assert.equal(await sendSeen(client, 123, 'm-1'), true)
        assert.equal(await markUnread(client, 123), true)
        assert.deepEqual(await expose(client), { status: 'ok' })
        await markOnline(client)
        await typingEffect(client, 123)
        await reactionEffect(client, 123, 'm-1')
        assert.deepEqual(await instantHistory(client, 3, 'cursor'), { edges: [] })
        assert.deepEqual(await sendInstant(client, './snap.jpg', { audience: 'all' }), {
            status: 'ok'
        })
        assert.equal(await deleteInstant(client, 'media-1'), true)

        assert.deepEqual(
            calls.map(([name]) => name),
            [
                'send',
                'sendText',
                'sendReply',
                'sendAudioFromFile',
                'sendAudioFromURL',
                'sendImageFromFile',
                'sendImageFromURL',
                'sendVideoFromFile',
                'sendVideoFromURL',
                'sendStickerFromFile',
                'sendStickerFromURL',
                'sendCutoutSticker',
                'sendMusicCard',
                'stickerTray',
                'sendReaction',
                'unsend',
                'sendSeen',
                'markUnread',
                'expose',
                'markOnline',
                'typingEffect',
                'reactionEffect',
                'instantHistory',
                'sendInstant',
                'deleteInstant'
            ]
        )
        assert.deepEqual(calls[2][1], [to, 'm-1', 'resposta', {}])
        assert.deepEqual(calls.at(-3)?.[1], [3, 'cursor'])
        assert.deepEqual(calls.at(-2)?.[1], ['./snap.jpg', { audience: 'all' }])
    })
})
