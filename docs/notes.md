# Notas

Notas são mensagens curtas exibidas no topo do Direct e no perfil. O igrafy
oferece dois caminhos: `client.notes` para notas de perfil/Direct e
`client.posts.createNote` para notas anexadas a um post ou Reel.

## Notas de perfil

```ts
const nota = await client.notes.create('Olá, mundo', 0)
const proximos = await client.notes.create('Só para amigos próximos', 1)
```

| Método                           | Retorno                | Descrição                                |
| -------------------------------- | ---------------------- | ---------------------------------------- |
| `create(text, audience = 0)`     | `JsonRecord`           | Nota de texto; `0` público, `1` próximos |
| `createMusic(track, options)`    | `JsonRecord`           | Nota musical                             |
| `list()`                         | `JsonRecord[]`         | Notas visíveis                           |
| `byUser(notes, username)`        | `JsonRecord[]`         | Filtra notas por autor                   |
| `noteByUser(notes, username)`    | `JsonRecord?`          | Primeira nota do autor, se houver        |
| `textByUser(notes, username)`    | `string`               | Texto da nota do autor (ou `''`)         |
| `noteTextByUser(notes, username)` | `string?`             | Texto da nota do autor, se houver        |
| `delete(noteId)`                 | `boolean`              | Exclui uma nota                          |
| `updateLastSeen()`               | `boolean`              | Atualiza o timestamp de leitura          |

`create()` e `createMusic()` usam a mutação da bandeja do Direct em
`graphql/query` (`CreateInboxTrayItemRequest`, `note_style` `0` para texto e
`1` para música) e devolvem a nota normalizada, com `id`, `text` e
`note_style`. Emoji em `text` é preservado exatamente como informado.
Audiência fora de `0`/`1` lança `TypeError` antes de qualquer requisição.
`list()` lê a mesma bandeja (`InboxTrayRequest`), normaliza `id`/`note_id`
para string e preenche o autor a partir do item da bandeja quando a nota o
omite.

```ts
const notas = await client.notes.list()
const minhas = client.notes.byUser(notas, process.env.IG_USERNAME!)
```

## Nota musical

```ts
const faixas = await client.notes.musicTracks()
const nota = await client.notes.createMusic(faixas[0], {
    text: 'Ouvindo agora',
    audience: 0,
    startTime: 30_000,
    duration: 15_000
})
```

`createMusic` exige `audio_asset_id` (ou `id`) e `audio_cluster_id` na faixa.
Use `musicBrowser()`/`musicTracks()` ou `discovery.musicSearch()` para obter uma
faixa compatível.

## Notas em posts e Reels

```ts
const nota = await client.posts.createNote(mediaPk, 'Nota no post', {
    audience: 7,
    noteStyle: 13
})
await client.posts.deleteNote(nota.pk)
```

## Exemplo completo

Veja [`examples/mensagens/exemplos/notas.ts`](../examples/mensagens/exemplos/notas.ts).
