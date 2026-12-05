import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { crc32, cropPngBytes, decodePng, encodePng, renderPngPoster } from '@infra/media/png.js'

describe('PNG helpers', () => {
    it('round-trips RGBA pixels through zlib-only encoding', () => {
        const rgba = new Uint8Array([
            255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 255, 255, 255, 255
        ])
        const encoded = encodePng(2, 2, rgba)
        const decoded = decodePng(encoded)
        assert.deepEqual([decoded.width, decoded.height], [2, 2])
        assert.deepEqual([...decoded.rgba], [...rgba])
    })

    it('crops a decoded PNG to a rectangle', () => {
        const rgba = new Uint8Array(16 * 4).fill(255)
        rgba[0] = 1
        rgba[(3 * 4 + 2) * 4] = 2
        const cropped = cropPngBytes(encodePng(4, 4, rgba), { x: 2, y: 3, width: 2, height: 1 })
        const decoded = decodePng(cropped)
        assert.deepEqual([decoded.width, decoded.height], [2, 1])
        assert.equal(decoded.rgba[0], 2)
    })

    it('renders deterministic posters with text and rejects malformed data', () => {
        const poster = renderPngPoster(120, 200, { text: 'IGRAFY', color: '#ffffff' })
        assert.equal(decodePng(poster).rgba.length, 120 * 200 * 4)
        assert.equal(crc32(Buffer.from('hello')), 0x3610a686)
        assert.throws(() => decodePng(Buffer.from('not a png')))
    })
})
