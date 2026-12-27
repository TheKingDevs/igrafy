# Instants (QuickSnaps)

> **Experimental.** Instants usam superfícies privadas sujeitas a rollout por conta/região. O contrato pode mudar sem aviso; trate erros como diagnóstico e não como garantia de publicação.

O coordinator `client.instants` implementa o fluxo de Instants/QuickSnaps com a mesma sessão privada usada pelo Direct.

## Pré-requisitos

- Sessão autenticada (`login`, `loginBySessionId` ou `importSettings`).
- Conta com o recurso habilitado pelo Instagram.
- Imagem local, URL ou bytes; vídeo/áudio não são suportados neste fluxo.

## Histórico paginado

```ts
const history = await client.instants.history(20)
const edges = Array.isArray(history.edges) ? history.edges : []

if (history.page_info?.has_next_page) {
    const next = await client.instants.history(20, String(history.page_info.end_cursor))
}
```

O retorno é o payload cru do GraphQL (`edges` e `page_info`). `endCursor` aceita o `end_cursor` da página anterior.

## Feed de amigos (recebidos)

```ts
const feed = await client.instants.feed()
const items = Array.isArray(feed.items_ordered_by_time)
    ? feed.items_ordered_by_time
    : []
```

Instants ativos de quem a conta segue vêm de `IGQuickSnapGetQuickSnapsQuery`
(campo raiz `xdt_get_quick_snaps`), não do Direct nem do histórico: o
histórico é só o arquivo da própria conta e o Direct só carrega menções e
itens `raven_media`. A consulta exige o app id do Instants/Moonshot por
operação — com o app id comum o servidor responde 200 com feed vazio. Buscar
o feed não marca nada como visto; nunca chame a mutação de visto só para
descobrir ou baixar. Cada item é um `XDTMediaDict` (`media_type` 1 foto,
2 vídeo, `taken_at`, `user`, `image_versions2`/`video_versions`).

## Publicar

```ts
import { instantMediaId } from 'igrafy/coordinators'

const result = await client.instants.send('./snap.png', {
    audience: 'mutual_followers'
})

const mediaId = instantMediaId(result)
```

Opções:

| Campo      | Tipo          | Padrão             | Uso                                                    |
| ---------- | ------------- | ------------------ | ------------------------------------------------------ |
| `audience` | `string`      | `mutual_followers` | Público do Instant conforme valores do cliente oficial |
| `uploadId` | `string`      | gerado             | Reaproveita um upload já iniciado                      |
| `signal`   | `AbortSignal` | —                  | Cancela upload/configuração                            |

O upload usa `rupload_igphoto` e a publicação usa `media/configure_to_quick_snap/` com `product_type: quick_snap`. O retorno é o JSON bruto da configuração; use `instantMediaId()` para localizar o id publicado.

## Excluir

```ts
if (mediaId) {
    const deleted = await client.instants.delete(mediaId)
}
```

A exclusão usa `media/{id}/soft_delete/` e retorna `true` somente quando o
Instagram confirma com `did_delete: true`. Um `status: ok` sem essa
confirmação retorna `false`.

## Aliases standalone

`igrafy/helpers` expõe `instantFeed(client)`, `instantHistory(client, amount?, endCursor?)`, `sendInstant(client, source, options?)` e `deleteInstant(client, mediaId)`.

Exemplo executável: `examples/instants/exemplos/historico-e-envio.ts`.

## Estado da validação

O fluxo `history → send → delete → history` foi exercitado com sessão autorizada: a publicação retornou `status: ok`, o histórico passou a conter o item e a exclusão removeu-o. Como o recurso é experimental, mantenha o tratamento de erro no chamador e não confie em disponibilidade permanente.

Envio e exclusão usam requisições assinadas. O envio exige imagem JPEG, PNG,
WebP ou GIF com dimensões legíveis no cabeçalho e publica largura/altura
reais.
