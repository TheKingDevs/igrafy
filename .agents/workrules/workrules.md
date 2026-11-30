# Regras de Trabalho — @igrafy/

Este diretório reúne as regras de trabalho do repositório, separadas por tema para facilitar a consulta por pessoas e agentes. Elas complementam o [`README.md`](../../README.md) (seção "Convenções de contribuição"); em caso de conflito, o README prevalece.

## Arquivos

| Arquivo                                | Cobre                                                                 |
| -------------------------------------- | --------------------------------------------------------------------- |
| [`commits.md`](./commits.md)           | Commits convencionais, tipos, escopos e exemplos.                     |
| [`branches.md`](./branches.md)         | Branchs semânticas, nomes, PRs e proteção da branch principal.        |
| [`architecture.md`](./architecture.md) | Clean Architecture do igrafy, camadas, regra de dependência e portas. |
| [`code-style.md`](./code-style.md)     | Convenções de código, exports, tipos, erros e formatação.             |
| [`testing.md`](./testing.md)           | Estratégia de testes, localização, nomes e comandos.                  |
| [`workflow.md`](./workflow.md)         | Fluxo de contribuição, comandos obrigatórios e checklist de PR.       |

## Os três pilares

1. **Commits convencionais** (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`, ...), agrupados por contexto.
2. **Branches semânticas** (`feat`, `fix`, `docs`, ... — exatamente o nome do tipo, sem sufixo), em que o nome determina o que a branch pode conter.
3. **Clean Code e Clean Architecture**, com dependência sempre apontando para dentro (`domain ← application ← infrastructure ← client`), exports nomeados, sem `enum` e sem `export default`.

## Ordem de leitura sugerida

1. [`workflow.md`](./workflow.md) — como contribuir do início ao PR.
2. [`commits.md`](./commits.md) e [`branches.md`](./branches.md) — como nomear commits e branches.
3. [`architecture.md`](./architecture.md) e [`code-style.md`](./code-style.md) — onde e como escrever o código.
4. [`testing.md`](./testing.md) — como validar a mudança.

> Mantenha estas regras sincronizadas com o `README.md` e com a estrutura real de `src/` quando as convenções mudarem.
