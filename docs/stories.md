# Stories

`client.stories` lê stories ativos e arquivados, interage e baixa a mídia.
Destaques ficam em [Destaques](./highlights.md).

## Leitura

| Método                            | Retorno        | Descrição                          |
| --------------------------------- | -------------- | ---------------------------------- |
| `userStories(userId, amount?)`    | `JsonRecord[]` | Stories ativos do perfil           |
| `userStoriesWeb(userId, amount?)` | `JsonRecord[]` | Stories via GraphQL web moderno    |
| `info(storyPk)`                   | `JsonRecord`   | Metadados de um story              |
| `archiveDays(amount?)`            | `JsonRecord[]` | Dias do arquivo de stories         |
| `archiveStories(amount?)`         | `JsonRecord[]` | Itens arquivados, paginados        |
| `viewers(storyPk, amount?)`       | `JsonRecord[]` | Quem visualizou (stories próprios) |
| `likers(storyPk, amount?)`        | `JsonRecord[]` | Quem curtiu (stories próprios)     |

```ts
const stories = await client.stories.userStories(userId, 20)
const web = await client.stories.userStoriesWeb(userId, 20) // requer sessão
const pks = stories.map((item) => item.pk)
```

## Interações

```ts
await client.stories.seen(pks) // marca como visto
await client.stories.like(pks[0]) // curtir
await client.stories.pollVote(pks[0], pollId, 1)
await client.stories.delete(pks[0]) // somente stories próprios
```

| Método                            | Efeito                    |
| --------------------------------- | ------------------------- |
| `seen(storyPks, skipped?)`        | Marca stories como vistos |
| `like(storyPk)` / `unlike(...)`   | Curtir ou descurtir       |
| `pollVote(storyPk, pollId, vote)` | Votar em enquete          |
| `delete(storyPk)`                 | Excluir um story próprio  |

## Download

`download` resolve a melhor variante de vídeo/imagem, baixa e grava em disco.
`downloadByUrl` aceita URLs de story ou de mídia direta; `downloadMany` percorre
todos os stories de um perfil.

```ts
const caminho = await client.stories.download(storyPk, './saida')
const varios = await client.stories.downloadMany(userId, './saida', 10)
```

`pkFromUrl` extrai o PK de URLs no formato `.../stories/<usuario>/<pk>/`.

## Variantes por superfície e paginação por cursor

Variantes explícitas: `infoV1()`, `userStoriesV1()`/`userStoriesGql()`,
`usersStoriesGql()` para vários perfis, `archiveDaysV1()`/
`archiveDaysPaginatedV1()`, `archiveStoriesV1()` e os chunks
`viewersChunk()`/`likersChunk()` (`ChunkPage` com `items`/`nextMaxId`).
Para anexar música a um story, `storyMusicExtraData(track, options)` monta
o `extra_data` (`music_burnin_params`/`music_params`) preservando `edits`
existentes.

## Exemplo completo

Veja [`examples/stories/exemplos/stories-e-destaques.ts`](../examples/stories/exemplos/stories-e-destaques.ts).
