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

### 2.5 Card de áudio nativo no Direct

- `client.sendMusicCard(to, source, options?)` usa o broadcast
  `direct_v2/threads/broadcast/reels_audio_share/`. Envio validado como **card nativo**, sem fallback
  por link.
- O campo `audio_id` do request deve ser o **`audio_cluster_id`** da faixa. Usar `audio_asset_id`
  (ou `id`) nesse campo faz o servidor responder `404` com `error_code 1545130`.
- Payload mínimo aceito: `audio_id` e `audio_cluster_id` com o id do cluster; `audio_asset_id` é
  enviado apenas quando disponível. Título, artista, capa e demais campos do card são gerados pelo
  servidor.
- A leitura da thread confirma item do tipo `reels_audio_share` com objeto XMA e
  `target_url: .../_n/reels_audio_page?audio_id=<cluster>` — ou seja, um card de áudio real, não um
  item `link`.
- `client.notes.directMusicBrowser()` / `directMusicTracks()` usam
  `music/direct_music_sticker_audio_browser/`, seletor específico do Direct (validado ao vivo).
- Alias standalone: `igrafy/helpers` → `sendMusicCard`.
- Tipos públicos: `IGMusicCardOptions`, `IGSendMusicCardMessage`.
- Documentação: `docs/messaging.md` e `docs/api-reference.md`.
- Exemplo: `examples/mensagens/exemplos/card-de-musica.ts`.

### 2.6 Outros ajustes de infraestrutura

- `fbns-client.ts` e `realtime-client.ts` respeitam `realtimeOptions.keepAliveSeconds`.
- Exemplos/README atualizado com Instants, Notas e card de música.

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

### 3.5 Card de áudio nativo

| Etapa                                              | Resultado                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `music/direct_music_sticker_audio_browser/`        | `ok`, 30 faixas                                                              |
| Payload antigo (`audio_id` = `audio_asset_id`)     | `404`, `error_code 1545130`                                                  |
| `generic_share` com `json_params` XMA              | `500`                                                                        |
| Payload corrigido (`audio_id` = `audio_cluster_id`) | `ok` — `33131270579953478666460293561843712`                                 |
| Leitura da thread após o envio                     | item `reels_audio_share` com XMA e `target_url` de `reels_audio_page`         |
| Envio por `link` (descartado)                      | `33131240753195369645648734071029760`, item `link`, rejeitado como entrega    |

O envio por link foi abandonado: ele gera item `link`, não o card nativo exigido. A correção foi
confirmada lendo a thread e exigindo o tipo `reels_audio_share`.

## 4. Validação estática e de pacote

Executada no estado final de `main`:

| Comando                | Resultado                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `npm run format:check` | OK                                                                                          |
| `npm run typecheck`    | OK                                                                                          |
| `npm run lint`         | 0 erros; 12 warnings preexistentes                                                          |
| `npm test`             | 235/235                                                                                     |
| `npm run build`        | OK (CJS + ESM + tipos)                                                                      |
| smoke CJS              | OK (`sendMusicCard`, `notes.directMusicTracks`, `notes.createMusic`, `instants.*`, aliases) |
| smoke ESM              | OK (`sendMusicCard`, `notes.directMusicTracks`, `notes.createMusic`, `instants.*`, aliases) |
| smoke MCP              | OK (5 tools; `igrafy_status` sem erro)                                                      |
| `npm pack --dry-run`   | OK (442 arquivos; inclui `docs/instants.md` e artefatos de Instants)                        |

## 5. Git

Branches mantidas exatamente com o nome do tipo:

- `feat` — Instants, aliases de Direct, nota musical, card de áudio nativo e exemplos.
- `fix` — correções live de MP4, SecFetch, cutout e keepAlive.
- `docs` — documentação de Instants, Notas, card de áudio nativo e este resumo.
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

Sem remote configurado e sem push.

## 6. Pendências e recomendações

- Instants continua experimental: depende de rollout/private API; manter tratamento de erro no chamador.
- Card de áudio: usar sempre `audio_cluster_id` em `audio_id`; com `audio_asset_id` o endpoint responde `404` (`1545130`). Não usar fallback por link como se fosse card.
- Cutout sticker recém-criado depende da liberação da revisão de integridade do Instagram (`1545015`).
- A sessão da conta de teste foi colada no chat em interação anterior; recomenda-se rotacioná-la.
- Nunca reimprimir sessões, tokens, cookies ou corpos sensíveis em logs, exemplos, testes ou resumos.
