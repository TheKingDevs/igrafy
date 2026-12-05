import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { RequestContext } from '@infra/http/private-api.js'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import { RuploadClient } from '@infra/media/rupload-client.js'

describe('RuploadClient', () => {
    it('sends the audio attachment type on both the probe and the upload', async () => {
        const calls: Array<{ method: string; headers: Record<string, string> }> = []
        const fetchImpl: typeof fetch = async (_input, init) => {
            calls.push({
                method: init?.method ?? 'GET',
                headers: Object.fromEntries(
                    Object.entries(init?.headers ?? {}).map(([name, value]) => [
                        name,
                        String(value)
                    ])
                )
            })
            return new Response(init?.method === 'POST' ? '{"media_id":123}' : '{"offset":0}', {
                status: 200
            })
        }
        const context = {
            authorization: 'Bearer token',
            userId: '42',
            userAgent: 'agent',
            igURur: 'rur',
            mid: 'mid',
            device: IG_DEFAULT_DEVICE,
            fetchImpl
        } as unknown as RequestContext

        const mediaId = await new RuploadClient(context).upload(
            'audio',
            Buffer.from([0, 1, 2, 3]),
            'upload_0_1',
            { mimeType: 'audio/mp4' }
        )

        assert.equal(mediaId, '123')
        assert.deepEqual(
            calls.map((call) => call.method),
            ['GET', 'POST']
        )
        for (const call of calls) {
            assert.equal(call.headers.audio_type, 'FILE_ATTACHMENT')
        }
        assert.equal(calls[1].headers['x-entity-type'], 'audio/mp4')
    })
})
