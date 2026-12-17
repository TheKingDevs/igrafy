# Posts, Reels e mídias

O coordenador `client.posts` lê e altera publicações do feed, clipes e IGTV.
Para comentários, veja [Comentários](./comments.md); para notas anexadas a um
post, veja [Notas](./notes.md).

## Identificadores

O Instagram usa três formas para a mesma mídia:

| Forma     | Exemplo             | Conversão                     |
| --------- | ------------------- | ----------------------------- |
| PK        | `3141592653589793`  | `pkFromCode`, `pkFromUrl`     |
| Shortcode | `CxYzAbC123`        | `codeFromPk`, `pkFromCode`    |
| URL       | `.../p/CxYzAbC123/` | `pkFromUrl`, `shareInfoByUrl` |

```ts
const pk = client.posts.pkFromCode('CxYzAbC123')
const code = client.posts.codeFromPk(pk)
const deUrl = client.posts.pkFromUrl('https://www.instagram.com/p/CxYzAbC123/')
```

`idFromPk`/`pkFromId` normalizam ids numéricos (incluindo `bigint`).

## Leitura

| Método                        | Retorno        | Descrição                                     |
| ----------------------------- | -------------- | --------------------------------------------- |
| `info(mediaPk)`               | `JsonRecord`   | Metadados do post, com fallback para anúncios |
| `infoV2(mediaPk)`             | `JsonRecord`   | Endpoint `discover/media_metadata/`           |
| `oembed(url)`                 | `JsonRecord`   | Metadados públicos via oEmbed                 |
| `likers(mediaPk, amount?)`    | `JsonRecord[]` | Quem curtiu                                   |
| `userMedias(userId, amount?)` | `JsonRecord[]` | Posts do perfil                               |
| `userVideos(userId, amount?)` | `JsonRecord[]` | Vídeos do perfil                              |
| `userClips(userId, amount?)`  | `JsonRecord[]` | Reels do perfil                               |
| `usertagMedias(userId, ...)`  | `JsonRecord[]` | Posts em que o perfil foi marcado             |
| `archiveFeed(amount?)`        | `JsonRecord[]` | Feed de arquivados                            |

```ts
const post = await client.posts.info(pk)
console.log(post.code, post.media_type, post.like_count)
```

### Abas de Reels

```ts
const timeline = await client.posts.timelineReels(20)
const explorar = await client.posts.exploreReels(20)
const amigos = await client.posts.friendsReels(20)
```

## Interações

| Método                               | Efeito                          |
| ------------------------------------ | ------------------------------- |
| `like(pk)` / `unlike(pk)`            | Curtir ou descurtir             |
| `save(pk, collectionPk?)` / `unsave` | Salvar em coleção (ou remover)  |
| `pin(pk, revert?, options?)`         | Fixar no grid do perfil         |
| `clipPin(pk)` / `clipUnpin(pk)`      | Fixar no grid de Reels          |
| `archive(pk)` / `unarchive(pk)`      | Arquivar ou restaurar           |
| `delete(pk)`                         | Excluir a publicação            |
| `edit(pk, data)`                     | Editar legenda/localização      |
| `seen([pk])` / `mediaSeen([pk])`     | Marcar mídia como vista         |
| `uploadStatus(clientId)`             | Consultar o status de um upload |

```ts
await client.posts.like(pk)
await client.posts.save(pk, collectionPk)
await client.posts.archive(pk)
```

## Compartilhamento

```ts
const info = client.posts.shareInfoByUrl('https://www.instagram.com/share/BAxxxx')
console.log(info.type, info.pk)
```

`shareCodeFromUrl`, `shareInfo` e `shareInfoByUrl` decodificam o formato base64
usado pelo botão de compartilhamento, sem chamar a API.

## Variantes por superfície e paginação por cursor

Leitura explícita por rota: `infoV1()`/`infoGql()`, `mediaPk()` para
normalizar o pk e `likersGql()`/`likersGqlChunk()` para quem curtiu.
Listagens do perfil têm variantes drenadas e paginadas:
`userMediasV1()`/`userMediasGql()`/`userMediasPaginated*()`,
`userVideosV1()`/`userVideosPaginatedV1()`, `userClipsV1()`/
`userClipsPaginatedV1()`, `usertagMediasV1()`/`usertagMediasGql()`/
`usertagMediasPaginated*()`, `archiveMediasV1()`/
`archiveMediasPaginatedV1()` e os chunks `userMediasChunk()`/
`userMediasChunkV1()`/`userMediasChunkGql()`/`userVideosChunkV1()`/
`userClipsChunkV1()`/`usertagMediasV1Chunk()`. Chunks retornam `ChunkPage`
(`items`/`nextMaxId`); o cursor é opaco e específico da variante.

## Exemplo completo

Veja [`examples/posts/exemplos/feed-e-interacoes.ts`](../examples/posts/exemplos/feed-e-interacoes.ts).

As abas de clipes também estão disponíveis explicitamente:
`clipsConnected(amount?)`, `clipsDiscover(amount?)` e
`clipsDiscoverSocial(amount?)`. `friendsReels(amount?)` usa a aba conectada.
`validateReelUrl(url)` valida uma URL de Reel antes do compartilhamento.
