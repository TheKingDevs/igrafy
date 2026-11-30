# Clean Architecture e Clean Code

O igrafy segue Clean Architecture com camadas explícitas. A regra central é simples: **as dependências apontam sempre para dentro**.

```
client  →  infrastructure  →  application  →  domain
```

## Camadas de `src/`

| Pasta             | Papel                                                                                           | Pode importar                                           |
| ----------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `domain/`         | Entidades (`IGMessage`, `IGThread`, `IGUser`), erros (`errors.ts`) e portas de domínio.         | Apenas `domain/` e primitivos puros.                    |
| `application/`    | Coordenadores, portas de aplicação e casos de uso (`use-cases/`). Orquestram regras de negócio. | `domain/`, `application/` e utilidades puras.           |
| `infrastructure/` | Adaptadores: `http/`, `session/`, `media/`, `logging/`, `realtime/`, `auth/`, `config/`.        | `domain/`, `application/` e bibliotecas externas.       |
| `client/`         | Raiz de composição: `IGClient`, `helpers.ts` e barrel público. Liga tudo.                       | Todas as camadas.                                       |
| `core/`           | Primitivos compartilhados (ex: `retry.ts`).                                                     | Nada de `application/` para cima.                       |
| `utils/`          | Utilidades puras: ids, JSON, random, tempo, validação, streams.                                 | Apenas dependências puras.                              |
| `types/`          | Barrel público dos tipos de domínio.                                                            | `domain/`.                                              |
| `shared/`         | Alias de compatibilidade para os utilitários públicos.                                          | `utils/`.                                               |
| `realtime/`       | Fachada pública do transporte MQTToT/FBNS.                                                      | `infrastructure/`, `application/`.                      |
| `compatibility/`  | Fachada com nomes da implementação de referência (TSDoc e delegação).                           | `client/`, `application/`.                              |
| `mcp/`            | Adaptador MCP isolado (tools, resources, prompts, transport).                                   | `client/`, `application/`. Não é importado pelo núcleo. |

### Regras de dependência

- `domain/` **não** importa de `application/`, `infrastructure/`, `client/` nem de bibliotecas externas.
- `application/` **não** importa de `infrastructure/` nem de `client/`; fala com o mundo por **portas** (interfaces).
- `infrastructure/` **não** importa de `client/`; implementa as portas definidas em `domain/`/`application/`.
- `client/` é o único lugar que conhece todas as camadas e monta as dependências concretas.
- `mcp/` é um adaptador de borda: consome `IGClient`/coordenadores, nunca o contrário.
- Nenhum módulo pode criar um ciclo de importação entre camadas.

## Portas e adaptadores

- Defina contratos como `interface` em `domain/ports/` ou `application/ports/`.
- Casos de uso e coordenadores recebem **portas**, não classes concretas de infraestrutura.
- Adaptadores de infraestrutura apenas traduzem entrada/saída (HTTP, sessão, mídia, MQTT); não colocam regra de negócio.
- Injeção de dependência é feita na raiz de composição (`client/`), não com singletons globais.

## Onde colocar código novo

- Regra de negócio/entidade → `domain/` (entidade) ou `application/use-cases/` (orquestração).
- Chamada a endpoint/transport → `infrastructure/` como adaptador de uma porta.
- Exposição pública nova → `client/` e barrel (`src/index.ts`) + subpath em `package.json` se necessário.
- Utilitário puro reutilizável → `utils/`.
- Integração com protocolo externo (ex: MCP) → pasta própria de borda (`mcp/`), sem tocar no núcleo.

## Clean Code

- Funções pequenas, com **uma responsabilidade** e nomes descritivos.
- Prefira composição a herança; evite estado global mutável.
- Trate erro com tipos de domínio (`src/domain/errors.ts`), não com strings soltas.
- Não vaze detalhes de infraestrutura para `domain/`/`application/` (ex: tipos de `fetch`, `socket`, `zlib`).
- Comentários e TSDoc explicam **o porquê**, não o óbvio.
- Sem `enum` e sem `export default` (ver [`code-style.md`](./code-style.md)).
