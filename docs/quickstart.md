# Quickstart

Este guia leva menos de cinco minutos. Use uma conta própria ou autorizada e mantenha `IG_SESSION_ID` fora do repositório.

## 1. Restaure uma sessão

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({
    sessionStore: 'memory',
    realtime: { autoConnect: false }
})

await client.loginBySessionId(process.env.IG_SESSION_ID!)
console.log(client.state) // 'logged_in'
```

Para persistir a sessão em disco, troque por `sessionStore: 'json'` e defina `sessionPath`. Veja [Sessões](./sessions.md).

## 2. Envie uma mensagem

```ts
const result = await client.sendText(process.env.IG_THREAD_ID!, 'Olá, igrafy!')
console.log(result.id, result.threadId, result.status)
```

`sendText()` é um atalho para `client.send(destinatário, { type: 'text', text })`. O formulário completo está em [Mensagens](./messaging.md).

## 3. Leia threads e mensagens

```ts
const threads = await client.threads.threads(20)
const messages = await client.threads.messages(threads[0].id, 10)
console.log(threads[0].title, messages.length)
```

## 4. Feche a conexão

```ts
await client.close()
```

`close()` (alias `dispose()`) encerra realtime/FBNS e libera os sockets do transporte HTTP embutido — pools, sessões HTTP/2 e túneis de proxy — para o processo terminar sem `process.exit` forçado. É idempotente, não faz logout e o cliente continua utilizável depois (novas requisições reabrem o que precisam). `disconnect()` encerra só o realtime. Para usar tempo real, veja [Realtime](./realtime.md).

## Próximos passos

| Objetivo | Guia |
|---|---|
| Entrar com senha, 2FA ou CAA | [Autenticação](./authentication.md) |
| Enviar imagem, vídeo, áudio ou reação | [Mensagens](./messaging.md) |
| Publicar no feed ou story | [Upload de mídia](./media-upload.md) |
| Ouvir mensagens e presença | [Realtime](./realtime.md) |
| Expor operações como MCP | [MCP](./mcp.md) |
| Entender erros e 429 | [Tratamento de erros](./error-handling.md) |
