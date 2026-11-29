import { asRecord, decodeShortcode, IGClient } from '../../../src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')
    await client.loginBySessionId(sessionId)

    const found = await client.users.search('exemplo', 5)
    const first = found[0]
    const userId = first?.pk ?? asRecord(first?.user).pk
    if (typeof userId !== 'string' && typeof userId !== 'number') return

    const profile = await client.users.info(userId)
    console.log('Perfil:', profile.username)
    const shortcode = process.env.IG_SHORTCODE
    if (shortcode) {
        const mediaId = decodeShortcode(shortcode).toString()
        const post = await client.posts.info(mediaId)
        console.log('Post:', post.media_type)
    }
}

void main()
