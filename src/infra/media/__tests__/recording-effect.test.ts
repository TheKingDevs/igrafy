import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyRecordingEffect, createFfmpegRecordingEffect } from '@infra/media/recording-effect.js'
import { UnsupportedError } from '@domain/errors.js'

const makeWav = (samples: readonly number[]): Uint8Array => {
    const bytes = Buffer.allocUnsafe(44 + samples.length * 2)
    bytes.write('RIFF', 0, 'ascii')
    bytes.writeUInt32LE(36 + samples.length * 2, 4)
    bytes.write('WAVE', 8, 'ascii')
    bytes.write('fmt ', 12, 'ascii')
    bytes.writeUInt32LE(16, 16)
    bytes.writeUInt16LE(1, 20)
    bytes.writeUInt16LE(1, 22)
    bytes.writeUInt32LE(44100, 24)
    bytes.writeUInt32LE(88200, 28)
    bytes.writeUInt16LE(2, 32)
    bytes.writeUInt16LE(16, 34)
    bytes.write('data', 36, 'ascii')
    bytes.writeUInt32LE(samples.length * 2, 40)
    samples.forEach((sample, index) => bytes.writeInt16LE(sample, 44 + index * 2))
    return Uint8Array.from(bytes)
}

const readWavSamples = (data: Uint8Array): Int16Array => {
    const bytes = Buffer.from(data)
    const count = (bytes.length - 44) / 2
    const samples = new Int16Array(count)
    for (let index = 0; index < count; index += 1) {
        samples[index] = bytes.readInt16LE(44 + index * 2)
    }
    return samples
}

describe('recording effects', () => {
    it('speeds up PCM WAV with the chipmunk effect', async () => {
        const samples = Array.from({ length: 2000 }, (_, index) => Math.sin(index / 12) * 20000)
        const output = await applyRecordingEffect('chipmunk', {
            data: makeWav(samples),
            mimeType: 'audio/wav'
        })
        assert.equal(output.mimeType, 'audio/wav')
        assert.equal(output.fileName, 'voice-effect.wav')
        assert.ok(readWavSamples(output.data).length < samples.length)
    })

    it('accepts the Instagram UI effect names as local presets', async () => {
        const samples = Array.from({ length: 2000 }, (_, index) => Math.sin(index / 12) * 20000)
        const output = await applyRecordingEffect('princess', {
            data: makeWav(samples),
            mimeType: 'audio/wav'
        })
        assert.ok(readWavSamples(output.data).length < samples.length)
    })

    it('changes samples with the robot effect', async () => {
        const samples = Array.from({ length: 1000 }, (_, index) => (index % 3) * 9000 - 9000)
        const output = await applyRecordingEffect('robot', {
            data: makeWav(samples),
            mimeType: 'audio/wav'
        })
        const transformed = readWavSamples(output.data)
        assert.equal(transformed.length, samples.length)
        assert.notDeepEqual(Array.from(transformed), samples)
    })

    it('rejects compressed audio for built-in effects', async () => {
        await assert.rejects(
            () =>
                applyRecordingEffect('echo', {
                    data: Uint8Array.from([1, 2, 3, 4]),
                    mimeType: 'audio/mp4'
                }),
            UnsupportedError
        )
    })

    it('delegates to an injected adapter', async () => {
        const replacement = makeWav([1, 2, 3])
        const adapter = {
            name: 'custom-effect',
            apply: async (input: { readonly effect: string }) => ({
                data: replacement,
                mimeType: 'audio/mp4',
                fileName: `voice-${input.effect}.m4a`
            })
        }
        const output = await applyRecordingEffect(adapter, {
            data: makeWav([4, 5, 6]),
            mimeType: 'audio/mp4'
        })
        assert.deepEqual(output.data, replacement)
        assert.equal(output.fileName, 'voice-custom-effect.m4a')
    })

    it('exposes an ffmpeg adapter configured with a built-in effect', () => {
        const adapter = createFfmpegRecordingEffect({ effect: 'deep' })
        assert.equal(adapter.name, 'ffmpeg:deep')
    })
})
