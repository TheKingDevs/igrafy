import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createNoopLogger } from '../../application/ports/logger.js'
import { IGClient } from '../../client/IGClient.js'
import {
    CaptchaChallengeRequired,
    ClientThrottledError,
    errorFromResponse
} from '../../domain/errors.js'
import { MemorySessionStore } from '../../infrastructure/session/session-store.js'
import { IG_APP_SETTINGS, IG_DEFAULT_APP_VERSION } from '../../infrastructure/config/constants.js'
import { encodeShortcode } from '../../utils/id.js'
import { ReferenceExtras } from '../../compatibility/reference-extras.js'
import { setCaptchaHandler, captchaResolve } from '../captcha.js'
import { generateMutationToken } from '../client-helpers.js'
import { extractDirectMessage, extractMediaV1 } from '../extractors.js'
import { calcCrop, calcResize, readImageSize } from '../image.js'
import { readVarint, writePingreqPacket, writeVarint } from '../protocol.js'
import { dumpSettings, getSettings, loadSettings, setApp } from '../settings.js'
import { shareCodeFromUrl, shareInfo, shareInfoByUrl } from '../share.js'
import { StoryBuilder } from '../story.js'
import { iterPaginated } from '../utils.js'

const client = (): IGClient =>
    new IGClient(
        { sessionStore: new MemorySessionStore(), realtime: { autoConnect: false } },
        createNoopLogger()
    )

describe('reference parity layer', () => {
    it('covers every reference exception name', async () => {
        const errors = (await import('../../domain/errors.js')) as unknown as Record<
            string,
            unknown
        >
        for (const name of [
            'CaptchaChallengeRequired',
            'SecondaryAccountError',
            'IsRegulatedC18Error',
            'VideoConfigureStoryError',
            'ChallengeSelfieCaptcha',
            'UnsupportedSettingValue'
        ]) {
            assert.equal(typeof errors[name], 'function')
        }
        assert.ok(
            errorFromResponse(429, { message: 'Too many requests' }) instanceof ClientThrottledError
        )
        assert.equal(
            errorFromResponse(429, { message: 'Too many requests' }).message,
            'Too many requests'
        )
    })

    it('ships all six app profiles and the exact default version', () => {
        assert.equal(Object.keys(IG_APP_SETTINGS).length, 6)
        assert.equal(IG_DEFAULT_APP_VERSION, '449.0.0.52.84')
        assert.equal(IG_APP_SETTINGS['385.0.0.47.74'].versionCode, '378906843')
    })

    it('normalizes media and Direct payloads', () => {
        const media = extractMediaV1({
            pk: 42,
            media_type: 1,
            user: { pk: 7, username: 'teste' },
            caption: { text: 'ola' },
            image_versions2: {
                candidates: [{ url: 'https://example.com/a.jpg', width: 10, height: 10 }]
            },
            video_versions: [{ url: 'https://example.com/a.mp4', width: 20, height: 10 }],
            usertags: { in: [{ user: { pk: 8, username: 'amigo' }, position: [0.5, 0.5] }] }
        })
        assert.equal((media.user as { pk: number }).pk, 7)
        assert.equal(media.caption_text, 'ola')
        assert.equal(media.thumbnail_url, 'https://example.com/a.jpg')
        assert.equal(media.video_url, 'https://example.com/a.mp4')
        assert.equal((media.usertags as unknown[]).length, 1)

        const message = extractDirectMessage({
            item_id: 'msg-1',
            user_id: '7',
            timestamp: '1700000000000000',
            text: 'oi'
        })
        assert.equal(message.id, 'msg-1')
        assert.ok(message.timestamp instanceof Date)
    })

    it('decodes share codes and URLs', () => {
        const code = Buffer.from('highlight:17988089629383770').toString('base64')
        assert.deepEqual(shareInfo(code), { type: 'highlight', pk: '17988089629383770' })
        assert.equal(shareCodeFromUrl('https://www.instagram.com/reel/ABC/?igsh=x'), 'ABC')
        assert.deepEqual(shareInfoByUrl(`https://instagram.com/stories/a/${code}`), {
            type: 'highlight',
            pk: '17988089629383770'
        })
    })

    it('computes image geometry without native codecs', () => {
        assert.deepEqual(calcResize([720, 1280], [1080, 1920]), [720, 1280])
        assert.deepEqual(calcResize(null, [10, 10], [100, 100]), [100, 100])
        const crop = calcCrop(9 / 16, [100, 100])
        assert.equal(crop.height, 100)
        assert.ok(crop.width <= 57)
        const png = Buffer.alloc(24)
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png)
        png.writeUInt32BE(640, 16)
        png.writeUInt32BE(1138, 20)
        assert.deepEqual(readImageSize(png), [640, 1138])
        assert.deepEqual(StoryBuilder.fitSize([100, 100]), [720, 720])
    })

    it('uses injected captcha handlers and reports missing ones', async () => {
        const instance = client()
        setCaptchaHandler(instance, async (details) => `token-${details.site_key ?? ''}`)
        assert.equal(await captchaResolve(instance, { site_key: 'abc' }), 'token-abc')
        setCaptchaHandler(instance, null)
        await assert.rejects(() => captchaResolve(instance, {}), CaptchaChallengeRequired)
    })

    it('serializes settings through the typed session', async () => {
        const instance = client()
        assert.equal(setApp(instance, '385.0.0.47.74'), true)
        assert.equal(instance.appVersion, '385.0.0.47.74')
        const directory = await mkdtemp(join(tmpdir(), 'igrafy-parity-'))
        try {
            const path = join(directory, 'settings.json')
            assert.equal(await dumpSettings(instance, path), true)
            const loaded = await loadSettings(instance, path, true)
            assert.equal(
                (loaded.deviceSettings as { appVersion: string }).appVersion,
                '385.0.0.47.74'
            )
            assert.equal(getSettings(instance).locale, 'en_US')
        } finally {
            await rm(directory, { recursive: true, force: true })
        }
    })

    it('implements compact protocol primitives', () => {
        assert.deepEqual([...writeVarint(300)], [0xac, 0x02])
        assert.equal(readVarint(Uint8Array.from([0xac, 0x02])).value, 300n)
        assert.deepEqual([...writePingreqPacket()], [0xc0, 0x00])
    })

    it('iterates paginated pages with a stable cursor', async () => {
        const pages: Array<{ items: number[]; nextCursor: string | null }> = [
            { items: [1, 2], nextCursor: 'a' },
            { items: [2, 3], nextCursor: 'a' }
        ]
        const values: number[] = []
        for await (const value of iterPaginated(
            async () => pages.shift() ?? { items: [], nextCursor: null },
            3,
            2,
            null,
            (item) => item
        )) {
            values.push(value)
        }
        assert.deepEqual(values, [1, 2, 3])
    })

    it('exposes reference-only names as client methods', () => {
        const instance = client()
        const extras = new ReferenceExtras(instance)
        assert.equal(extras.mediaCodeFromPk('1'), encodeShortcode('1'))
        assert.equal(typeof extras.getSettings(), 'object')
        assert.equal(typeof extras.shareInfo, 'function')
        assert.equal(generateMutationToken().length > 18, true)
    })
})
