import { createInterface } from 'node:readline/promises'
import { IGClient, TwoFactorRequired } from '@src/index.js'

const client = new IGClient({
    sessionStore: 'memory',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const username = process.env.IG_TEST_USER
    const password = process.env.IG_TEST_PASS
    const method = process.env.IG_2FA_METHOD ?? 'SMS'
    if (!username || !password) {
        throw new Error('Defina IG_TEST_USER e IG_TEST_PASS antes de executar')
    }

    try {
        const result = await client.login(username, password)
        console.log('Autenticado:', Boolean(result.userId), client.state)
        return
    } catch (error) {
        if (!(error instanceof TwoFactorRequired)) throw error
    }

    // Seleciona o canal no mesmo cliente que deixou o login pendente e
    // submete o código recebido nele, sem repetir a senha.
    const selection = await client.selectTwoFactorMethod(method)
    if (selection.screen !== 'code_entry') {
        console.log('Canal indisponível:', selection.screen, selection.gate ?? selection.reason)
        return
    }
    const readline = createInterface({ input: process.stdin, output: process.stdout })
    try {
        const code = await readline.question(`Código ${method} recebido: `)
        const result = await client.submitTwoFactorCode(code.trim())
        console.log('Autenticado:', result.logged_in, client.state)
        if (!result.logged_in) console.log('Motivo:', result.gate ?? result.reason)
    } finally {
        readline.close()
    }
}

void main().finally(() => client.close())
