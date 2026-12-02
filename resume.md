# Resumo final da entrega — igrafy

Este arquivo é o resumo completo da entrega consolidada. Foi criado para leitura direta no terminal e não contém cookies, tokens, sessionids, credenciais, corpos de mensagens nem payloads sensíveis.

## 1. Estado geral

- Projeto `igrafy` independente, sem referências ao projeto original no código/documentação pública.
- Nenhuma dependência de runtime adicionada.
- `main` é o conjunto final; `test` aponta para o mesmo commit.
- Branches semânticas usam **apenas o nome do tipo**, sem sufixo: `feat`, `fix`, `docs`, `chore`, `style`, `test`, `main`.
- A regra de sempre gerar/atualizar `resume.md` foi persistida em `.agents/workrules/workflow.md`.

## 2. Recursos implementados e consolidados

### 2.1 Direct/mensageria

- API pública ampliada com aliases em `IGClient`:
    - `sendImageFromURL`, `sendVideoFromURL`
    - `sendReaction`, `unsend`, `sendSeen`, `markUnread`
    - `stickerTray`
- Aliases standalone correspondentes em `igrafy/helpers`.
- Contratos explícitos em `IGSendMessageContent`:
    - `type: 'link'` passou a ser suportado com `links?: string[]`.
    - `type: 'document'` é rejeitado com `TypeError` (fluxo privado atual não suporta anexo de arquivo genérico).
    - `options.mentions` é rejeitado com `TypeError`; menções devem ir no texto quando aplicável.
- Reação corrigida e validada com alvo válido; texto temporário `[igrafy] reaction-target` foi removido.
- Envio de mídia efêmera (`viewOnce`/`viewMode`) mantido na API privada, com validação de conflito; áudio não suporta efemeridade.
- Parser MP4 corrigido para vídeo `viewOnce`:
    - `tkhd` v0: largura/altura em `+76` a partir do cabeçalho.
    - `tkhd` v1: `+84`.
    - Removido o swap inválido de landscape.

### 2.2 Stickers/cutout

- `SecFetch Policy violation` corrigido com `Sec-Fetch-Site`, `Sec-Fetch-Mode` e `Sec-Fetch-Dest` nos headers privados.
- `CutoutStickerClient` agora aguarda o processo de integridade (`integrity_review_decision`) antes de considerar o sticker pronto.
- `MessageCoordinator` tem retry best-effort para falhas `403` de sticker recém-criado.
- Continua pendente do lado do Instagram: sticker recém-criado ainda retorna `403 error_code 1545015` enquanto a revisão está pendente. Sticker já existente na tray enviou `ok` anteriormente.

### 2.3 Instants/QuickSnaps (experimental)

Implementado com base em evidência das referências, marcado como experimental:

- `client.instants.history(amount?, endCursor?)`
    - GraphQL `IGQuickSnapGetHistoryPaginatedQuery`
    - doc id `202528380816979569862257718136`
    - endpoint `https://b.i.instagram.com/graphql_www`
- `client.instants.send(source, { audience?, uploadId?, signal? })`
    - upload via `rupload_igphoto`
    - publicação via `media/configure_to_quick_snap/`
    - `product_type: quick_snap`, `quick_snap_data`, `X-IG-Client-Endpoint`, `X-IG-Nav-Chain`
- `client.instants.delete(mediaId)` via `media/{id}/soft_delete/`.
- Helper `instantMediaId(result)` para extrair o id publicado de `posts[].media_ids` ou `medias[].media_dict`.
- Aliases: `instantHistory`, `sendInstant`, `deleteInstant`.
- Tipos públicos: `InstantHistory`, `InstantPublishResult`, `InstantSendOptions`.
- Documentação: `docs/instants.md`.
- Exemplo: `examples/instants/exemplos/historico-e-envio.ts`.

### 2.4 Notas (texto e música)

- `client.notes.create(text, audience)` — texto, `note_style: 0`.
    - audiência `0`: seguidores em comum.
    - audiência `1`: amigos próximos.
- `client.notes.createMusic(track, options)` — música, `note_style: 1`:
    - usa `CreateInboxTrayItemRequest` via GraphQL privado;
    - doc id `3510400299951610199199089856`;
    - header `X-Root-Field-Name: xdt_create_inbox_tray_item`;
    - extrai o id de `inbox_tray_item.note_dict`.
- `client.notes.musicBrowser()` — resposta bruta do seletor.
- `client.notes.musicTracks()` — achata playlists em faixas prontas para `createMusic()`.
- `client.notes.list()`, `delete(noteId)`, `updateLastSeen()`.
- Documentação: `docs/messaging.md` e `docs/api-reference.md`.
- Exemplo: `examples/mensagens/exemplos/notas.ts`.

### 2.5 Cards de música no Direct

- **Sticker de música (Stickers → Música)** — o card solicitado pelo usuário:
    - `client.sendMusicSticker(to, source, options?)`
    - endpoint: `direct_v2/threads/broadcast/generic_share/`
    - payload: `share_type: "music"` + `json_params` com `item_type: "placeholder"` e `generic_xma`
      contendo `sticker_type: "music_sticker"`, `logging_generic_xma_content_type: "IG_MUSIC_STICKER"`,
      `target_url` de `reels_audio_page?audio_id=<cluster>` e metadados da faixa.
    - corresponde ao raw observado (`generic_xma.sticker_type === "music_sticker"`).
- **Card de áudio do Reels** — mantido, sem remoção:
    - `client.sendReelsAudioCard(to, source, options?)`
    - endpoint: `direct_v2/threads/broadcast/reels_audio_share/`
    - `sendMusicCard(...)` permanece como **alias compatível** de `sendReelsAudioCard(...)`, pois esse
      card já foi validado ao vivo anteriormente.
    - o campo `audio_id` do request deve ser o **`audio_cluster_id`**; usar `audio_asset_id` gera
      `404` `1545130`.
- `client.notes.directMusicBrowser()` / `directMusicTracks()` usam
  `music/direct_music_sticker_audio_browser/`, seletor específico do Direct.
- Aliases standalone: `sendReelsAudioCard`, `sendMusicSticker`, `sendMusicCard` (compatível).
- Tipos públicos: `IGMusicStickerOptions`, `IGSendMusicStickerMessage`, `IGReelsAudioCardOptions`,
  `IGSendReelsAudioCardMessage`, `IGMusicCardOptions`/`IGSendMusicCardMessage` (aliases).
- Documentação: `docs/messaging.md` e `docs/api-reference.md`.
- Exemplo: `examples/mensagens/exemplos/card-de-musica.ts`.

### 2.6 Login assistido por link

- `client.createLoginLink(options?)`, `getLoginLink(id)`, `cancelLoginLink(id)` e
  `completeLoginLink(id, input)`.
- Fluxo usa navegador externo: abrir o link **não** entrega cookies/sessão automaticamente ao processo;
  a conclusão depende de `IG_SESSION_ID`, cookies ou settings exportados.
- `IGLoginLink`, `IGLoginLinkCreateOptions`, `IGLoginLinkCompletion` e `IGLoginLinkSessionInput`
  são tipos públicos.
- Concorrência de conclusão é protegida por estado interno; uma segunda conclusão em andamento é
  rejeitada.
- Aliases standalone e exemplo: `examples/autenticacao/exemplos/login-link-assistido.ts`.

### 2.7 Observabilidade e captura HTTP

- `client.onAny(listener)` observa **todos** os eventos do cliente, inclusive `raw_request` e
  `raw_response`.
- `client.setHttpCapture(enabled, { raw?: boolean })`:
    - padrão: corpos redigidos (sessionid, tokens, senhas e campos sensíveis removidos);
    - `raw: true`: corpos brutos, com aviso explícito no cliente e no mini-bot sobre exposição de
      sessão/tokens/dados de mensagens.
- Eventos raw tipados em `domain/types/events.ts`; documentação em `docs/events.md` e `docs/security.md`.

### 2.8 Gerenciamento rápido de threads e temas

- Aliases em `IGClient` e helpers standalone: `hideThread`, `updateThreadTitle`, `muteThread`,
  `unmuteThread`, `addThreadUsers`, `createThreadGroup`, `approveThreadRequest`.
- Tema de thread é **lido** da resposta privada já existente (`theme`/`theme_data`):
    - `client.threadTheme(threadId)` e `client.getThreadTheme(threadId)`;
    - `IGThread.theme` para objetos já carregados; helper `threadTheme(client, threadId)`;
    - tipo público `IGThreadTheme` com `id`, `name`, `themeType`, `gradientColors`, `alternatives` e `raw`.
- Temas **selecionáveis** são listados por `client.selectableThreadThemes()` (alias
  `listThreadThemes`) via `direct_v2/selectable_themes/`. O tipo público
  `IGSelectableThreadTheme` expõe `id`, `name`, `subtitle`, `themeType`, `isDeprecated`,
  `gradientColors`, `backgroundPreviewUrl`, `iconUrl`, `alternatives` e `raw`.
- Escrita implementada via `client.setThreadTheme(threadId, themeId)` (alias
  `changeThreadTheme`), usando `direct_v2/threads/{threadId}/set_theme/{themeId}/` com
  `theme_id`/`thread_v2_id` no corpo. `normalizeThemeId` aceita apenas dígitos porque o id é
  um segmento do path. Retorno: `IGThreadThemeChangeResult` (`ok`, `status`, `statusCode`).
- Contrato de escrita obtido da referência pública do igpapi (`DirectThreadSetTheme`,
  `DirectThemeState`, `DirectThemeIdSchema`), **ainda não validado ao vivo**. Endpoints
  adivinhados antes dessa referência retornaram `404`.
- Para capturar o tráfego real, manter `mini-bot.mjs` ativo com `IG_CAPTURE_RAW=1`,
  `IG_CAPTURE_FILTER='.'` e `IG_THEME_POLL=1`, e mudar o tema no app oficial durante a captura.

### 2.9 Outros ajustes de infraestrutura

- `fbns-client.ts` e `realtime-client.ts` respeitam `realtimeOptions.keepAliveSeconds`.
- `importSettings` e parsing de auth ignoram chaves de prototype pollution (`__proto__`,
  `prototype`, `constructor`).
- Exemplos/README atualizado com Instants, Notas, login assistido e card de música.

## 3. Validação ao vivo (conta de teste autorizada)

Somente IDs e status são registrados aqui.

### 3.1 Instants

Ciclo completo executado no build final:

| Etapa                        | Resultado                                  |
| ---------------------------- | ------------------------------------------ |
| `history` antes              | `ok`, 0 itens                              |
| `send`                       | `ok`, id `4041819765455811908_54750828878` |
| `history` depois do envio    | `ok`, 1 item                               |
| `delete`                     | `ok`                                       |
| `history` depois da exclusão | `ok`, 0 itens                              |

Em seguida, por pedido explícito, foi enviado outro Instant **sem exclusão**:

| Etapa            | Resultado                                  |
| ---------------- | ------------------------------------------ |
| `history` antes  | `ok`, 0 itens                              |
| `send`           | `ok`, id `4041837756922889214_54750828878` |
| `history` depois | `ok`, 1 item                               |
| Estado final     | Instant mantido visível                    |

### 3.2 Notas

Cada tipo foi validado com ciclo `envia → confirma na listagem → exclui → reenvia`:

| Tipo                    | Envio                      | Listou                            | Delete | Reenvio             |
| ----------------------- | -------------------------- | --------------------------------- | ------ | ------------------- |
| Texto, audiência `0`    | `ok` — `18001795619828880` | sim                               | `ok`   | `18001795622828880` |
| Texto, audiência `1`    | `ok` — `18001795625828880` | sim                               | `ok`   | `18001795631828880` |
| Música, `note_style: 1` | `ok` — `18001795637828879` | não aparece em `notes/get_notes/` | `ok`   | `18001795649828879` |

- `musicTracks()`: 15 faixas.
- `updateLastSeen()`: `ok`.
- Observação: o endpoint REST `notes/get_notes/` não listou a nota musical, mas criação/exclusão/reenvio retornaram `ok` com ids distintos.

### 3.3 Direct (recursos com delete)

| Recurso              | Resultado                                    |
| -------------------- | -------------------------------------------- |
| Envio de texto       | `ok` — `33131175789781490356745673891643392` |
| Reação criada        | `ok`                                         |
| Reação excluída      | `ok`                                         |
| Reação recriada      | `ok`                                         |
| `unsend` da mensagem | `ok`                                         |
| Reenvio              | `ok` — `33131175864472135750266763870208000` |

### 3.4 Cutout sticker

| Etapa                         | Resultado                                    |
| ----------------------------- | -------------------------------------------- |
| Upload                        | `ok`, sticker pk gerado                      |
| Envio do sticker recém-criado | `403`, `error_code 1545015`                  |
| Diagnóstico                   | revisão de integridade pendente no Instagram |

Não foi marcado como estável. O retry implementado foi exercitado; a liberação depende do Instagram.

### 3.5 Cards de música

| Etapa                                                 | Resultado                                                                                                                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `music/direct_music_sticker_audio_browser/`           | `ok`, 30 faixas                                                                                                                                |
| `sendMusicCard`/`sendReelsAudioCard` com `asset_id`   | `404`, `error_code 1545130`                                                                                                                    |
| `sendMusicCard`/`sendReelsAudioCard` com `cluster_id` | `ok` — `33131279987063774911841952856014848`, item `reels_audio_share`                                                                         |
| `sendMusicSticker` (Stickers → Música, `generic_xma`) | implementado; tentativas ao vivo com sessão válida retornaram `403`/`1545015` e `UnknownError`/`item_ack`; payload aceito ainda não confirmado |
| Envio por `link` (descartado)                         | `33131240753195369645648734071029760`, item `link`, rejeitado                                                                                  |

O card de áudio do Reels permanece suportado e compatível via `sendMusicCard`. O
`sendMusicSticker` segue o formato do raw fornecido (`sticker_type: "music_sticker"`,
`logging_generic_xma_content_type: "IG_MUSIC_STICKER"`), mas não é apresentado como validado
ao vivo: o seletor `direct_music_sticker_audio_browser/` respondeu `ok`, o envio de texto da
mesma sessão respondeu `ok`, e apenas o broadcast `generic_share` falhou. Isso aponta para
contrato de aceite ainda não capturado ou restrição da conta, não para sessão inválida.

### 3.6 Tema de thread

Leitura ao vivo confirmada na thread de teste: `theme.id` `2729200940784964`, nome
`Pixel Dreamscape`, `theme_type` `2`, 1 cor de gradiente e 1 tema alternativo. Nenhum token,
cookie ou corpo sensível foi registrado.

O `theme_poll` detectou uma troca posterior para `Love` / `741311439775765` (`theme_type 2`) em
`2026-12-01T02:49:52.749Z`, e o inbox trouxe `action_log_type: "change_thread_theme"`. A captura
bruta registrou apenas `users/.../info/` e `direct_v2/inbox/`; nenhuma requisição de escrita do app
oficial passou pelo `IGClient`.

A documentação pública do igpapi forneceu o contrato: `DirectThreadSetTheme` recebe `themeId` e
`threadId`; `DirectThemeState` mostra `theme_id` + `thread_v2_id`; `DirectThemeIdSchema` afirma que
o id é um segmento do path `set_theme`; `DirectSelectableThemesInput` cita
`/direct_v2/selectable_themes/`. Listagem (`direct_v2/selectable_themes/`) e escrita
(`direct_v2/threads/{threadId}/set_theme/{themeId}/`) foram implementadas e **validadas ao vivo**
com a sessão de teste: leitura do tema `Love`/`741311439775765` (type 2), seletor com 73 temas,
e escrita idempotente retornou `ok=true status=ok code=200`. Em nova validação ao vivo, o tema
foi alterado para escuro `Shadow`/`271607034185782`: `setThreadTheme` retornou
`ok=true status=ok code=200` e a leitura posterior confirmou o tema aplicado (sem impressão de
corpos/segredos).

## 4. Validação estática e de pacote

Executada no estado final de `main`:

| Comando                | Resultado                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `npm run format:check` | OK                                                                                            |
| `npm run typecheck`    | OK                                                                                            |
| `npm run lint`         | 0 erros; 12 warnings preexistentes                                                            |
| `npm test`             | 242/242                                                                                       |
| `npm run build`        | OK (CJS + ESM + tipos)                                                                        |
| smoke CJS              | OK (`onAny`, captura, music sticker, login-link, atalhos de thread, leitura de tema, helpers) |
| smoke ESM              | OK (`onAny`, captura, music sticker, login-link, leitura de tema, helpers)                    |
| smoke MCP              | OK (5 tools; `igrafy_status` sem erro)                                                        |
| `npm pack --dry-run`   | OK (446 arquivos; inclui docs, exemplos e artefatos de build)                                 |

## 5. Git

Branches mantidas exatamente com o nome do tipo:

- `feat` — Instants, aliases de Direct, nota musical, cards de música (Reels + sticker XMA) e exemplos.
- `fix` — correções live de MP4, SecFetch, cutout e keepAlive.
- `docs` — documentação de Instants, Notas, cards de música e este resumo.
- `chore` — reorganização das regras/skills do agente.
- `style` — branch pré-existente.
- `test` — atualizada para o mesmo commit final de `main`.
- `main` — conjunto final consolidado.

Commits/merges principais no topo do histórico:

- `feat(api): adicionar instants e ampliar API publica de mensagens`
- `fix(live): corrigir sticker, metadata de video e headers privados`
- `docs: documentar instants e ajustar guias existentes`
- `chore: reorganizar regras e skills do agente`
- `feat(notes): adicionar nota musical e exemplos de instants`
- `docs: documentar notas de texto e musica`
- `feat(direct): adicionar card de musica experimental`
- `docs: documentar card de musica e atualizar resume`
- `fix(direct): corrigir card de musica para item nativo`
- `docs: documentar card nativo e atualizar resume`

Sem remote configurado e sem push. As alterações finais desta entrega permanecem no working tree;
o conjunto validado é o que está em disco, não um novo commit.

## 6. Pendências e recomendações

- Instants continua experimental: depende de rollout/private API; manter tratamento de erro no chamador.
- Card de áudio do Reels: usar sempre `audio_cluster_id` em `audio_id`; com `audio_asset_id` o endpoint responde `404` (`1545130`).
- Sticker de música (Stickers → Música): usa `generic_share` + `json_params` com `sticker_type: music_sticker`; a sessão está válida, mas o aceite do payload nesta conta ainda não foi confirmado (`403`/`1545015` ou `UnknownError`/`item_ack`). Não apresentar como validado.
- Tema de thread: apenas leitura confirmada; escrita depende de captura real do endpoint/payload. Endpoints adivinhados retornaram `404` e não devem ser adicionados.
- Nunca usar fallback por link como se fosse card.
- Cutout sticker recém-criado depende da liberação da revisão de integridade do Instagram (`1545015`).
- A sessão da conta de teste foi colada no chat em interação anterior; recomenda-se rotacioná-la.
- Nunca reimprimir sessões, tokens, cookies ou corpos sensíveis em logs, exemplos, testes ou resumos.
