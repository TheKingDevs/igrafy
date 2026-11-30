# Convenções de Código

## Módulos e exports

- **Somente exportações nomeadas.** Proibido `export default`.
- Proibido `enum`. Use union types: `type Status = 'ativo' | 'inativo'`.
- Importações de módulos locais usam a extensão `.js` (ESM/NodeNext): `import { x } from './y.js'`.
- Prefira `import type` para tipos puros (`@typescript-eslint/consistent-type-imports`).
- Escreva o código-fonte em **inglês**; exemplos e docs podem estar em português.

## Tipos

- Sem `any`. Para valor desconhecido use `unknown` + narrowing por type guard.
- `strict: true` está sempre ativo; não desative regras estritas localmente sem justificativa documentada.
- Prefira `readonly` em propriedades de entidades e em arrays que não mudam.
- Prefira tipos explícitos em APIs públicas (retorno de funções exportadas).
- Sem `as` desnecessário; prefira narrowing real (typeof, in, instanceof, type guards).
- Sem `enum`, sem namespace, sem `export =`.
- `noFallthroughCasesInSwitch` e `noImplicitReturns` estão ativos: cubra todos os ramos.

## Erros

- Erros de domínio vivem em `src/domain/errors.ts` e são tipos próprios.
- Não lance strings nem objetos literais; lance `Error`/subclasse de domínio com mensagem clara.
- Adaptadores traduzem erros externos para erros de domínio antes de subir a camada.

## Nomes

- `PascalCase` para classes, interfaces e tipos.
- `camelCase` para variáveis, funções e métodos.
- `UPPER_SNAKE_CASE` apenas para constantes reais.
- Sufixos claros: `...Coordinator`, `...UseCase`, `...Port`, `...Store`, `...Error`.
- Booleanos com prefixo `is`/`has`/`can` (`isReaction`, `hasMedia`).

## Funções e classes

- Uma responsabilidade por função; evite funções longas.
- Prefira parâmetros nomeados (objeto de opções) quando houver mais de 2–3 argumentos.
- Entidades de domínio não dependem de frameworks nem de infraestrutura.
- Evite `this` mutável em lógica de negócio; prefira valores imutáveis.

## Formatação (Prettier)

Configuração em `.prettierrc`:

| Opção           | Valor   |
| --------------- | ------- |
| `semi`          | `false` |
| `singleQuote`   | `true`  |
| `trailingComma` | `none`  |
| `tabWidth`      | `4`     |
| `printWidth`    | `100`   |
| `endOfLine`     | `lf`    |

- Rode `npm run format` antes de commitar; o CI valida com `npm run format:check`.
- Não reformate arquivos fora do escopo da mudança.

## Lint (ESLint)

- Configuração em `eslint.config.mjs` (flat config) com `@typescript-eslint`.
- Regras relevantes: `no-explicit-any`, `no-floating-promises`, `no-misused-promises`, `consistent-type-imports`.
- Rode `npm run lint` e corrija antes do PR; `npm run lint:fix` aplica correções automáticas.

## Documentação

- TSDoc em toda API pública (classe, método, tipo exportado).
- Documente o **porquê** e efeitos colaterais; não repita o nome do parâmetro.
- Exemplos de uso vivem em `examples/`, separados por área.
