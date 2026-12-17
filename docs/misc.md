# Utilidades e consultas extras

`client.misc` reúne endpoints pequenos que não pertencem a um coordenador
específico. Todos são de leitura, exceto `shareToStory`, `setAiInfo`,
`convertTo*` e `updateInboxTrayLastSeen`.

## Perfil e localização

```ts
const perfil = await client.misc.userShortGql(userId)
const local = await client.misc.locationBuild(locationPk)

await client.misc.shareToStory(mediaPk)
```

| Método                      | Retorno      | Descrição                               |
| --------------------------- | ------------ | --------------------------------------- |
| `userShortGql(userId)`      | `JsonRecord` | Perfil compacto via GraphQL web         |
| `locationBuild(locationPkOuRegistro)` | `JsonRecord` | Normaliza um local para stickers/config, preservando `external_id_source` (`facebook_places`/`meta_places`) |
| `shareToStory(mediaId)`     | `JsonRecord` | Compartilha mídia existente no story    |

## Feed, busca e novidades

```ts
const existe = await client.misc.newFeedExist()
const typeahead = await client.misc.typeahead('igrafy', 10)
const tray = await client.misc.updateInboxTrayLastSeen()
const regiao = await client.misc.realtimeRegionHint()
```

| Método                               | Retorno      | Descrição                         |
| ------------------------------------ | ------------ | --------------------------------- |
| `newFeedExist()`                     | `boolean`    | Se há posts novos no feed         |
| `typeahead(query, amount?)`          | `JsonRecord` | Typeahead combinado               |
| `typeaheadStream(query, amount?)`    | `JsonRecord` | Typeahead em stream               |
| `updateInboxTrayLastSeen()`          | `JsonRecord` | Marca a tray de Direct como vista |
| `realtimeRegionHint()`               | `JsonRecord` | Dica de região do MQTT            |
| `topAudioTrendsEligibleCategories()` | `JsonRecord` | Categorias de áudio em alta       |
| `memoriesPog()`                      | `JsonRecord` | Lembranças                        |

## Coleções, comentários e exploração

```ts
const midias = await client.misc.collectionMediasByName('Receitas', 20)
const comentario = await client.misc.commentInfo(mediaPk, commentPk)
const explorar = await client.misc.explorePageMediaInfo(mediaPk)
```

| Método                              | Retorno        | Descrição                    |
| ----------------------------------- | -------------- | ---------------------------- |
| `collectionMediasByName(name, n?)`  | `JsonRecord[]` | Mídias da coleção pelo nome  |
| `collectionMediasV1(id, n?)`        | `JsonRecord[]` | Variante legada por id       |
| `commentInfo(mediaId, commentPk)`   | `JsonRecord`   | Comentário individual        |
| `commentInfos(mediaId, commentIds)` | `JsonRecord`   | Vários comentários           |
| `explorePageMediaInfo(mediaPk)`     | `JsonRecord`   | Metadados na página Explorar |
| `standaloneFundraiserInfo(id)`      | `JsonRecord`   | Campanha de arrecadação (`client.fundraiser.standaloneFundraiserInfoV1` é a variante V1) |

## Conta

```ts
await client.misc.setAiInfo(true)
await client.misc.convertToCreator({ categoryId: '2347428775505624' })
```

`client.account` expõe os mesmos fluxos como `accountSetAiInfo`,
`accountConvertToProfessional`, `accountConvertToBusiness` e
`accountConvertToCreator`. Prefira `client.account` em código novo quando a
operação for sobre o perfil autenticado; as variantes de `misc` existem por
compatibilidade.

## Exemplo completo

Veja [`examples/misc/exemplos/consultas-extras.ts`](../examples/misc/exemplos/consultas-extras.ts).
