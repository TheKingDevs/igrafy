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

`igrafy/helpers` expõe `instantHistory(client, amount?, endCursor?)`, `sendInstant(client, source, options?)` e `deleteInstant(client, mediaId)`.

Exemplo executável: `examples/instants/exemplos/historico-e-envio.ts`.

## Estado da validação

O fluxo `history → send → delete → history` foi exercitado com sessão autorizada: a publicação retornou `status: ok`, o histórico passou a conter o item e a exclusão removeu-o. Como o recurso é experimental, mantenha o tratamento de erro no chamador e não confie em disponibilidade permanente.

Envio e exclusão usam requisições assinadas. O envio exige imagem JPEG, PNG,
WebP ou GIF com dimensões legíveis no cabeçalho e publica largura/altura
reais.
