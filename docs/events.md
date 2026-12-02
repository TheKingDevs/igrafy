# Eventos do cliente

O `IGClient` é um `EventEmitter` tipado. Os eventos permitem desde acompanhar o envio até atuar em
baixo nível, sem exigir acesso aos coordenadores internos.

## Eventos de mensagem

| Evento                         | Payload                                         | Quando ocorre                                                    |
| ------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------- |
| `message_send`                 | `IGMessagePublishResult`                        | Após um envio bem-sucedido que não usou `quiet`                  |
| `revoke_message`               | `IGRevokeMessageEvent`                          | Após `unsend()`                                                  |
| `message_reaction`             | `IGMessageReactionEvent`                        | Após `react()`, `sendReaction()` ou reação recebida via realtime |
| `message_seen`                 | `IGMessageSeenEvent` ou `IGDirectRealtimeEvent` | Após `sendSeen()` ou confirmação `mark_seen` no realtime         |
| `message_update`               | `unknown`                                       | Atualizações de items recebidas pelo realtime                    |
| `media_upload`                 | `IGMediaUploadEvent`                            | Após `upload()` explícito, com ID e tipo sem bytes da mídia      |
| `typing_start` / `typing_stop` | `IGTypingEvent`                                 | Atividade de digitação em uma thread                             |
| `thread_update`                | `IGDirectRealtimeEvent`                         | Atualização de metadados da thread                               |

`message_send` continua sendo o evento principal. `revoke_message` é o evento de remoção (o nome
usado na API privada é `delete`, mas a biblioteca expõe `unsend()`/`revoke_message`).

## Eventos de transporte e conexão

| Evento                                          | Payload                 | Quando ocorre                                       |
| ----------------------------------------------- | ----------------------- | --------------------------------------------------- |
| `connection`                                    | `IGConnectionEvent`     | Abertura, fechamento ou erro do transporte realtime |
| `reconnecting` / `reconnected` / `disconnected` | `IGConnectionEvent`     | Ciclo de reconexão                                  |
| `raw_request`                                   | `IGRawRequestEvent`     | Antes de cada request privado                       |
| `raw_response`                                  | `IGRawResponseEvent`    | Após cada resposta privada                          |
| `receive`                                       | `IGReceiveEvent`        | Frame decodificado de um tópico realtime            |
| `direct`                                        | `IGDirectRealtimeEvent` | Patch bruto do Direct, antes da classificação       |
| `presence`                                      | `IGDirectRealtimeEvent` | Presença/activity status                            |
| `push`                                          | `IGPushEvent`           | Notificação FBNS                                    |
| `error`                                         | `Error`                 | Falha de listener ou transporte sem tratamento      |

`raw_request` e `raw_response` contêm método, endpoint, URL sem query, status, duração e tamanho do corpo.
Por padrão, não incluem corpos. Com `client.setHttpCapture(true)`, passam a incluir `body`/`response` redigidos.
Com `client.setHttpCapture(true, { raw: true })`, os corpos são expostos sem filtro para depuração de baixo nível.
**Aviso:** o modo raw pode expor tokens, sessionid/cookies, senhas e dados sensíveis; o integrador deve filtrar, proteger e descartar esses dados.

## Uso

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionPath: './sessao.json' })

client.on('message_send', (event) => {
    console.log(event.id, event.threadId, event.attempts)
})

client.on('revoke_message', ({ threadId, messageId, success }) => {
    if (!success) console.warn('Falha ao remover', threadId, messageId)
})

client.on('typing_start', ({ thread_id }) => {
    console.log('Digitando na thread', thread_id)
})

client.on('raw_response', ({ status, durationMs, endpoint }) => {
    console.log(endpoint, status, `${durationMs}ms`)
})
```

Eventos que começam com `raw_` e o evento `direct` são de baixo nível: o formato do payload pode
mudar com versões da API privada. Para operações normais, prefira `message_send`, `revoke_message`,
`message_reaction` e `message_seen`.

Ao trabalhar com mídia efêmera, evite chamar `sendSeen()` automaticamente: marcar como visto pode
consumir a visualização única. Veja [mídia de visualização única](./view-once.md).
