import { IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID!)
    const threadId = Number(process.env.IG_THREAD_ID ?? 0)

    const uploaded = await client.uploadSticker('./sticker.png', { useAiDetection: true })
    await client.sendCutoutSticker({ threadId }, uploaded.stickerPk)

    await client.sendStickerFromFile({ threadId }, './outro-sticker.png')
}

void main()
