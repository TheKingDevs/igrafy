# Relacionamentos

`client.relationships` traz as operações de perfil que vão além de
`client.users`: listas via GraphQL, feeds, relatórios e múltiplas contas.

## Estado e listas

```ts
const estado = await client.relationships.friendship(userId)
const varios = await client.relationships.friendships([userId1, userId2])
```

| Método                                | Retorno        | Descrição                           |
| ------------------------------------- | -------------- | ----------------------------------- |
| `friendship(userId)`                  | `JsonRecord`   | Estado de amizade                   |
| `friendships(userIds, amount?)`       | `JsonRecord[]` | Estado em lote                      |
| `searchFollowers(userId, query, ...)` | `JsonRecord[]` | Busca dentro dos seguidores         |
| `searchFollowing(userId, query, ...)` | `JsonRecord[]` | Busca dentro de quem o perfil segue |
| `followersList(userId, amount?)`      | `JsonRecord`   | Página GraphQL bruta de seguidores  |
| `followingList(userId, amount?)`      | `JsonRecord`   | Página GraphQL bruta de seguindo    |
| `privateFollowers(userId, amount?)`   | `JsonRecord[]` | Seguidores com paginação por cursor |
| `privateFollowing(userId, amount?)`   | `JsonRecord[]` | Seguindo com paginação por cursor   |
| `followersPrivateGqlChunk(userId, cursor?)` | `ChunkPage` | Uma página GraphQL privada de seguidores |
| `followingPrivateGqlChunk(userId, cursor?)` | `ChunkPage` | Uma página GraphQL privada de seguindo |
| `searchFollowersV1(userId, query)`    | `JsonRecord[]` | Busca V1 dentro dos seguidores      |
| `searchFollowingV1(userId, query)`    | `JsonRecord[]` | Busca V1 dentro de quem segue       |
| `feedUserStreamItem(userId)`          | `JsonRecord`   | Item de stream do feed do perfil    |
| `featuredAccountsV1()`                | `JsonRecord[]` | Contas em destaque (V1)             |

## Feeds do perfil

```ts
const stream = await client.relationships.profileStream(userId, 10)
const feed = await client.relationships.userFeed(userId, 10)
const reels = await client.relationships.clipsProfile(userId, 12)
const tray = await client.relationships.inboxTrayForUser(userId)
```

`profileStream` e `userFeed` retornam o envelope completo; `amount` limita as
linhas/itens retornados, não a chamada.

## Sugestões e contas

```ts
const sugestoes = await client.relationships.recommendedForCategory(categoryId, 20)
const detalhes = await client.relationships.suggestionDetails(userId)
const destaques = await client.relationships.featuredAccounts()
const familia = await client.relationships.accountFamily()
```

`accountFamily` e `featuredAccounts` leem as contas vinculadas ao perfil
autenticado. `createSecondaryAccount(username)` cria um perfil adicional via
Accounts Center e devolve credenciais validadas — trate o resultado como segredo.

## Relatórios e agenda

```ts
await client.relationships.report(userId, 'spam')

const agenda = await client.relationships.addressBookLink([
    { phone: '+5511999999999', name: 'Contato' }
])
await client.relationships.addressBookUnlink()
```

Hoje `report` aceita apenas o motivo `spam`; qualquer outro valor lança erro
antes de chamar a API. O tipo `ReportReason` exportado acompanha a lista de
motivos suportados quando novos forem adicionados.

## Exemplo completo

Veja [`examples/social/exemplos/relacionamentos.ts`](../examples/social/exemplos/relacionamentos.ts).
