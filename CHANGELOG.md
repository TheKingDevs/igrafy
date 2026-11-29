# Changelog

Todas as mudanças relevantes deste pacote são documentadas aqui. O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e a versão segue [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [Não publicado]

### Adicionado

- Auditoria completa da árvore de referência: 1.251 nomes públicos exclusivos mapeados lado a lado em `docs/auditoria-modulos.md` e `docs/auditoria-simbolos.md`.
- `ReferenceExtras` com 161 helpers de compatibilidade e o entrypoint `buildMain` do StoryBuilder.
- `src/reference/` com extractors, share, settings, captcha, zonas, imagem, story, protocolo Compact Thrift, transportes injetados e constantes geradas por AST.
- 110 exceções da referência em `src/domain/errors.ts`, seis perfis de app em `src/infrastructure/config/constants.ts` e 83 interfaces geradas em `src/domain/types/reference-models.ts`.
- Subpath `igrafy/reference` com exports nomeados da camada de paridade.
- Testes de contrato para a camada de paridade (201 testes no total).

### Alterado

- `ReferenceClient` continua com os 548 aliases validados e passa a conviver com `ReferenceExtras` e os aliases estruturais de `reference-mixins.ts`.
- Documentação de paridade ampliada com limites explícitos de transportes nativos e renderização injetada.

## [0.1.0] - 2026-11-29

### Adicionado

- Cliente `IGClient` com coordenadores tipados, sessão persistível (memória, JSON e SQLite), realtime MQTToT/FBNS e MCP sobre transporte injetado.
- Fachada `ReferenceClient` com 548 aliases da implementação de referência.
- Fluxo de login CAA com USDID, attestation, Bloks, TOTP e fallback legacy.
- Servidor MCP stdio e cliente em memória em `src/mcp/`.
- CI, governança e exemplos em português.

[0.1.0]: https://github.com/TheKingDevs/igrafy/releases/tag/v0.1.0
