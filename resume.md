# Resume

## Escopo executado

- Finalizada a implementação de `viewOnce`/`viewMode` no Direct para mídia efêmera.
- Adicionados TSDoc aos métodos públicos do `MessageCoordinator`.
- Removidas referências de paridade/compatibilidade/projeto Python e artefatos relacionados da base pública.
- Documentação revisada para refletir comportamento real do código atual.
- Validações automatizadas e teste ao vivo executados.

## Implementação de `viewOnce`/`viewMode`

- `src/domain/types/message.ts`: adicionados `IGDisappearingViewMode`, `IGMediaViewMode`, e opções `viewOnce`/`viewMode`.
- `src/application/coordinators/message-coordinator.ts`: resolve/normaliza modos (`permanent` padrão); conflito `viewOnce`+`viewMode` incompatível gera `TypeError`; efêmero rejeitado para áudio; upload recebe `ephemeralMediaViewMode`; imagem efêmera via `direct_v2/threads/broadcast/raven_attachment/` com `view_mode`, `original_media_type: '1'`, `upload_id`; vídeo efêmero via `raven_attachment/?video=1`; fluxo permanente preservado.
- `src/infrastructure/media/rupload-client.ts`: suporte a `ephemeralMediaViewMode` no probe/POST e `x-entity-length` com tamanho total do arquivo.
- Testes: `src/application/coordinators/__tests__/message-coordinator.test.ts`.

## Remoção de referências/paridade/Python

- Removidos `src/compatibility/`, `src/reference/`, `src/domain/types/reference-models.ts`, docs de auditoria/paridade/compatibilidade e exemplos de paridade/compatibilidade.
- Limpos exports/subpaths em `package.json`, `src/index.ts`, `src/types/index.ts`.
- Docs, README, CONTRIBUTING, exemplos e comentários atualizados para estado real, sem referências ao projeto Python.

## Versão

- `package.json` e `package-lock.json`: `0.1.0`.
- `CHANGELOG.md`: consolidado em `[0.1.0] - 2026-11-29`.

## Validação

- `npm run format:check` ✅
- `npm run typecheck` ✅
- `npm run lint` ✅ (0 erros, 12 warnings preexistentes)
- `npm test` ✅ (221 testes, 52 suites, 0 falhas)
- `npm run build` ✅
- Smoke CJS/ESM/MCP ✅
- `npm pack --dry-run` ✅ (`igrafy-0.1.0.tgz`)

## Validação ao vivo

- Sessão existente `/tmp/opencode/igrafy-session.json` via `sessionPath`, `realtime: { autoConnect: false }`; sem exposição de segredos.
- Imagem com `viewOnce: true`: **ok**.
- Vídeo com `viewMode: 'replayable'`: **ok**.

## Ressalvas

- Recurso efêmero depende da API privada do Instagram e pode variar por conta/região/versão.
- Não houve push para remoto.
