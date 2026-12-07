import { asRecord, IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Insights da conta (alcance, impressões e público).
    const conta = await client.insights.account()
    console.log('Insights da conta:', Object.keys(conta).length, 'blocos')

    // Insights de um post específico.
    const shortcode = process.env.IG_SHORTCODE
    if (shortcode) {
        const mediaPk = client.posts.pkFromCode(shortcode)
        const midia = await client.insights.media(mediaPk)
        console.log('Insights do post:', Object.keys(midia).length, 'blocos')
    }

    // Feed de insights com um documento/consulta customizados.
    const docId = process.env.IG_INSIGHTS_DOC_ID
    const feed = await client.insights.feed(
        docId
            ? { docId, queryParams: { surface: 'account' } }
            : { queryParams: { surface: 'account' } }
    )
    const dados = asRecord(feed.data)
    console.log('Feed de insights:', Object.keys(dados).length, 'chaves')
}

void main()
