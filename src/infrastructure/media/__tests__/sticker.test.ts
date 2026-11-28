import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type {
    PrivateApiPort,
    PrivateRequestOptions
} from '../../../application/ports/private-api.js'
import type { RequestContext } from '../../http/private-api.js'
import { IG_DEFAULT_DEVICE } from '../../config/constants.js'
import { CutoutStickerClient } from '../cutout-sticker-client.js'

describe('CutoutStickerClient', () => {
    it('uploads an image and configures it as a cutout sticker', async () => {
        let uploadUrl = ''
        let uploadHeaders: Record<string, string> = {}
        const fetchImpl: typeof fetch = async (input, init) => {
            uploadUrl = String(input)
            uploadHeaders = Object.fromEntries(
                Object.entries(init?.headers ?? {}).map(([key, value]) => [key, String(value)])
            )
            return new Response('{}', { status: 200 })
        }
        const calls: Array<{ endpoint: string; options?: PrivateRequestOptions }> = []
        const api = {
            headers: (url: string) => ({ Host: new URL(url).host }),
            request: async (endpoint: string, options?: PrivateRequestOptions) => {
                calls.push({ endpoint, options })
                return { media: { pk: '987654321' } }
            }
        } as unknown as PrivateApiPort
        const context = {
            domain: 'i.instagram.com',
            uuids: { uuid: 'uuid-1' },
            userId: '42',
            device: IG_DEFAULT_DEVICE,
            fetchImpl
        } as unknown as RequestContext

        const result = await new CutoutStickerClient(context, api).upload({
            data: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
            mimeType: 'image/png',
            filename: 'sticker.png'
        })

        assert.match(uploadUrl, /^https:\/\/i\.instagram\.com\/rupload_igphoto\//)
        const params = JSON.parse(uploadHeaders['X-Instagram-Rupload-Params'])
        assert.equal(params.media_type, '1')
        assert.equal(params.upload_id, result.uploadId)
        assert.equal(uploadHeaders['X-Entity-Type'], 'image/png')
        assert.equal(calls[0].endpoint, 'media/configure_to_cutout_sticker/')
        assert.equal(calls[0].options?.data?.upload_id, result.uploadId)
        assert.equal(
            calls[0].options?.data?.cutout_sticker_data,
            '{"manual_mask":{"box":[0,0,1,1]}}'
        )
        assert.equal(result.stickerPk, '987654321')
    })
})
