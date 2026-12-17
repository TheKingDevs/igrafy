import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { jpegBytes, mp4Bytes, pngBytes, gifBytes, webpBytes } from '../../../__tests__/factories.js'
import {
    computeWaveform,
    defaultWaveform,
    extensionForMime,
    mimeTypeFor,
    parseMp4CoverArt,
    parseImageDimensions,
    parseMp4Metadata,
    resolveMedia,
    safeFilename,
    sniffMimeType
} from '@infra/media/media.js'

describe('media helpers', () => {
    it('detects mime types from filenames and magic bytes', () => {
        assert.equal(mimeTypeFor('voice.M4A'), 'audio/mp4')
        assert.equal(mimeTypeFor('foto.webp'), 'image/webp')
        assert.equal(mimeTypeFor('contrato.PDF'), 'application/pdf')
        assert.equal(extensionForMime('application/pdf; charset=binary'), 'pdf')
        assert.equal(sniffMimeType(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'image/jpeg')
        assert.equal(sniffMimeType(Buffer.from([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70])), 'video/mp4')
        assert.equal(sniffMimeType(Buffer.from('%PDF-1.7')), 'application/pdf')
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

    it('reduces untrusted names to a single safe segment', () => {
        assert.equal(safeFilename('../../etc/passwd'), 'passwd')
        assert.equal(safeFilename('..\\..\\windows\\evil.exe'), 'evil.exe')
        assert.equal(safeFilename('..'), 'media.bin')
        assert.equal(safeFilename('a\u0000b.pdf'), 'ab.pdf')
        assert.equal(safeFilename('a\u202Eb.pdf'), 'ab.pdf')
        assert.equal(safeFilename('CON.txt'), '_CON.txt')
        assert.equal(safeFilename('contrato.pdf'), 'contrato.pdf')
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

    it('blocks local paths and private URLs in URL-based helpers', async () => {
        await assert.rejects(
            resolveMedia('file:///etc/passwd', fetch, { allowLocalPaths: false }),
            /Unsupported media scheme/
        )
        await assert.rejects(
            resolveMedia('/etc/passwd', fetch, { allowLocalPaths: false }),
            /Local paths are not allowed/
        )
        await assert.rejects(
            resolveMedia('http://169.254.169.254/latest/meta-data/', fetch, {
                allowLocalPaths: false
            }),
            /Private or reserved host/
        )
    })

    it('caps downloaded response bodies and rejects non-media content types', async () => {
        const large: typeof fetch = async () =>
            new Response('a'.repeat(512), {
                status: 200,
                headers: { 'content-type': 'audio/mpeg' }
            })
        await assert.rejects(
            resolveMedia('https://example.com/payload.bin', large, {
                allowLocalPaths: false,
                maxBytes: 64
            }),
            /exceeded 64 bytes/
        )
        const invalidType: typeof fetch = async () =>
            new Response('conteudo', {
                status: 200,
                headers: { 'content-type': 'application/x-msdownload' }
            })
        await assert.rejects(
            resolveMedia('https://example.com/payload.bin', invalidType, {
                allowLocalPaths: false
            }),
            /Unsupported media content type/
        )
    })

    it('cancels the body when content-length exceeds the cap', async () => {
        let cancelled = false
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                controller.enqueue(new Uint8Array(1024))
            },
            cancel() {
                cancelled = true
            }
        })
        const fetchImpl: typeof fetch = async () =>
            new Response(stream, {
                status: 200,
                headers: { 'content-type': 'video/mp4', 'content-length': '999999' }
            })
        await assert.rejects(
            resolveMedia('https://example.com/video.mp4', fetchImpl, { maxBytes: 64 }),
            /exceeded 64 bytes/
        )
        assert.equal(cancelled, true)
    })

    it('rejects redirects to private hosts and https downgrades', async () => {
        const toPrivate: typeof fetch = async () =>
            new Response(null, {
                status: 302,
                headers: { location: 'http://169.254.169.254/latest/meta-data/' }
            })
        await assert.rejects(
            resolveMedia('https://example.com/a.jpg', toPrivate),
            /Private or reserved host/
        )
        const downgrade: typeof fetch = async () =>
            new Response(null, {
                status: 302,
                headers: { location: 'http://example.com/a.jpg' }
            })
        await assert.rejects(
            resolveMedia('https://example.com/a.jpg', downgrade),
            /HTTPS downgrade/
        )
    })

    it('rejects media hosts resolving to private addresses (rebinding)', async () => {
        await assert.rejects(
            resolveMedia('https://media.example.test/a.jpg', fetch, {
                resolver: async () => [
                    { address: '93.184.216.34', family: 4 },
                    { address: '10.0.0.5', family: 4 }
                ]
            }),
            /resolves to 10\.0\.0\.5/
        )
    })

    it('aborts a download that stalls without data', async () => {
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('partial'))
            }
        })
        const fetchImpl: typeof fetch = async () =>
            new Response(stream, { status: 200, headers: { 'content-type': 'video/mp4' } })
        await assert.rejects(
            resolveMedia('https://example.com/video.mp4', fetchImpl, { timeoutMs: 30 }),
            /timed out after 30ms/
        )
    })

    it('finds embedded JPEG cover art in MP4 containers', () => {
        const box = (type: string, payload: Buffer): Buffer => {
            const header = Buffer.alloc(8)
            header.writeUInt32BE(payload.length + 8)
            header.write(type, 4, 'latin1')
            return Buffer.concat([header, payload])
        }
        const jpeg = jpegBytes(320, 240)
        const data = box('data', Buffer.concat([Buffer.alloc(4), jpeg]))
        // `meta` is a full box: four version/flag bytes precede its children.
        const meta = box('meta', Buffer.concat([Buffer.alloc(4), box('ilst', box('covr', data))]))
        const mp4 = box('moov', box('udta', meta))
        const cover = parseMp4CoverArt(mp4)
        assert.equal(cover?.mimeType, 'image/jpeg')
        assert.deepEqual([...(cover?.data ?? [])], [...jpeg])
    })

    it('reads real image dimensions from JPEG/PNG/WebP/GIF headers', () => {
        assert.deepEqual(parseImageDimensions(jpegBytes(1080, 1350)), {
            width: 1080,
            height: 1350,
            mimeType: 'image/jpeg'
        })
        assert.deepEqual(parseImageDimensions(pngBytes(720, 900)), {
            width: 720,
            height: 900,
            mimeType: 'image/png'
        })
        assert.deepEqual(parseImageDimensions(webpBytes(640, 480)), {
            width: 640,
            height: 480,
            mimeType: 'image/webp'
        })
        assert.deepEqual(parseImageDimensions(gifBytes(480, 270)), {
            width: 480,
            height: 270,
            mimeType: 'image/gif'
        })
        assert.equal(parseImageDimensions(Buffer.from('not an image')), undefined)
        assert.equal(sniffMimeType(gifBytes()), 'image/gif')
    })

    it('reads mvhd/tkhd v0 and v1 with fractional duration', () => {
        for (const mvhdVersion of [0, 1] as const) {
            for (const tkhdVersion of [0, 1] as const) {
                const metadata = parseMp4Metadata(
                    mp4Bytes({
                        width: 720,
                        height: 1280,
                        durationMs: 12_500,
                        mvhdVersion,
                        tkhdVersion
                    })
                )
                assert.equal(metadata.width, 720)
                assert.equal(metadata.height, 1280)
                assert.equal(metadata.durationMs, 12_500)
            }
        }
    })

    it('reads mp4 metadata and builds reference-style waveforms', () => {
        const metadata = parseMp4Metadata(Buffer.alloc(32))
        assert.deepEqual(metadata, {})
        assert.equal(defaultWaveform().length, 70)
        assert.equal(
            computeWaveform(Buffer.alloc(2048, 128)).every((value) => value >= 0 && value <= 1),
            true
        )
    })
})
