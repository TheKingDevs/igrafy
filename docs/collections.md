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

`list()` consulta `collections/list/` com as auto-coleções e as coleções manuais.

## Resolver por nome

```ts
const pk = await client.collections.pkByName('Receitas')
if (pk) {
    const midias = await client.collections.medias(pk, 30)
    console.log(midias.length)
}
```

| Método                          | Retorno        | Descrição                              |
| ------------------------------- | -------------- | -------------------------------------- |
| `list()`                        | `JsonRecord[]` | Todas as coleções                      |
| `pkByName(name)`                | `string?`      | PK da coleção pelo nome                |
| `medias(collectionPk, amount?)` | `JsonRecord[]` | Mídias da coleção, paginadas           |
| `liked(amount?)`                | `JsonRecord[]` | Atalho para a coleção especial `liked` |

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
