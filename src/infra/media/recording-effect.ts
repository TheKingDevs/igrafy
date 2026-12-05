import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UnsupportedError } from '../../domain/errors.js'
import { IG_INSTAGRAM_VOICE_EFFECTS } from '../../domain/types/message.js'
import type {
    IGRecordingEffectAdapter,
    IGRecordingEffectInput,
    IGRecordingEffectName,
    IGRecordingEffectOutput,
    IGNativeVoiceEffectName
} from '../../domain/types/message.js'

interface PcmAudio {
    readonly samples: Int16Array
    readonly sampleRate: number
    readonly channels: number
}

const MAX_PCM_BYTES = 64 * 1024 * 1024
const WAV_HEADER_BYTES = 44

const clampSample = (value: number): number => Math.max(-32768, Math.min(32767, Math.round(value)))

/** Read 16-bit PCM from a canonical WAV container, including extra chunks. */
const readWav = (data: Uint8Array): PcmAudio | undefined => {
    const buffer = Buffer.from(data)
    if (
        buffer.length < 12 ||
        buffer.toString('ascii', 0, 4) !== 'RIFF' ||
        buffer.toString('ascii', 8, 12) !== 'WAVE'
    ) {
        return undefined
    }

    let offset = 12
    let format:
        | { readonly channels: number; readonly sampleRate: number; readonly bits: number }
        | undefined
    let payload: { readonly start: number; readonly length: number } | undefined
    while (offset + 8 <= buffer.length) {
        const id = buffer.toString('ascii', offset, offset + 4)
        const size = buffer.readUInt32LE(offset + 4)
        const start = offset + 8
        if (start + size > buffer.length) return undefined
        if (id === 'fmt ' && size >= 16) {
            if (buffer.readUInt16LE(start) !== 1) return undefined
            format = {
                channels: buffer.readUInt16LE(start + 2),
                sampleRate: buffer.readUInt32LE(start + 4),
                bits: buffer.readUInt16LE(start + 14)
            }
        } else if (id === 'data') {
            payload = { start, length: size }
        }
        offset = start + size + (size % 2)
    }

    if (
        !format ||
        !payload ||
        format.bits !== 16 ||
        format.channels < 1 ||
        format.channels > 8 ||
        format.sampleRate < 8000 ||
        format.sampleRate > 192000
    ) {
        return undefined
    }
    if (payload.length > MAX_PCM_BYTES) {
        throw new UnsupportedError('Recording effect input is too large')
    }

    const count = Math.floor(payload.length / 2)
    const samples = new Int16Array(count)
    for (let index = 0; index < count; index += 1) {
        samples[index] = buffer.readInt16LE(payload.start + index * 2)
    }
    return { samples, sampleRate: format.sampleRate, channels: format.channels }
}

/** Write 16-bit PCM back into a canonical WAV container. */
const writeWav = (audio: PcmAudio): Uint8Array => {
    const payloadBytes = audio.samples.length * 2
    const buffer = Buffer.allocUnsafe(WAV_HEADER_BYTES + payloadBytes)
    buffer.write('RIFF', 0, 'ascii')
    buffer.writeUInt32LE(36 + payloadBytes, 4)
    buffer.write('WAVE', 8, 'ascii')
    buffer.write('fmt ', 12, 'ascii')
    buffer.writeUInt32LE(16, 16)
    buffer.writeUInt16LE(1, 20)
    buffer.writeUInt16LE(audio.channels, 22)
    buffer.writeUInt32LE(audio.sampleRate, 24)
    buffer.writeUInt32LE(audio.sampleRate * audio.channels * 2, 28)
    buffer.writeUInt16LE(audio.channels * 2, 32)
    buffer.writeUInt16LE(16, 34)
    buffer.write('data', 36, 'ascii')
    buffer.writeUInt32LE(payloadBytes, 40)
    for (let index = 0; index < audio.samples.length; index += 1) {
        buffer.writeInt16LE(audio.samples[index], WAV_HEADER_BYTES + index * 2)
    }
    return Uint8Array.from(buffer)
}

const resample = (audio: PcmAudio, factor: number): Int16Array => {
    const frames = Math.floor(audio.samples.length / audio.channels)
    const outputFrames = Math.max(1, Math.floor(frames / factor))
    const result = new Int16Array(outputFrames * audio.channels)
    for (let frame = 0; frame < outputFrames; frame += 1) {
        const sourceFrame = Math.min(frames - 1, Math.floor(frame * factor))
        for (let channel = 0; channel < audio.channels; channel += 1) {
            result[frame * audio.channels + channel] =
                audio.samples[sourceFrame * audio.channels + channel]
        }
    }
    return result
}

type BaseEffect = 'chipmunk' | 'deep' | 'robot' | 'underwater' | 'echo'

/** Map Instagram UI effect names to local DSP approximations. */
const NATIVE_EFFECT_PRESETS: Record<IGNativeVoiceEffectName, BaseEffect> = {
    chipmunk: 'chipmunk',
    demon: 'deep',
    alien: 'robot',
    robot: 'robot',
    underwater: 'underwater',
    stadium: 'echo',
    wobble: 'echo',
    fishbowl: 'underwater',
    goal: 'echo',
    pirate: 'robot',
    autotune: 'robot',
    whisper: 'underwater',
    grandpa: 'deep',
    grandma: 'deep',
    princess: 'chipmunk'
}

const resolveEffect = (name: IGRecordingEffectName): BaseEffect =>
    name === 'deep' || name === 'echo' ? name : NATIVE_EFFECT_PRESETS[name]

const applyPcmEffect = (name: IGRecordingEffectName, audio: PcmAudio): Int16Array => {
    const { samples, sampleRate, channels } = audio
    const base = resolveEffect(name)
    if (base === 'chipmunk') return resample(audio, 1.45)
    if (base === 'deep') return resample(audio, 0.78)

    const result = new Int16Array(samples.length)
    if (base === 'robot') {
        for (let index = 0; index < samples.length; index += 1) {
            const frame = Math.floor(index / channels)
            const carrier = Math.sin((2 * Math.PI * 45 * frame) / sampleRate)
            const quantized = Math.round(samples[index] / 2048) * 2048
            result[index] = clampSample(quantized * (0.6 + 0.4 * carrier))
        }
        return result
    }
    if (base === 'underwater') {
        const state = new Float64Array(channels)
        for (let index = 0; index < samples.length; index += 1) {
            const channel = index % channels
            state[channel] += 0.06 * (samples[index] - state[channel])
            const frame = Math.floor(index / channels)
            const tremolo = 0.9 + 0.1 * Math.sin((2 * Math.PI * 3 * frame) / sampleRate)
            result[index] = clampSample(state[channel] * tremolo)
        }
        return result
    }
    if (base === 'echo') {
        const delay = Math.max(1, Math.floor(sampleRate * 0.18)) * channels
        for (let index = 0; index < samples.length; index += 1) {
            const delayed = index >= delay ? samples[index - delay] * 0.45 : 0
            result[index] = clampSample(samples[index] + delayed)
        }
        return result
    }
    throw new UnsupportedError(`Unknown recording effect: ${name}`)
}

const BUILTIN_EFFECTS: ReadonlyArray<IGRecordingEffectName> = [
    ...IG_INSTAGRAM_VOICE_EFFECTS,
    'deep',
    'echo'
]

const isBuiltinEffect = (value: string): value is IGRecordingEffectName =>
    (BUILTIN_EFFECTS as ReadonlyArray<string>).includes(value)

/**
 * Apply a local effect before upload. Built-in effects work on PCM WAV;
 * compressed formats require a custom adapter that decodes and re-encodes.
 */
export const applyRecordingEffect = async (
    effect: string | IGRecordingEffectAdapter,
    input: Omit<IGRecordingEffectInput, 'effect'>
): Promise<IGRecordingEffectOutput> => {
    if (typeof effect !== 'string') {
        return effect.apply({ ...input, effect: effect.name })
    }
    if (!isBuiltinEffect(effect)) {
        throw new UnsupportedError(`Unknown recording effect: ${effect}`)
    }
    const audio = readWav(input.data)
    if (!audio) {
        throw new UnsupportedError(
            `Recording effect "${effect}" needs PCM WAV input; use createFfmpegRecordingEffect() for compressed audio`
        )
    }
    return {
        data: writeWav({ ...audio, samples: applyPcmEffect(effect, audio) }),
        mimeType: 'audio/wav',
        fileName: 'voice-effect.wav'
    }
}

const runFfmpeg = (command: string, args: readonly string[]): Promise<void> =>
    new Promise<void>((resolve, reject) => {
        const child = spawn(command, [...args], { shell: false })
        let stderr = ''
        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString().slice(0, 2048)
        })
        child.once('error', (error) => {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                reject(new UnsupportedError('Recording effects need an installed ffmpeg binary'))
            } else {
                reject(error)
            }
        })
        child.once('close', (code) => {
            if (code === 0) resolve()
            else reject(new UnsupportedError(`ffmpeg recording effect failed: ${stderr}`))
        })
    })

export interface FfmpegRecordingEffectOptions {
    readonly ffmpegPath?: string
    readonly effect?: IGRecordingEffectName
    readonly sampleRate?: number
}

/**
 * Optional ffmpeg-backed adapter: decodes any format to PCM, applies a
 * built-in effect, then re-encodes as AAC/M4A for the voice upload.
 */
export const createFfmpegRecordingEffect = (
    options: FfmpegRecordingEffectOptions = {}
): IGRecordingEffectAdapter => {
    const effect = options.effect ?? 'chipmunk'
    if (!isBuiltinEffect(effect)) throw new UnsupportedError(`Unknown recording effect: ${effect}`)
    const sampleRate = options.sampleRate ?? 44100
    const command = options.ffmpegPath ?? 'ffmpeg'
    return {
        name: `ffmpeg:${effect}`,
        apply: async (input: IGRecordingEffectInput): Promise<IGRecordingEffectOutput> => {
            const directory = await mkdtemp(join(tmpdir(), 'igrafy-recording-'))
            try {
                const source = join(directory, 'source')
                const raw = join(directory, 'raw.pcm')
                const processed = join(directory, 'processed.pcm')
                const output = join(directory, 'voice.m4a')
                await writeFile(source, input.data, { mode: 0o600 })
                await runFfmpeg(command, [
                    '-y',
                    '-i',
                    source,
                    '-f',
                    's16le',
                    '-acodec',
                    'pcm_s16le',
                    '-ar',
                    String(sampleRate),
                    '-ac',
                    '1',
                    raw
                ])
                const decoded = await readFile(raw)
                if (decoded.length > MAX_PCM_BYTES || decoded.length < 2) {
                    throw new UnsupportedError('Recording effect input is too large or empty')
                }
                const samples = new Int16Array(decoded.length / 2)
                for (let index = 0; index < samples.length; index += 1) {
                    samples[index] = decoded.readInt16LE(index * 2)
                }
                const transformed = applyPcmEffect(effect, {
                    samples,
                    sampleRate,
                    channels: 1
                })
                const encoded = Buffer.allocUnsafe(transformed.length * 2)
                for (let index = 0; index < transformed.length; index += 1) {
                    encoded.writeInt16LE(transformed[index], index * 2)
                }
                await writeFile(processed, encoded, { mode: 0o600 })
                await runFfmpeg(command, [
                    '-y',
                    '-f',
                    's16le',
                    '-ar',
                    String(sampleRate),
                    '-ac',
                    '1',
                    '-i',
                    processed,
                    '-c:a',
                    'aac',
                    '-b:a',
                    '64k',
                    output
                ])
                return {
                    data: Uint8Array.from(await readFile(output)),
                    mimeType: 'audio/mp4',
                    fileName: 'voice.m4a'
                }
            } finally {
                await rm(directory, { recursive: true, force: true })
            }
        }
    }
}
