import { asRecord, IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // A resposta de `accounts/current_user/` traz o perfil em `user`.
    const conta = await client.account.info()
    const perfil = asRecord(conta.user ?? conta)
    console.log('Conta:', perfil.username, perfil.pk)

    // Somente leitura: informação de segurança e caixa de novidades.
    const seguranca = await client.account.securityInfo()
    console.log('Segurança:', Object.keys(seguranca).join(', ') || 'sem metadados')
    const novidades = await client.account.newsInbox(false)
    console.log('Novidades:', Object.keys(novidades).length)

    const novaBio = process.env.IG_BIO
    if (novaBio) {
        const alterou = await client.account.setBiography(novaBio)
        console.log('Biografia atualizada:', alterou)
    }

    const novoLink = process.env.IG_EXTERNAL_URL
    if (novoLink) {
        const links = await client.account.setExternalUrl(novoLink)
        console.log('Link externo:', Object.keys(links).length)
    }

    const caminhoDaFoto = process.env.IG_PHOTO_PATH
    if (caminhoDaFoto) {
        // O upload da foto é feito via rupload e depois confirmado no perfil.
        const foto = await client.account.changePicture(caminhoDaFoto)
        console.log('Foto de perfil:', Object.keys(foto).length)
    }

    // Ações de privacidade e conversão profissional alteram a conta.
    // Descomente apenas em uma conta de teste e com consentimento explícito.
    // await client.account.setPrivate()
    // await client.account.setPublic()
    // await client.account.accountConvertToBusiness({ categoryId: '2347428775505624' })
    // await client.account.accountConvertToCreator({ categoryId: '2347428775505624' })
}

void main()
