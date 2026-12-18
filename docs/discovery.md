# Descoberta e busca

`client.discovery` reúne hashtags, lugares, exploração, busca e catálogo de
músicas. Para o feed de um perfil, use `client.posts`.

## Hashtags

| Método                               | Retorno        | Descrição                  |
| ------------------------------------ | -------------- | -------------------------- |
| `hashtagInfo(name)`                  | `JsonRecord`   | Metadados da hashtag       |
| `hashtagMedias(name, amount?, tab?)` | `JsonRecord[]` | Mídias por aba             |
| `hashtagMediasTop(name, amount?)`    | `JsonRecord[]` | Aba `top`                  |
| `hashtagMediasRecent(name, amount?)` | `JsonRecord[]` | Aba `recent`               |
| `hashtagMediasReels(name, amount?)`  | `JsonRecord[]` | Aba `clips`                |
| `hashtagFollow(name, unfollow?)`     | `boolean`      | Seguir ou deixar de seguir |
| `hashtagFollowing(amount?)`          | `JsonRecord[]` | Hashtags seguidas          |

```ts
const info = await client.discovery.hashtagInfo('typescript')
const recentes = await client.discovery.hashtagMediasRecent('typescript', 20)
```

`tab` aceita apenas `top`, `recent` e `clips` (tipo `HashtagTab`);
qualquer outro valor lança erro. Variantes explícitas por superfície:
`hashtagInfoV1()`/`hashtagInfoGql()`, `hashtagMediasV1()` e as paginadas
`hashtagMediasV1Chunk(name, amount, tab, cursor?)` (seções privadas),
`hashtagMediasPaginatedGql()` (GraphQL web) e `hashtagMediasPaginated()`,
que escolhe a rota pela aba e pela sessão disponível. Todas as paginadas
retornam `ChunkPage` (`items`/`nextMaxId`); o cursor é opaco e específico
da variante.

## Lugares

```ts
const lugares = await client.discovery.locationSearchName('São Paulo')
const proximos = await client.discovery.locationSearch(-23.55, -46.63)

const detalhes = await client.discovery.locationInfo(lugarPk)
const midias = await client.discovery.locationMediasTop(lugarPk, 20)
```

| Método                                                                | Retorno        | Descrição                               |
| --------------------------------------------------------------------- | -------------- | --------------------------------------- |
| `locationSearch(lat, lng)`                                            | `JsonRecord[]` | Locais próximos às coordenadas          |
| `locationSearchName(name)`                                            | `JsonRecord[]` | Busca de locais por nome                |
| `locationInfo(pk)` / `locationInfoV1`                                 | `JsonRecord`   | Metadados do local                      |
| `locationMedias(pk, amount?, tab?)`                                   | `JsonRecord[]` | Mídias por aba (`ranked`, `recent`)     |
| `locationMediasTop` / `locationMediasRecent`                          | `JsonRecord[]` | Atalhos por aba                         |
| `locationComplete(location)`                                          | `JsonRecord`   | Completa dados de um local              |
| `locationStoryStickerId(location)`                                    | `string`       | Sticker id para stories                 |
| `locationGuides(pk)` / `locationGuidesV1(pk)`                         | `JsonRecord[]` | Guias do local                          |
| `locationResolveIdentity(pkOuRegistro)`                               | `JsonRecord`   | Identidade do lugar, sem inventar id    |
| `locationMediasV1Chunk(pk, amount, tab, cursor?)`                     | `ChunkPage`    | Uma página de mídias e o cursor         |
| `locationMediasV1` / `locationMediasTopV1` / `locationMediasRecentV1` | `JsonRecord[]` | Mídias drenadas por aba (`LocationTab`) |

Quando a busca legada não devolve o `external_id` do lugar, ele pode ser
recuperado das rotas web com a sessão salva — mas só é aceito com prova:
pk idêntico, nome compatível e coordenadas dentro da tolerância. A fonte
fica explícita em `external_id_source` (`facebook_places` ou
`meta_places`, tipo `LocationExternalIdSource`); candidatos divergentes são
rejeitados e, sem prova, nenhum id é inventado.
`locationResolveIdentity()` expõe essa resolução sem lançar erro quando a
prova não existe, e `client.misc.locationBuild()` monta o registro do
lugar preservando a fonte informada. Sem sessão salva, as rotas web não
são chamadas.

## Busca geral

```ts
const usuarios = await client.discovery.searchUsers('igrafy')
const web = await client.discovery.webSearchUsers('igrafy') // busca web (doc-id)
const hashtags = await client.discovery.searchHashtags('igrafy')
const musicas = await client.discovery.searchMusic('lofi')
const topo = await client.discovery.topSearch('igrafy')
const midias = await client.discovery.mediaSearch('gatos', 20)
const topGql = await client.discovery.mediaSearchTopGql('gatos', 10)
```

| Método                                   | Retorno             | Descrição                               |
| ---------------------------------------- | ------------------- | --------------------------------------- |
| `searchUsers(query)`                     | `JsonRecord[]`      | Usuários (API privada)                  |
| `searchUsersV1(query)`                   | `JsonRecord[]`      | Usuários pela rota V1 (`query`)         |
| `webSearchUsers(query)`                  | `JsonRecord[]`      | Contas pela caixa de busca web (sessão) |
| `searchHashtags(query)`                  | `JsonRecord[]`      | Hashtags                                |
| `searchMusic(query)`                     | `JsonRecord[]`      | Faixas                                  |
| `topSearch(query)`                       | `JsonRecord`        | Top search combinado                    |
| `mediaSearch(query, amount?)`            | `JsonRecord[]`      | Mídias                                  |
| `mediaSearchTopGql(query, n?)`           | `JsonRecord[]`      | Mídias da busca "Top" mobile (GraphQL)  |
| `mediaSearchTopGqlChunk(query, cursor?)` | `{ media, cursor }` | Uma página da busca "Top" e cursor      |
| `recentSearches()`                       | `JsonRecord[]`      | Buscas recentes                         |
| `fbsearch(query, item?)`                 | `JsonRecord`        | Endpoint fbsearch genérico              |
| `explore()`                              | `JsonRecord`        | Página Explorar                         |

`webSearchUsers` e `mediaSearchTopGql*` usam a sessão autenticada. Para paginar,
passe o `cursor` retornado de volta com a mesma `query` até ele vir `null`:

```ts
import type { MediaSearchTopCursor } from 'igrafy'

let cursor: MediaSearchTopCursor | undefined
do {
    const page = await client.discovery.mediaSearchTopGqlChunk('gatos', cursor)
    console.log(page.media.length)
    cursor = page.cursor ?? undefined
} while (cursor)
```

## Catálogo de músicas

```ts
const trend = await client.discovery.musicTrending('feed_post')
const top = await client.discovery.musicTopTrends('music_in_feed', 15)
const browser = await client.discovery.musicInFeedAudioBrowser()
const faixa = await client.discovery.trackInfo(canonicalId)
```

Para upload com música, veja [Música](./music.md).

## Exemplo completo

Veja [`examples/descoberta/exemplos/hashtags-e-lugares.ts`](../examples/descoberta/exemplos/hashtags-e-lugares.ts).

`reportExploreMedia(pk)` reporta uma mídia do Explorar e retorna `boolean`
(`true` somente quando o servidor confirma). Buscas usam o
`timezone_offset` da sessão autenticada.
