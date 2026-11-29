# Regras de Trabalho — @igrafy/

Estas regras valem para qualquer pessoa ou agente que contribua com o repositório. Elas complementam o que já está documentado em [`README.md`](./README.md) (seção "Convenções de contribuição") e não substituem o código existente; quando houver conflito, o README prevalece.

---

## 1. Commits Convencionais

Todo commit deve seguir a [especificação Conventional Commits](https://www.conventionalcommits.org/) na forma:

```
<tipo>[escopo opcional]: <descrição>
```

### Tipos permitidos

| Tipo       | Quando usar                                                                       |
| ---------- | --------------------------------------------------------------------------------- |
| `feat`     | Apenas **novos recursos** (funcionalidade nova para o usuário).                   |
| `fix`      | Apenas **correções de bug** (algo que estava quebrado ou errado).                 |
| `docs`     | Apenas alterações em documentação (README, comentários, JSDoc/TSDoc).             |
| `style`    | Apenas formatação (espaços, aspas, ponto e vírgula) que não altera comportamento. |
| `refactor` | Apenas reestruturação de código sem mudar comportamento nem corrigir bug.         |
| `perf`     | Apenas melhorias de desempenho (sem adicionar funcionalidade).                    |
| `test`     | Apenas acréscimo ou correção de testes.                                           |
| `build`    | Apenas alterações que afetam o build (scripts, tsconfig, dependências de build).  |
| `ci`       | Apenas alterações em arquivos de integração contínua.                             |
| `chore`    | Tarefas de manutenção que não afetam o código de produção (ex: `.gitignore`).     |
| `revert`   | Reverte um commit anterior.                                                       |

### Regras de uso

- Um commit deve ter **apenas um tipo principal**. Não misture `feat` e `fix` no mesmo commit.
- A descrição deve ser em **imperativo presente**, lowercase, sem ponto final: `adicionar coordenador de threads`, não `adicionado` nem `adicionando`.
- O escopo é opcional e deve ser curto: `feat(coordinators): adicionar coordenador de threads`.
- Commits devem ser agrupados por **contexto**, não atômicos por arquivo (conforme o README).
- Não use `git commit --amend` em commits já enviados ao repositório remoto.

### Exemplos válidos

```
feat: adicionar suporte a cutout stickers
fix(coordinators): corrigir parse de timestamp de mensagem
docs: atualizar exemplo de login via sessionid
refactor(domain): extrair porta de mensagens da entidade
test(use-cases): adicionar teste de mark-online
chore: atualizar tsconfig para build de tipos
```

---

## 2. Branchs Semânticas

Crie uma branch por unidade de trabalho, usando o prefixo correspondente ao tipo de alteração. O prefixo determina **o que a branch pode conter**:

| Prefixo     | Conteúdo permitido                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------- |
| `feat/`     | **Apenas novos recursos.** Nada de correção de bug, refatoração ou documentação nessa mesma branch. |
| `fix/`      | **Apenas correções de bug.** Nada de novo recurso nessa mesma branch.                               |
| `docs/`     | Apenas documentação.                                                                                |
| `refactor/` | Apenas refatoração de código existente (sem mudar comportamento).                                   |
| `test/`     | Apenas acréscimo ou correção de testes.                                                             |
| `perf/`     | Apenas melhorias de desempenho.                                                                     |
| `build/`    | Apenas alterações de build/CI.                                                                      |
| `chore/`    | Apenas manutenção (ex: `.gitignore`, dependências de dev).                                          |

### Regras de uso

- Nomeie a branch como `<tipo>/<descricao-resumida>`: `feat/coordenador-de-threads`, `fix/parse-timestamp-mensagem`.
- Uma branch `feat/` não deve conter `fix`, e uma `fix/` não deve conter `feat`. Se precisar de ambos, abra duas branches e faça dois PRs.
- Não trabalhe diretamente na branch principal (`main`/`master`). Sempre crie uma branch a partir dela e faça merge via pull request.
- Antes de abrir o PR, rebase a branch sobre a mais recente da principal para manter o histórico linear.

---

## 3. Clean Code e Clean Architecture

O projeto segue Clean Code e Clean Architecture com camadas bem definidas e dependência sempre apontando **para dentro**:

```
domain  <-  application  <-  infrastructure  <-  client
```

### Regras de camadas

- **`domain/`**: entidades, erros e portas de domínio. Não conhece nenhuma camada externa (`application`, `infrastructure`, `client`). Não importa de fora de si mesmo.
- **`application/`**: coordenadores, portas e casos de uso. Conhece `domain`, mas **não** conhece `infrastructure` nem `client`.
- **`infrastructure/`**: adaptadores HTTP, sessão, mídia, logging, realtime, config. Conhece `domain` e `application`, mas **não** conhece `client`.
- **`client/`**: raiz de composição (`IGClient`), helpers e barrel público. Compõe tudo, conhece todas as camadas.
- **`core/`**, **`utils/`**, **`types/`**, **`shared/`**, **`realtime/`**, **`compatibility/`**: primitivos compartilhados, fachadas e aliases; respeitam a mesma direção de dependência.

### Estilo de código (sem menção direta a ferramentas externas)

- Use **exportações nomeadas** apenas. Não use `export default` nem `enum`.
- Entidades de domínio são classes puras ou interfaces; não dependem de frameworks de infraestrutura.
- Casos de uso e coordenadores orquestram chamadas através de **portas** (interfaces), não através de implementações concretas de infraestrutura.
- Funções pequenas, com uma única responsabilidade e nomes descritivos em inglês.
- Evite `any`. Prefira tipos explícitos, `readonly` e tipos imutáveis sempre que possível.
- Trate erros com tipos de erro de domínio (`src/domain/errors.ts`) em vez de strings soltas.
- Não acrescente lógica de negócio em adaptadores de infraestrutura; eles apenas traduzem entrada/saída.
- Mantenha testes próximos ao código que testam (pastas `__tests__/` ao lado dos módulos).
- Todo arquivo novo deve ter tipos TypeScript completos e passar no `npm run typecheck` e no `npm run format`.

---

## 4. Fluxo de Contribuição

1. Crie uma branch semântica a partir da principal.
2. Desenvolva seguendo as regras de commits, branchs e arquitetura acima.
3. Rode localmente antes de enviar:
    - `npm run typecheck` — verificação de tipos
    - `npm run format` — formatação (Prettier: aspas simples, sem ponto e vírgula, 4 espaços, largura 100)
    - `npm test` — execução dos testes
4. Faça commits convencionais, um por unidade lógica de contexto.
5. Abra um pull request descrevendo o que muda e por quê.

---

> Observação: este arquivo fica em `.agents/workrules/workrules.md` para ser lido por agentes e humanos que trabalhem no repositório. Mantenha-o sincronizado com o `README.md` quando as convenções mudarem.
