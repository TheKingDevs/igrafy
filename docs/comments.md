# Comentários

`client.comments` lê, publica e modera comentários de posts e Reels.

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionPath: './sessao.json' })
await client.loginBySessionId(process.env.IG_SESSION_ID!)

const pk = client.posts.pkFromCode(process.env.IG_SHORTCODE!)
```

## Leitura

| Método                             | Retorno        | Descrição                                |
| ---------------------------------- | -------------- | ---------------------------------------- |
| `list(mediaId, amount?)`           | `JsonRecord[]` | Comentários de primeiro nível, paginados |
| `replies(mediaId, commentPk, ...)` | `JsonRecord[]` | Respostas de um comentário               |
| `commentInfos(mediaIds)`           | `JsonRecord`   | Metadados de vários comentários          |
| `streamComments(mediaId, ...)`     | `JsonRecord[]` | Stream de comentários usado pelo app     |
| `likers(commentPk, amount?)`       | `JsonRecord[]` | Quem curtiu o comentário                 |

```ts
const comentarios = await client.comments.list(pk, 30)
const respostas = await client.comments.replies(pk, comentarios[0].pk, 10)
```

## Publicar

```ts
const novo = await client.comments.add(pk, 'Comentário pelo igrafy')
const resposta = await client.comments.add(pk, 'Respondendo', novo.pk)
```

`add(mediaId, text, repliedToCommentId?)` envia texto puro. Antes de publicar,
vale validar o conteúdo:

```ts
const checagem = await client.comments.checkOffensive(pk, 'texto')
if (checagem.status !== 'ok') console.log('Conteúdo sinalizado')
```

## Moderar

| Método                            | Efeito                                |
| --------------------------------- | ------------------------------------- |
| `like(commentPk)` / `unlike(...)` | Curtir ou descurtir um comentário     |
| `pin(mediaId, commentPk)`         | Fixar comentário no post              |
| `unpin(mediaId, commentPk)`       | Desafixar                             |
| `bulkDelete(mediaId, commentPks)` | Excluir vários comentários de uma vez |

```ts
await client.comments.pin(pk, commentPk)
await client.comments.bulkDelete(pk, [commentPk])
```

## Variantes por superfície e paginação por cursor

Além de `list()`/`replies()`/`likers()`, há variantes explícitas:
`listV1()`/`listGql()`/`listPublicGql()`/`listAll()`, os chunks
`listChunk()`/`listV1Chunk()`/`listGqlChunk()`/`listPublicGqlChunk()`/
`repliesChunk()`/`threadedGql()`/`threadedGqlChunk()`/
`streamCommentsV1Chunk()`, `mediaComment()` para um comentário específico,
`likersV1()`/`likersGql()`/`likersGqlChunk()` e `checkOffensiveV2()`.
Chunks retornam `ChunkPage` (`items`/`nextMaxId`); passe o cursor de volta
ao mesmo método.

## Exemplo completo

Veja [`examples/posts/exemplos/comentarios.ts`](../examples/posts/exemplos/comentarios.ts).

`comments.add()` retorna o comentário criado (o mesmo objeto retornado por
`mediaComment()`), não o envelope completo da resposta.
