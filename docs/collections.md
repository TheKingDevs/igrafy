# Coleções

Coleções organizam posts salvos. `client.collections` lista coleções e suas
mídias; `client.misc` oferece atalhos por nome.

## Listar

```ts
const colecoes = await client.collections.list()
for (const colecao of colecoes) {
    console.log(colecao.name, colecao.collection_id ?? colecao.pk)
}
```

`list()` consulta `collections/list/` com as auto-coleções e as coleções
manuais, seguindo a paginação `more_available`/`next_max_id` até esgotar.

## Resolver por nome

```ts
const pk = await client.collections.pkByName('Receitas')
if (pk) {
    const midias = await client.collections.medias(pk, 30)
    console.log(midias.length)
}
```

| Método                                          | Retorno                | Descrição                              |
| ----------------------------------------------- | ---------------------- | -------------------------------------- |
| `list()`                                        | `JsonRecord[]`         | Todas as coleções, paginadas           |
| `pkByName(name)`                                | `string?`              | PK da coleção pelo nome                |
| `mediasChunk(collectionPk, maxId?)`             | `CollectionMediasChunk` | Uma página (`items`) e o cursor `nextMaxId` |
| `medias(collectionPk, amount?, lastMediaPk?)`   | `JsonRecord[]`         | Mídias da coleção, paginadas           |
| `mediasByName(name, amount?, lastMediaPk?)`     | `JsonRecord[]`         | Resolve o nome e pagina as mídias      |
| `liked(amount?, lastMediaPk?)`                  | `JsonRecord[]`         | Atalho para a coleção especial `liked` |

O roteamento de `medias()`/`mediasChunk()` depende do identificador: id
numérico lê `feed/collection/{pk}/`, `'liked'` lê `feed/liked/` e qualquer
outro valor lê os salvos em `feed/saved/posts/`. Cada item desembrulha o
envelope `media` quando presente, então o retorno já é o registro da mídia.
`lastMediaPk` é um ponto de parada exclusivo: a mídia com esse pk não entra
no resultado. `mediasByName()` lança erro claro quando a coleção não existe.

```ts
let cursor = ''
do {
    const page = await client.collections.mediasChunk(pk, cursor)
    console.log(page.items.length)
    cursor = page.nextMaxId
} while (cursor)
```

## Atalhos por nome

```ts
const midias = await client.misc.collectionMediasByName('Receitas', 20)
const pk = await client.collections.pkByName('Receitas')
const v1 = pk ? await client.misc.collectionMediasV1(pk, 20) : []
```

`collectionMediasByName` resolve o nome e pagina; `collectionMediasV1` recebe o
**id** da coleção e usa o endpoint legado de coleções.

## Salvar em uma coleção

```ts
const pk = await client.collections.pkByName('Receitas')
await client.posts.save(mediaPk, pk)
```

## Exemplo completo

Veja [`examples/collections/exemplos/colecoes.ts`](../examples/collections/exemplos/colecoes.ts).
