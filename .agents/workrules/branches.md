# Branches Semânticas

Crie uma branch por unidade de trabalho. O nome da branch é exatamente o tipo permitido — **sem sufixo, sem descrição e sem barras**.

| Branch     | Conteúdo permitido                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `feat`     | **Apenas novos recursos.** Nada de correção de bug, refatoração ou documentação nessa mesma branch. |
| `fix`      | **Apenas correções de bug.** Nada de novo recurso nessa mesma branch.                               |
| `docs`     | Apenas documentação.                                                                                |
| `refactor` | Apenas refatoração de código existente (sem mudar comportamento).                                   |
| `test`     | Apenas acréscimo ou correção de testes.                                                             |
| `perf`     | Apenas melhorias de desempenho (sem adicionar funcionalidade).                                      |
| `build`    | Apenas alterações de build/CI.                                                                      |
| `style`    | Apenas formatação que não altera comportamento.                                                     |
| `chore`    | Apenas manutenção (ex: `.gitignore`, dependências de dev).                                          |

## Nomes

- Formato fixo: `<tipo>`, por exemplo `feat`, `fix`, `docs`.
- **Não use** `feat/...`, `fix/...`, `docs/...` nem qualquer outro sufixo.
- Uma branch por assunto; se precisar de tipos diferentes, faça commits/branches separadas e mescle na principal.

## Regras de uso

- **Não trabalhe na branch principal** (`main`/`master`). Crie sempre uma branch a partir dela.
- Uma branch `feat` não deve conter `fix`, e uma `fix` não deve conter `feat`. Se precisar de ambos, abra duas branches e dois PRs.
- Antes de abrir o PR, faça **rebase** sobre a principal mais recente para manter o histórico linear:
    ```bash
    git fetch origin
    git rebase origin/main
    ```
- Se o rebase gerar conflitos, resolva e continue com `git rebase --continue`; nunca faça merge da principal dentro da feature branch.
- Mantenha a branch atualizada até o merge; evite PRs parados por muito tempo.

## Pull requests

- Título do PR no mesmo padrão de commit convencional (ex: `feat(coordinators): coordenador de threads`).
- Descreva **o que muda** e **por quê**, com passos de teste e impacto em compatibilidade.
- Use **squash merge** quando o histórico da branch for ruidoso, preservando um commit convencional no destino.
- Não faça merge de PR com CI vermelho, conflitos pendentes ou revisão solicitada em aberto.

## Proteção da principal

- `main` é protegida: sem push direto, sem force-push.
- Todo merge entra por PR com CI verde.
- Tags de release seguem SemVer (`v0.1.0`, `v0.2.0`, ...).
