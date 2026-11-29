# Contribuindo

Obrigado por contribuir com o `igrafy`. Este documento descreve o fluxo de trabalho e as convenções do projeto.

## Fluxo

1. Crie um branch a partir de `main` com prefixo `feat/`, `fix/`, `docs/` ou `refactor/`.
2. Faça mudanças pequenas e com testes.
3. Rode a validação completa antes de abrir um pull request.
4. Use commits convencionais, por exemplo `feat(mcp): adicionar transporte stdio`.

## Convenções de código

- Exports **nomeados** apenas: nunca `export default` e nunca `enum` do TypeScript. Para valores fechados, use objetos `as const` e um type alias.
- Comentários de código em **inglês**; documentação, exemplos e mensagens de erro voltadas ao usuário em **português**.
- Prettier sem ponto e vírgula, aspas simples, 4 espaços e largura 100 (`npm run format`).
- Zero dependências de runtime. Novas dependências precisam de justificativa e aprovação.
- Transportes (HTTP, MQTT, MCP, captcha, renderização de mídia) são **injetados**. Não inclua binários nativos nem chamadas diretas de rede em módulos de domínio.
- Nunca registre cookies, tokens, senhas, segredos TOTP ou corpos de resposta sensíveis. Use `IG_TEST_USER`/`IG_TEST_PASS` por variáveis de ambiente em checagens manuais.

## Arquivos gerados

Os seguintes arquivos são versionados e gerados por scripts; altere o gerador, nunca o arquivo diretamente:

| Arquivo | Gerador |
|---|---|
| `src/compatibility/reference-client.ts` | `npm run generate:compat` |
| `src/compatibility/reference-extras.ts` | `python3 scripts/generate-reference-extras.py` |
| `src/domain/types/reference-models.ts` | `python3 scripts/generate-reference-types.py` |
| `src/reference/reference-constants.ts` | `python3 scripts/generate-reference-constants.py` |
| `docs/auditoria-modulos.md`, `docs/auditoria-simbolos.md` | `python3 scripts/generate-parity-audit.py` |

## Validação

```bash
npm run format
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
npm pack --dry-run
```

Para o MCP, valide também o servidor stdio com o exemplo `examples/mcp/exemplos/servidor-stdio.ts`. Para paridade, regenere os anexos e confirme que a coluna `AUSENTE` está vazia.

## Pull request

Descreva o comportamento observado, o comportamento esperado e os comandos executados. Se a mudança alterar a API pública, atualize `README.md`, `docs/` e `CHANGELOG.md` no mesmo commit.
