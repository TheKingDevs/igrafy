# Commits Convencionais

Todo commit segue a [especificação Conventional Commits](https://www.conventionalcommits.org/) na forma:

```
<tipo>[escopo opcional]: <descrição>
```

## Tipos permitidos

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

## Escopos do projeto

Use o escopo para indicar a área afetada. Escopos sugeridos, alinhados com `src/`:

`domain`, `application`, `infrastructure`, `client`, `core`, `utils`, `types`, `shared`, `realtime`, `compatibility`, `mcp`, `coordinators`, `use-cases`, `session`, `http`, `media`, `build`, `deps`, `docs`, `tests`.

## Regras de uso

- Um commit deve ter **apenas um tipo principal**. Não misture `feat` e `fix` no mesmo commit.
- A descrição é em **imperativo presente**, lowercase, sem ponto final: `adicionar coordenador de threads`, não `adicionado` nem `adicionando`.
- O escopo é opcional e curto: `feat(coordinators): adicionar coordenador de threads`.
- Agrupe por **contexto**, não de forma atômica por arquivo (conforme o README).
- Quebre a linha de assunto em no máximo 72 caracteres; detalhes vão no corpo.
- Referencie issues no rodapé (`Refs: #123`, `Closes: #123`).
- Não use `git commit --amend` em commits já enviados ao repositório remoto.
- Mudanças incompatíveis: adicione `!` após o tipo/escopo (`feat(client)!: renomear send`) e explique no rodapé `BREAKING CHANGE:`.

## Exemplos válidos

```
feat: adicionar suporte a cutout stickers
feat(coordinators): adicionar coordenador de threads
fix(coordinators): corrigir parse de timestamp de mensagem
fix(domain): normalizar ids numéricos em IGMessage
docs: atualizar exemplo de login via sessionid
refactor(domain): extrair porta de mensagens da entidade
test(use-cases): adicionar teste de mark-online
perf(http): reduzir alocação no assinador de corpo
build: atualizar tsconfig para build de tipos
chore(deps): atualizar typescript para 5.9
```
