# Compatibilidade com a implementação de referência

O pacote mantém duas APIs ao mesmo tempo:

- **Recomendada:** coordenadores tipados (`client.users`, `client.posts`, `client.message`, ...).
- **Compatibilidade:** `ReferenceClient` e `ReferenceExtras`, com os nomes da implementação de referência em `camelCase`.

## `ReferenceClient`

548 aliases de operações. Cada método delega para o coordenador correspondente e documenta o nome original no TSDoc.

| Referência | Fachada | API recomendada |
|---|---|---|
| `user_info_by_username` | `ref.userInfoByUsername(username)` | `client.users.infoByUsername(username)` |
| `media_info` | `ref.mediaInfo(pk)` | `client.posts.info(pk)` |
| `comment_likes` | `ref.commentLikes(mediaId, amount)` | `client.comments.likes(mediaId, amount)` |
| `notification_likes` | `ref.notificationLikes(mode)` | `client.notifications.set('likes', mode)` |
| `direct_messages` | `ref.directMessages(threadId, amount)` | `client.threads.messages(threadId, amount)` |

```ts
import { IGClient, ReferenceClient } from 'igrafy'

const client = new IGClient({ sessionStore: 'memory', realtime: { autoConnect: false } })
const ref = new ReferenceClient(client)

await ref.userInfoByUsername('usuario')
await ref.mediaInfo('123456789_456')
```

A fachada foi gerada a partir de `scripts/compat-aliases.json` e está versionada. Os geradores externos foram removidos; altere `src/compatibility/reference-client.ts` diretamente quando necessário.

## `ReferenceExtras`

161 helpers que não são métodos do cliente, além de `buildMain` do StoryBuilder.

| Área | Exemplos |
|---|---|
| Bloks | `bloksExtractContextData`, `bloksExtractAac`, `bloksApplyLoginResponse` |
| Sessão | `getSettings`, `setSettings`, `loadSettings`, `dumpSettings`, `setApp` |
| TOTP/USDID | `totpGenerateCode`, `usdidGenerate`, `usdidRegistrationToken` |
| Realtime | `realtimeClient`, `fbnsClient`, `dispatchRealtimeSub` |
| Mídia | `readImageSize`, `calcResize`, `calcCrop`, `prepareImage`, `prepareVideo` |
| Protocolo | `writeVarint`, `toThrift`, `parsePacketPayload`, `writePingreqPacket` |
| Extractors | `extractMediaV1`, `extractUserV1`, `extractDirectThread` |

```ts
import { IGClient, ReferenceExtras } from 'igrafy'

const extras = new ReferenceExtras(client)

extras.totpGenerateCode('JBSWY3DPEHPK3PXP')
extras.shareInfoByUrl('https://www.instagram.com/reel/ABC/')
```

## Nomes estruturais

`AccountMixin`, `Session`, `CurlResponse`, `ChallengeChoice`, `NoteAudience` e afins estão em `src/compatibility/reference-mixins.ts` como aliases de tipo ou objetos `as const` — nunca como `enum`. Eles preservam o vocabulário da referência sem criar classes falsas em runtime.

## Diferenças importantes

- **Argumentos:** a fachada segue a ordem posicional da referência. Coordenadores podem agrupar opções em objetos.
- **Transportes:** funções que exigem curl/uTLS nativo permanecem como adaptadores explícitos; veja [Segurança](./security.md) e [`auditoria-de-paridade.md`](./auditoria-de-paridade.md).
- **Renderização:** `prepareVideo` e StoryBuilder aceitam renderizadores injetados; o fallback padrão usa recursos do Node quando disponível.
- **Constantes:** 153 constantes públicas e 83 interfaces geradas estão em `igrafy/reference` e `igrafy/types`.

## Inventário

O relatório completo está em [`auditoria-de-paridade.md`](./auditoria-de-paridade.md), com [anexo por módulo](./auditoria-modulos.md) e [anexo por símbolo](./auditoria-simbolos.md). A coluna `AUSENTE` está vazia: 1.251 nomes públicos exclusivos foram localizados.
