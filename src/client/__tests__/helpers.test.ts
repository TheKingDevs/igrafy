import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { IGClient } from '../IGClient.js'
import {
    expose,
    markOnline,
    reactionEffect,
    recognigEffect,
    send,
    sendAudioFromFile,
    sendAudioFromURL,
    sendCutoutSticker,
    sendReply,
    sendStickerFromFile,
    sendStickerFromURL,
    sendText,
    typingEffect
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
        recognigEffect: async (...args: unknown[]) => (
            calls.push(['recognigEffect', args]),
            { status: 'ok' }
        )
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

        assert.deepEqual(
            calls.map(([name]) => name),
            ['send', 'sendText', 'sendReply', 'sendAudioFromFile', 'sendAudioFromURL']
        )
        assert.deepEqual(calls[2][1], [to, 'm-1', 'resposta', {}])

        assert.deepEqual(await sendStickerFromFile(client, to, './s.png'), result)
        assert.deepEqual(await sendStickerFromURL(client, to, 'https://e.com/s.png'), result)
        assert.deepEqual(await sendCutoutSticker(client, to, 'sticker-1'), result)
        assert.deepEqual(await expose(client), { status: 'ok' })
        await markOnline(client)
        await typingEffect(client, 123)
        await reactionEffect(client, 123, 'm-1')
        await recognigEffect(client, 123, 'm-1')

        assert.deepEqual(
            calls.slice(5).map(([name]) => name),
            [
                'sendStickerFromFile',
                'sendStickerFromURL',
                'sendCutoutSticker',
                'expose',
                'markOnline',
                'typingEffect',
                'reactionEffect',
                'recognigEffect'
            ]
        )
    })
})
