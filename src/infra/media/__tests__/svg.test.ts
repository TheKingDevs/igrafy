import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildAnimatedStorySvg, buildStorySvg, escapeXml } from '@infra/media/svg.js'

describe('SVG story helpers', () => {
    it('escapes untrusted caption text and embeds image bytes', () => {
        const svg = buildStorySvg(
            { data: Buffer.from([0xff, 0xd8, 0xff]), mimeType: 'image/jpeg', size: [10, 10] },
            { caption: '<script>alert("x")</script>' }
        )
        assert.match(svg, /data:image\/jpeg;base64,/)
        assert.ok(!svg.includes('<script>'))
        assert.match(svg, /&lt;script&gt;/)
    })

    it('adds a timed fade for animated stories', () => {
        const svg = buildAnimatedStorySvg(
            { path: '/tmp/clip.jpg', duration: 3, size: [720, 1280] },
            { caption: 'Olá' }
        )
        assert.match(svg, /dur="3s"/)
        assert.match(svg, /repeatCount="indefinite"/)
        assert.equal(escapeXml('a&b<c>\'d"'), 'a&amp;b&lt;c&gt;&apos;d&quot;')
    })
})
