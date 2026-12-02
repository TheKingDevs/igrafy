import { IGClient } from '../../../src/index.js'

const client = new IGClient({ sessionPath: './sessao.json' })

async function main(): Promise<void> {
    await client.loginBySessionId(process.env.IG_SESSION_ID ?? '')
    const threadId = process.env.IG_THREAD_ID ?? ''

    // 1) Ler o tema atual da thread (campos theme/theme_data já presentes na resposta privada)
    const atual = await client.threadTheme(threadId)
    console.log('tema atual:', atual?.id, atual?.name, atual?.themeType)

    // 2) Listar temas oficiais disponíveis no seletor do Instagram (Customize chat → Theme)
    const temas = await client.selectableThreadThemes()
    console.log('temas disponíveis:', temas.length)

    // Escolher por nome (ex.: um tema escuro oficial)
    const escuro = temas.find((tema) => /shadow|dark|night|black/i.test(tema.name ?? ''))
    if (escuro) {
        const resultado = await client.setThreadTheme(threadId, escuro.id)
        console.log('tema aplicado:', escuro.name, resultado.ok, resultado.statusCode)
    }

    // Ou aplicar diretamente por id de tema oficial
    // await client.setThreadTheme(threadId, '271607034185782')

    // Observação: temas com imagem personalizada são criados no app oficial do Instagram.
    // A API exposta aqui cobre leitura, listagem e aplicação de temas oficiais do seletor.
}

void main()
