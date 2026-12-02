import { IGClient } from '../../../src/index.js'

/**
 * Login assistido por link (Chrome/WebView/app).
 *
 * Importante: um navegador externo comum não repassa cookies do Instagram para a lib.
 * Use WebView/app controlado para capturar sessionid/cookies após o login.
 */
async function main(): Promise<void> {
    const client = new IGClient({ sessionStore: 'json', sessionPath: './sessao.json' })

    const link = client.createLoginLink({
        expiresInMs: 10 * 60_000,
        callbackUrl: process.env.IG_AUTH_CALLBACK_URL
    })

    console.log('Abra este link no Chrome/WebView controlado:', link.url)
    console.log('authId:', link.id)

    // Exemplo de conclusão quando o integrador já capturou a sessão:
    const sessionId = process.env.IG_SESSION_ID
    if (sessionId) {
        const result = await client.completeLoginLink(link.id, { sessionId })
        console.log('Login concluído:', result.auth.userId, result.link.status)
    } else {
        console.log(
            'Aguardando integrador capturar sessionid/cookies e chamar completeLoginLink(...)'
        )
    }
}

main().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
})
