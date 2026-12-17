import assert from 'node:assert/strict'
import { Writable } from 'node:stream'
import { describe, it } from 'node:test'
import { downloadMediaToSink } from '@infra/media/media.js'

const chunkedFetch = (chunks: readonly Buffer[]): typeof fetch =>
    (async () =>
        new Response(
            new ReadableStream({
                start(controller) {
                    for (const chunk of chunks) controller.enqueue(chunk)
                    controller.close()
                }
            }),
            { status: 200, headers: { 'content-type': 'video/mp4' } }
        )) as unknown as typeof fetch

describe('downloadMediaToSink', () => {
    it('streams without the in-memory size cap', async () => {
        const chunks = Array.from({ length: 8 }, () => Buffer.alloc(1024 * 1024, 7))
        const received: Buffer[] = []
        const sink = new Writable({
            highWaterMark: 1024,
            write(chunk: Buffer, _encoding, callback) {
                received.push(Buffer.from(chunk))
                setImmediate(callback)
            }
        })
        const result = await downloadMediaToSink(
            'https://cdn.example.test/video.mp4',
            sink,
            chunkedFetch(chunks)
        )
        assert.equal(result.bytes, 8 * 1024 * 1024)
        assert.equal(Buffer.concat(received).length, result.bytes)
        assert.equal(result.mimeType, 'video/mp4')
        assert.equal(result.filename, 'video.mp4')
    })

    it('honors an explicit maxBytes cap', async () => {
        const sink = new Writable({
            write(_chunk, _encoding, callback) {
                callback()
            }
        })
        await assert.rejects(
            downloadMediaToSink(
                'https://cdn.example.test/video.mp4',
                sink,
                chunkedFetch([Buffer.alloc(2048)]),
                { maxBytes: 1024 }
            ),
            /exceeded 1024 bytes/
        )
    })
})
