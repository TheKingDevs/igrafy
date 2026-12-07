# Notificações

`client.notifications` ajusta as preferências de notificação da conta. Todos os
métodos são mutações; não há leitura dedicada no coordenador. Para a caixa de
novidades, use `client.account.newsInbox()`.

## Tipos e valores

```ts
type NotificationSettingValue = 'off' | 'following_only' | 'everyone'
type NotificationMuteValue = 'cancel' | '15_minutes' | '1_hour' | '2_hour' | '4_hour' | '8_hour'
```

`NotificationSettingKind` cobre `likes`, `comments`, `new_follower`,
`follow_request_accepted`, `direct_share_activity`, `live_broadcast`,
`view_count`, entre outros. A lista completa está no tipo exportado.

## Ajustar um tipo

```ts
await client.notifications.set('likes', 'following_only')
await client.notifications.set('comments', 'everyone')
await client.notifications.set('new_follower', 'off')
```

`set(kind, value = 'off')` retorna `boolean` conforme o status da resposta.

## Silenciar tudo

```ts
await client.notifications.muteAll('1_hour')
await client.notifications.muteAll('cancel') // desfaz o silêncio
```

`muteAll(value = '8_hour')` usa o tipo especial `mute_all`.

## Desligar tudo

```ts
await client.notifications.disableAll()
```

`disableAll()` percorre todos os `NotificationSettingKind` e envia `off` para
cada um. É mais lento que `muteAll` e retorna `false` se qualquer chamada falhar.

## Ler novidades

```ts
const novidades = await client.account.newsInbox(false)
const marcandoComoVistas = await client.account.newsInbox(true)
```

## Exemplo completo

Veja [`examples/insights/exemplos/notificacoes.ts`](../examples/insights/exemplos/notificacoes.ts).
