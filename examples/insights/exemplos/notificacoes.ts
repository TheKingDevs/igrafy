import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    if (!sessionId) throw new Error('Defina IG_SESSION_ID antes de executar')

    await client.loginBySessionId(sessionId)

    // Caixa de novidades da conta (somente leitura).
    const novidades = await client.account.newsInbox(false)
    console.log('Novidades:', Object.keys(novidades).length, 'chaves')

    // As configurações de notificação são mutações. Por padrão o exemplo
    // apenas descreve o que seria feito; defina IG_NOTIFICATION_APPLY=1
    // em uma conta de teste para aplicar.
    const aplicar = process.env.IG_NOTIFICATION_APPLY === '1'
    const tipo = process.env.IG_NOTIFICATION_KIND
    const valor = process.env.IG_NOTIFICATION_VALUE

    if (!aplicar) {
        console.log('Prévia: muteAll("1_hour"), set("likes", "following_only")')
        return
    }

    // Silenciar todas as notificações por um período.
    console.log('Silenciar tudo:', await client.notifications.muteAll('1_hour'))

    // Ajustar um tipo específico: off, following_only ou everyone.
    if (tipo) {
        const kinds = [
            'likes',
            'comments',
            'new_follower',
            'follow_request_accepted',
            'direct_share_activity'
        ] as const
        const kind = kinds.find((item) => item === tipo)
        if (!kind) throw new Error(`Tipo de notificação desconhecido: ${tipo}`)
        const value = valor === 'everyone' || valor === 'following_only' ? valor : 'off'
        console.log('Ajustar tipo:', await client.notifications.set(kind, value))
    }

    // Desligar todos os tipos individualmente (mais lento, mas explícito).
    if (process.env.IG_NOTIFICATION_DISABLE_ALL === '1') {
        console.log('Desligar tudo:', await client.notifications.disableAll())
    }
}

void main()
