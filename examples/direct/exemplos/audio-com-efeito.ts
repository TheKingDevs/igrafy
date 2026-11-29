import { createFfmpegRecordingEffect, IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })
const effect = createFfmpegRecordingEffect({ effect: 'robot' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID!)

    const threadId = Number(process.env.IG_THREAD_ID ?? 0)
    const audioPath = process.env.IG_AUDIO_PATH ?? './voz.m4a'

    // The adapter decodes the take, applies the effect and re-encodes it as AAC.
    const result = await client.sendAudioFromFile({ threadId }, audioPath, {
        recordingEffect: effect
    })
    console.log(`Áudio enviado: ${result.id}`)
}

void main()
