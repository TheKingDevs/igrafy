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

`tab` aceita apenas `top`, `recent` e `clips`; qualquer outro valor lança erro.

## Lugares

```ts
const lugares = await client.discovery.locationSearchName('São Paulo')
const proximos = await client.discovery.locationSearch(-23.55, -46.63)

const detalhes = await client.discovery.locationInfo(lugarPk)
const midias = await client.discovery.locationMediasTop(lugarPk, 20)
```

| Método                                       | Retorno        | Descrição                           |
| -------------------------------------------- | -------------- | ----------------------------------- |
| `locationSearch(lat, lng)`                   | `JsonRecord[]` | Locais próximos às coordenadas      |
| `locationSearchName(name)`                   | `JsonRecord[]` | Busca de locais por nome            |
| `locationInfo(pk)` / `locationInfoV1`        | `JsonRecord`   | Metadados do local                  |
| `locationMedias(pk, amount?, tab?)`          | `JsonRecord[]` | Mídias por aba (`ranked`, `recent`) |
| `locationMediasTop` / `locationMediasRecent` | `JsonRecord[]` | Atalhos por aba                     |
| `locationComplete(location)`                 | `JsonRecord`   | Completa dados de um local          |
| `locationStoryStickerId(location)`           | `string`       | Sticker id para stories             |
| `locationGuides(pk)`                         | `JsonRecord[]` | Guias do local                      |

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

| Método                          | Retorno             | Descrição                                    |
| ------------------------------- | ------------------- | -------------------------------------------- |
| `searchUsers(query)`            | `JsonRecord[]`      | Usuários (API privada)                       |
| `webSearchUsers(query)`         | `JsonRecord[]`      | Contas pela caixa de busca web (sessão)      |
| `searchHashtags(query)`         | `JsonRecord[]`      | Hashtags                                     |
| `searchMusic(query)`            | `JsonRecord[]`      | Faixas                                       |
| `topSearch(query)`              | `JsonRecord`        | Top search combinado                         |
| `mediaSearch(query, amount?)`   | `JsonRecord[]`      | Mídias                                       |
| `mediaSearchTopGql(query, n?)`  | `JsonRecord[]`      | Mídias da busca "Top" mobile (GraphQL)       |
| `mediaSearchTopGqlChunk(query, cursor?)` | `{ media, cursor }` | Uma página da busca "Top" e cursor |
| `recentSearches()`              | `JsonRecord[]`      | Buscas recentes                              |
| `fbsearch(query, item?)`        | `JsonRecord`        | Endpoint fbsearch genérico                   |
| `explore()`                     | `JsonRecord`        | Página Explorar                              |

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
