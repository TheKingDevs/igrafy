# Fluxo de Contribuição

## Passo a passo

1. **Atualize a principal** e crie uma branch semântica:
    ```bash
    git checkout main
    git pull --ff-only
    git checkout -b feat
    ```
2. **Desenvolva** seguindo [`architecture.md`](./architecture.md) e [`code-style.md`](./code-style.md).
3. **Valide localmente** (obrigatório antes de commitar):
    ```bash
    npm run typecheck    # tsc --noEmit
    npm run lint         # eslint
    npm run format:check # prettier
    npm test             # node --test via tsx
    ```
4. **Commite** em unidades lógicas, seguindo [`commits.md`](./commits.md):
    ```bash
    git add -A
    git commit -m "feat(coordinators): adicionar coordenador de threads"
    ```
5. **Rebase** sobre a principal antes do PR:
    ```bash
    git fetch origin
    git rebase origin/main
    ```
6. **Abra o PR** com título convencional, descrição do quê/por quê, passos de teste e impacto.
7. **Ao finalizar a entrega**, crie ou atualize `resume.md` na raiz com o resumo final completo:
    - o que foi implementado/corrigido;
    - validações estáticas e resultados (`format:check`, `typecheck`, `lint`, `test`, `build`, smokes, `npm pack`);
    - validações ao vivo com **somente IDs e status** — nunca cookies, tokens, sessionids, corpos de mensagem ou credenciais;
    - estado final do git (branches sem sufixo, commits e merges em `main`);
    - pendências e recomendações de segurança.

## Comandos do projeto

| Comando                   | O que faz                                            |
| ------------------------- | ---------------------------------------------------- |
| `npm run typecheck`       | Verifica tipos (`tsc --noEmit`).                     |
| `npm run lint`            | Lint (`eslint`).                                     |
| `npm run lint:fix`        | Lint com correção automática.                        |
| `npm run format`          | Formata com Prettier (`src`, `scripts`, `examples`). |
| `npm run format:check`    | Valida formatação sem alterar.                       |
| `npm test`                | Roda a suíte.                                        |
| `npm run test:watch`      | Suíte em watch.                                      |
| `npm run build`           | Clean + CJS + ESM + tipos.                           |
| `npm run generate:compat` | Regenera a fachada de compatibilidade.               |

## Checklist de PR

- [ ] Branch semântica correta (`feat`, `fix`, `docs`, ... — sem sufixo) e rebaseada sobre `main`.
- [ ] Commits convencionais, agrupados por contexto.
- [ ] `typecheck`, `lint`, `format:check` e `test` verdes.
- [ ] Testes cobrindo o comportamento novo/corrigido.
- [ ] TSDoc em API pública nova ou alterada.
- [ ] Sem `any`, sem `enum`, sem `export default`.
- [ ] Dependência entre camadas respeitada (`domain ← application ← infrastructure ← client`).
- [ ] `README.md`/docs atualizados quando a API pública muda.
- [ ] Sem segredos, tokens ou sessionids no código/testes.

## Definition of Done

- CI verde no PR.
- Revisão aprovada.
- Sem conflitos com `main`.
- Documentação e exemplos coerentes com a mudança.
- `resume.md` criado/atualizado com o resumo final completo e sem segredos.
