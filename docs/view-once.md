# Mídia de visualização única (`view once`)

Este documento registra o resultado da busca recursiva de viabilidade. **Nada foi implementado**: o
recurso continua como proposta, sujeito a decisão e validação em conta controlada.

## Busca realizada

- Árvore de referência Python: código, documentação, testes, `git log -S`/`-G` e todos os refs.
  Termos: `view_once`, `viewOnce`, `view-once`, `ephemeral`, `replayable`, `disappearing`,
  `view_count`, `seen_once` e variações em português. Nenhum resultado.
- `igrafy`: `src`, `docs`, `examples`, `scripts`, `README` e `dist`. Nenhum resultado.
- Documentação pública Meta: [envio de mensagens](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/send-message),
  [upload de anexos](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/attachment-upload) e
  [webhooks](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/webhooks).
  Os dois primeiros documentos não expõem efemeridade; o terceiro afirma explicitamente que mídia
  que desaparece não é suportada em webhooks.
- Implementações privadas observadas em 2025/2026: [instagram-mcp](https://github.com/Stupidoodle/instagram-mcp/blob/main/src/instagram_mcp/raven.py)
  e [nodejs-insta-private-api-mqt](https://www.npmjs.com/package/nodejs-insta-private-api-mqt).
  Ambas usam o fluxo `raven`, não a Graph API.

## Viabilidade

| Abordagem                                    | Resultado                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Graph API pública / Instagram Login          | **Inviável**: não há parâmetro de efemeridade no envio de mídia.                    |
| Webhooks                                     | **Inviável para envio**: mídia efêmera nem sequer é entregue nos webhooks oficiais. |
| GraphQL privada                              | **Sem evidência**: nenhuma mutation de Direct com `view_mode` foi encontrada.       |
| Realtime/MQTT                                | **Complementar**: serve para eventos e confirmações; o envio real continua HTTP.    |
| API privada (`rupload` + `raven_attachment`) | **Viável**, com ressalvas de conta, região e versão do aplicativo.                  |

O fluxo privado já existe parcialmente na igrafy: vídeo comum é enviado para
`direct_v2/threads/broadcast/raven_attachment/?video=1` com `view_mode: 'permanent'`. O upload
também envia `ephemeral_media_view_mode: '2'` no probe de vídeo.

Mapeamento observado nas implementações privadas:

| Modo                       | Header no `rupload`              | Campo no broadcast        |
| -------------------------- | -------------------------------- | ------------------------- |
| `once`                     | `ephemeral_media_view_mode: "0"` | `view_mode: "once"`       |
| `replayable`               | `ephemeral_media_view_mode: "1"` | `view_mode: "replayable"` |
| `permanent` (padrão atual) | `ephemeral_media_view_mode: "2"` | `view_mode: "permanent"`  |

Para fotos efêmeras, o broadcast sai de `photo_attachment/` e também usa `raven_attachment/`, com
`original_media_type: '1'`. Para vídeo, mantém-se `?video=1` e `original_media_type: '2'`.

## Pré-requisitos antes de implementar

1. Propagar `ephemeral_media_view_mode` no **POST** do upload, não apenas no probe GET.
2. Aplicar o header também no upload de imagem quando o modo não for `permanent`.
3. Corrigir `x-entity-length` para usar o tamanho total do arquivo, não o tamanho do slice após
   `offset`.
4. Não chamar `sendSeen()` em mídia efêmera recebida, para não consumir a visualização.
5. Validar em conta própria com `once` e `replayable`, foto e vídeo, antes de prometer suporte.

## Proposta de API (não implementada)

```ts
await client.sendImageFromFile(threadId, './foto.jpg', { viewOnce: true })
await client.sendVideoFromFile(threadId, './clip.mp4', { viewMode: 'replayable' })
```

Tipos sugeridos: `IGDisappearingViewMode = 'once' | 'replayable'` e
`IGMediaViewMode = 'permanent' | IGDisappearingViewMode`. `viewOnce: true` equivale a
`viewMode: 'once'`; usar ambos ao mesmo tempo deve gerar `TypeError`. Áudio e documento devem
rejeitar modos efêmeros antes do upload.

**Recomendação:** implementar como extensão explícita e experimental, com padrão `permanent`,
documentando que o recurso não é oficial e depende da API privada. Não tentar Graph API, GraphQL ou
MQTT como substitutos.
