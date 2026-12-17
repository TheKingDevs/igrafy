# Insights

`client.insights` consulta métricas de conta e de mídia pelo endpoint
`ads/graphql/`. Os dados retornados variam conforme a conta e o tipo de post.

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionPath: './sessao.json' })
await client.loginBySessionId(process.env.IG_SESSION_ID!)
```

## Conta

```ts
const conta = await client.insights.account()
console.log(Object.keys(conta))
```

## Mídia

```ts
const pk = client.posts.pkFromCode(process.env.IG_SHORTCODE!)
const midia = await client.insights.media(pk)
```

## Consulta customizada

`feed` aceita um `docId` e `queryParams` livres, além de repassar campos extras
para o GraphQL:

```ts
const resultado = await client.insights.feed({
    docId: process.env.IG_INSIGHTS_DOC_ID,
    queryParams: { surface: 'account', timeframe: 'last_30_days' }
})
```

| Método                   | Retorno        | Descrição                                      |
| ------------------------ | -------------- | ---------------------------------------------- |
| `account()`              | `JsonRecord`   | Insights da conta autenticada                  |
| `media(mediaPk)`         | `JsonRecord`   | Insights de um post/Reel                       |
| `feed(options?)`         | `JsonRecord`   | Consulta GraphQL customizada                   |
| `mediaFeedAll(options?)` | `JsonRecord[]` | Todas as mídias do feed de insights, paginadas |

`mediaFeedAll()` pagina a superfície de grade de posts até o cursor acabar
ou `count` itens serem coletados (`count: 0` drena tudo), com filtros
tipados: `postType` (`InsightsPostType`), `timeFrame`
(`InsightsTimeFrame`), `dataOrdering` (`InsightsDataOrdering`) e `sleepMs`
entre páginas. Valores fora dos conjuntos aceitos lançam erro antes da
rede, e a chamada exige login em conta business/creator.

`feed` envia `query_params` como JSON, `locale`, `vc_policy: 'insights_policy'`,
`strip_nulls` e `strip_defaults`. Use `docId` quando souber o documento exato;
sem ele, o endpoint usa o documento padrão da superfície.

## Exemplo completo

Veja [`examples/insights/exemplos/insights.ts`](../examples/insights/exemplos/insights.ts).

`account()` e `media()` retornam diretamente o nó de insights, sem o
envelope GraphQL externo. `mediaFeedAll()` aceita dez ordenações:
`REACH_COUNT`, `LIKE_COUNT`, `FOLLOW`, `SHARE_COUNT`, `BIO_LINK_CLICK`,
`COMMENT_COUNT`, `IMPRESSION_COUNT`, `PROFILE_VIEW`, `VIDEO_VIEW_COUNT` e
`SAVE_COUNT`. Entre páginas há espera padrão de 2 segundos; ajuste com
`sleepMs` (`0` desliga).
