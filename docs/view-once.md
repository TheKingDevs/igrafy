# Mídia de visualização única (`viewOnce`)

A igrafy suporta envio de mídia efêmera pelo fluxo privado do Direct (`rupload` + `raven_attachment`).
Este recurso é **experimental** e depende da API privada do Instagram; não existe suporte oficial equivalente na Graph API ou em webhooks.

## Uso

```ts
await client.sendImageFromFile(threadId, './foto.jpg', { viewOnce: true })
await client.sendVideoFromFile(threadId, './clip.mp4', { viewMode: 'replayable' })

await client.send(threadId, {
    type: 'image',
    media: './foto.jpg',
    viewMode: 'once'
})
```

## Opções

| Opção | Tipo | Efeito |
|---|---|---|
| `viewOnce` | `boolean` | Atalho para `viewMode: 'once'`. |
| `viewMode` | `'permanent' \| 'once' \| 'replayable'` | Modo de visualização do Direct. Padrão: `permanent`. |

Regras:
- `viewOnce: true` com `viewMode` diferente de `'once'` gera `TypeError`.
- `viewMode` efêmero é aceito apenas para `image` e `video`; áudio gera `TypeError`.
- O padrão permanece `permanent`, preservando o comportamento anterior.

## Comportamento na API privada

| Modo | Header de upload | Endpoint | Campos |
|---|---|---|---|
| `once` | `ephemeral_media_view_mode: "0"` | `raven_attachment/` | `view_mode: "once"` |
| `replayable` | `ephemeral_media_view_mode: "1"` | `raven_attachment/` | `view_mode: "replayable"` |
| `permanent` | `ephemeral_media_view_mode: "2"` no probe de vídeo | `photo_attachment/` ou `raven_attachment/?video=1` | `view_mode: "permanent"` |

Para imagem efêmera, o envio usa `raven_attachment/` com `original_media_type: '1'`. Para vídeo, usa `raven_attachment/?video=1` com `original_media_type: '2'`.

## Cuidados

- Não chame `sendSeen()` automaticamente em mídia efêmera recebida; marcar como visto pode consumir a visualização única.
- A disponibilidade pode variar por conta, região, versão do app e política do Instagram.
- Webhooks oficiais não entregam mídia efêmera; Graph API/GraphQL/MQTT não são substitutos para esse envio.
