import { createFfmpegRecordingEffect, IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID!)

    const threadId = Number(process.env.IG_THREAD_ID ?? 0)
    const audioPath = process.env.IG_AUDIO_PATH ?? './voz.m4a'

    // UI names are local approximations; M4A needs the ffmpeg adapter.
    const resultado = await client.sendAudioFromFile({ threadId }, audioPath, {
        voiceEffect: createFfmpegRecordingEffect({ effect: 'robot' })
    })
    console.log(`Áudio com efeito enviado: ${resultado.id}`)

    // WAV PCM 16 bits can use the name directly.
    await client.send(
        '123456',
        { type: 'audio', media: './voz.wav' },
        {
            voiceEffect: 'chipmunk'
        }
    )
}

void main()
