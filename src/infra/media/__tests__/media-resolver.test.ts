import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { MediaResolver } from '@infra/media/media-resolver.js'

const fetchWith = (handler: (url: string, init: RequestInit) => Promise<Response>) => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input)
        calls.push({ url, init })
        return handler(url, init)
    }) as typeof fetch
    return { fetchImpl, calls }
}

describe('MediaResolver', () => {
    it('resolves in-memory bytes, sniffing the MIME type', async () => {
        const resolver = new MediaResolver()
        const resolved = await resolver.resolve(Buffer.from([0xff, 0xd8, 0xff, 0x01]))
        assert.equal(resolved.mimeType, 'image/jpeg')
        assert.equal(resolved.filename, 'media.bin')
        assert.equal(resolved.data.length, 4)
    })

    it('applies mimeType and filename overrides to bytes', async () => {
        const resolver = new MediaResolver()
        const resolved = await resolver.resolve(Buffer.from('hello'), {
            mimeType: 'image/png',
            filename: 'custom.png'
        })
        assert.equal(resolved.mimeType, 'image/png')
        assert.equal(resolved.filename, 'custom.png')
    })

    it('downloads a URL through the injected fetch with redirect handling', async () => {
        const { fetchImpl, calls } = fetchWith(async (url) => {
            if (url === 'https://cdn.example.test/clip.mp4') {
                return new Response('video-bytes', {
                    status: 302,
                    headers: { location: 'https://cdn.example.test/clip-final.mp4' }
                })
            }
            return new Response('video-bytes', {
                headers: { 'content-type': 'video/mp4' }
            })
        })
        const resolver = new MediaResolver(fetchImpl)
        const resolved = await resolver.resolve('https://cdn.example.test/clip.mp4')
        assert.equal(resolved.mimeType, 'video/mp4')
        assert.equal(resolved.filename, 'clip-final.mp4')
        assert.equal(resolved.data.toString(), 'video-bytes')
        assert.equal(calls[0]?.init.redirect, 'manual')
    })

    it('rejects private hosts and unsupported content types for URLs', async () => {
        const { fetchImpl } = fetchWith(async () => new Response('x'))
        const resolver = new MediaResolver(fetchImpl)
        await assert.rejects(resolver.resolve('http://127.0.0.1/secret.jpg'), /Private/)
        const html = fetchWith(
            async () => new Response('<html/>', { headers: { 'content-type': 'text/html' } })
        )
        await assert.rejects(
            new MediaResolver(html.fetchImpl).resolve('https://example.com/page'),
            /Unsupported media content type/
        )
    })

    it('resolves a local path, keeping the image/jpeg fallback', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-resolver-'))
        try {
            const path = join(folder, 'photo.unknown')
            await writeFile(path, Buffer.from('not-an-image'))
            const resolver = new MediaResolver()
            const resolved = await resolver.resolve(path)
            assert.equal(resolved.mimeType, 'image/jpeg')
            assert.equal(resolved.filename, 'photo.unknown')
            assert.equal(await readFile(path, 'utf8'), resolved.data.toString())
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('rejects unsupported schemes', async () => {
        const resolver = new MediaResolver()
        await assert.rejects(resolver.resolve('file:///etc/passwd'), /Unsupported media scheme/)
    })
})
