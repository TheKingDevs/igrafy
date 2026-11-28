import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
    computeWaveform,
    defaultWaveform,
    mimeTypeFor,
    parseMp4Metadata,
    resolveMedia,
    sniffMimeType
} from '../media.js'

describe('media helpers', () => {
    it('detects mime types from filenames and magic bytes', () => {
        assert.equal(mimeTypeFor('voice.M4A'), 'audio/mp4')
        assert.equal(mimeTypeFor('foto.webp'), 'image/webp')
        assert.equal(sniffMimeType(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'image/jpeg')
        assert.equal(sniffMimeType(Buffer.from([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70])), 'video/mp4')
    })

    it('resolves in-memory media with an explicit mime type', async () => {
        const media = await resolveMedia({
            data: Buffer.from([1, 2, 3]),
            mimeType: 'audio/mp4',
            filename: 'voice.m4a'
        })
        assert.deepEqual([...media.data], [1, 2, 3])
        assert.equal(media.mimeType, 'audio/mp4')
        assert.equal(media.filename, 'voice.m4a')
    })

    it('downloads media from URLs', async () => {
        const fetchImpl: typeof fetch = async () =>
            new Response('conteudo', {
                status: 200,
                headers: { 'content-type': 'audio/mpeg; charset=binary' }
            })
        const media = await resolveMedia('https://example.com/audio.mp3', fetchImpl)
        assert.equal(media.mimeType, 'audio/mpeg')
        assert.equal(media.filename, 'audio.mp3')
        assert.equal(media.data.toString('utf8'), 'conteudo')
    })

    it('reads mp4 metadata and builds aiograpi-style waveforms', () => {
        const metadata = parseMp4Metadata(Buffer.alloc(32))
        assert.deepEqual(metadata, {})
        assert.equal(defaultWaveform().length, 70)
        assert.equal(
            computeWaveform(Buffer.alloc(2048, 128)).every((value) => value >= 0 && value <= 1),
            true
        )
    })
})
