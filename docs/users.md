# Usuários

O coordenador `client.users` cobre perfis, listas de relacionamento e ações de
seguir/bloquear. Todas as chamadas usam a sessão autenticada.

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionPath: './sessao.json' })
await client.loginBySessionId(process.env.IG_SESSION_ID!)
```

## Perfis

| Método                       | Retorno        | Descrição                                      |
| ---------------------------- | -------------- | ---------------------------------------------- |
| `info(userId)`               | `JsonRecord`   | Perfil completo por PK numérico                |
| `infoByUsername(username)`   | `JsonRecord`   | Perfil pelo `username`                         |
| `short(userId)`              | `JsonRecord`   | Somente o objeto `user` da resposta            |
| `streamByUsername(username)` | `JsonRecord`   | Envelope `usernameinfo_stream/` usado pelo app |
| `creatorInfo(userId)`        | `JsonRecord`   | Metadados de criador                           |
| `guides(userId)`             | `JsonRecord[]` | Guias publicados pelo perfil                   |
| `chaining(userId)`           | `JsonRecord`   | Cadeia de perfis sugerida no fim do feed       |

```ts
const perfil = await client.users.infoByUsername('instagram')
console.log(perfil.username, perfil.follower_count)
```

## Busca e sugestões

| Método                           | Retorno        | Descrição                              |
| -------------------------------- | -------------- | -------------------------------------- |
| `search(query, count = 30)`      | `JsonRecord[]` | Busca de usuários por texto            |
| `suggested(userId)`              | `JsonRecord[]` | Contas sugeridas a partir de um perfil |
| `suggestionDetails(userId, ...)` | `JsonRecord`   | Detalhes da sugestão                   |
| `relatedProfiles(userId)`        | `JsonRecord[]` | Perfis relacionados                    |

## Seguidores e seguindo

`following`, `followers` e `followRequests` paginam automaticamente. Passe
`amount` para limitar quantos itens são coletados; omita para percorrer tudo.

```ts
const seguidores = await client.users.followers(userId, 50)
const seguindo = await client.users.following(userId, 50)
const pedidos = await client.users.followRequests(20)

await client.users.approveRequests(pedidos.map((item) => item.pk))
```

| Método                              | Efeito                              |
| ----------------------------------- | ----------------------------------- |
| `follow(userId)`                    | Segue o perfil                      |
| `unfollow(userId)`                  | Deixa de seguir                     |
| `removeFollower(userId)`            | Remove um seguidor                  |
| `approveRequest(userId)`            | Aprova um pedido de seguidor        |
| `declineRequest(userId)`            | Recusa um pedido de seguidor        |
| `block(userId)` / `unblock(userId)` | Bloqueia ou desbloqueia             |
| `mutePosts(userId, revert?)`        | Silencia posts (ou desfaz)          |
| `muteStories(userId, revert?)`      | Silencia stories (ou desfaz)        |
| `closeFriend(userId, add)`          | Adiciona/remove dos amigos próximos |

## Relacionamento e notificações por perfil

```ts
const estado = await client.users.friendship(userId)
console.log(estado.following, estado.followed_by, estado.blocking)

await client.users.enableReelsNotifications(userId)
await client.users.disablePostsNotifications(userId)
```

`friendships(userIds)` consulta vários perfis de uma vez com
`friendships/show_many/`. Os toggles de notificação existem para posts, vídeos,
Reels e stories (`enable*`/`disable*`).

## Variantes por superfície e paginação por cursor

Perfis também têm variantes explícitas por rota: `infoV1()`/`infoGql()`/
`infoV2Gql()`, `infoByUsernameV1()`/`infoByUsernameGql()`/
`infoByUsernameV2Gql()`, `webProfileInfoV1()`/`webProfileInfoGql()`,
`aboutV1()`, `friendshipV1()`/`friendshipsV1()`, `guidesV1()`,
`searchV1()`, `suggestedProfiles()`, `relatedProfilesGql()`,
`idFromUsername()`, `usernameFromUserId()`/`usernameFromUserIdGql()` e os
streams `streamByIdV1()`/`streamByUsernameV1()` (com as versões `*Flat`
mesclando as linhas por id/username).

Seguidores/seguindo/pedidos têm variantes drenadas e por página:
`followersV1()`/`followingV1()`, `followersGql()`/`followingGql()` e os
chunks `followersV1Chunk()`/`followingV1Chunk()`/`followersGqlChunk()`/
`followingGqlChunk()`/`followRequestsChunk()`, que retornam `ChunkPage`
(`items`/`nextMaxId`) com deduplicação entre páginas. Passe o cursor de
volta ao mesmo método; cursores de rotas diferentes não são intercambiáveis.

## Exemplo completo

Veja [`examples/social/exemplos/relacionamentos.ts`](../examples/social/exemplos/relacionamentos.ts).
