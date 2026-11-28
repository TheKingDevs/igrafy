import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { IGClient } from '../IGClient.js'
import { send, sendAudioFromFile, sendAudioFromURL, sendReply, sendText } from '../helpers.js'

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
    })
})
