# Destaques

Destaques (highlights) agrupam stories permanentemente no perfil. Use
`client.highlights` para a tray, leitura e CRUD, e `client.mediaExtras` para
edições granulares.

## Leitura

| Método                            | Retorno        | Descrição                          |
| --------------------------------- | -------------- | ---------------------------------- |
| `userHighlights(userId, amount?)` | `JsonRecord[]` | Tray de destaques do perfil        |
| `info(highlightPk)`               | `JsonRecord`   | Reel completo do destaque          |
| `pkFromUrl(url)`                  | `string`       | Extrai o PK de uma URL de destaque |

```ts
const destaques = await client.highlights.userHighlights(userId, 20)
const info = await client.highlights.info(destaques[0].pk)
console.log(info.title, info.items?.length)
```

## Criar e excluir

```ts
const novo = await client.highlights.create('Viagem', [storyPk1, storyPk2])
const editado = await client.highlights.edit(novo.reel.pk, { title: 'Férias' })
await client.highlights.delete(novo.reel.pk)
```

`create(title, storyIds, coverStoryId?)` usa o primeiro story como capa quando
`coverStoryId` é omitido.

## Edições granulares

`client.mediaExtras` expõe operações separadas, úteis quando você não quer
montar o payload de `edit` manualmente:

| Método                                          | Efeito            |
| ----------------------------------------------- | ----------------- |
| `highlightChangeTitle(highlightPk, title)`      | Renomear          |
| `highlightChangeCover(highlightPk, mediaId)`    | Trocar a capa     |
| `highlightAddStories(highlightPk, mediaIds)`    | Adicionar stories |
| `highlightRemoveStories(highlightPk, mediaIds)` | Remover stories   |

```ts
await client.mediaExtras.highlightChangeTitle(highlightPk, 'Novo título')
await client.mediaExtras.highlightAddStories(highlightPk, [storyPk])
```

Variantes V1 explícitas: `userHighlightsV1()` e `infoV1()`, nas mesmas
rotas privadas da tray e do reel.

## Exemplo completo

Veja [`examples/stories/exemplos/stories-e-destaques.ts`](../examples/stories/exemplos/stories-e-destaques.ts).
