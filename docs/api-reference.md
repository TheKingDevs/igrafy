# Referência da API

Este índice resume a superfície pública. Para assinaturas completas, use os arquivos `.d.ts` gerados em `dist/`; todas as APIs são exports nomeados.

## Entrypoints

| Subpath                                                              | Conteúdo principal                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `igrafy`                                                             | `IGClient`, coordenadores, erros, constantes, utilitários e MCP            |
| `igrafy/client`                                                      | `IGClient`, `IGClientOptions`, helpers de envio                            |
| `igrafy/helpers`                                                     | `sendText`, `sendImageFromFile`, `sendAudioFromURL` e aliases              |
| `igrafy/media`                                                       | Utilitários de mídia, `resolveMedia`, parsers MP4, PNG/SVG e waveform      |
| `igrafy/mcp`                                                         | `IgrafyMcpServer`, `IgrafyMcpClient`, transportes, tools/resources/prompts |
| `igrafy/http`                                                        | `PrivateApi`, `PublicApi`, `GraphQlApi`, transportes HTTP/TLS              |
| `igrafy/session`                                                     | Stores em memória, JSON e SQLite                                           |
| `igrafy/realtime`                                                    | Coordenador MQTT/FBNS e transportes                                        |
| `igrafy/types`, `igrafy/utils`, `igrafy/util`, `igrafy/coordinators` | Tipos, helpers e agrupamentos                                              |
| `igrafy/models`                                                      | 83 interfaces `IG*Model` de payloads normalizados                          |
| `igrafy/extractors`                                                  | 35 extractors puros `extract*` (privado, web e GraphQL)                    |

## `IGClient`

Construtor: `new IGClient(options?: IGClientOptions, logger?: Logger)`.

### Coordenadores (properties)

`auth`, `authExtra`, `authFlow`, `general`, `message`, `threads`, `directExtra`, `directThreads`, `account`, `users`, `posts`, `comments`, `collections`, `notes`, `stories`, `highlights`, `instants`, `discovery`, `explore`, `fundraiser`, `notifications`, `insights`, `mediaUpload`, `mediaExtras`, `musicUpload`, `misc`, `graphqlHelpers`, `relationships`, `signup`, `signupFlow`, `realtime`, `presence`, `totp`. Casos de uso: `markOnlineUseCase`, `typingEffectUseCase`, `reactionEffectUseCase`.

`instants` é experimental e expõe `history(amount?, endCursor?)`, `send(source, options?)` e `delete(mediaId)`; veja [Instants](./instants.md). `notes` expõe `create(text, audience)`, `createMusic(track, options?)`, `musicBrowser()`, `musicTracks()`, `directMusicBrowser()`, `directMusicTracks()`, `list()`, `delete(noteId)` e `updateLastSeen()`; veja [Notas](./notes.md). `sendReelsAudioCard(to, source, options?)` envia o card de áudio do Reels. `sendMusicCard(...)` permanece como alias compatível de `sendReelsAudioCard(...)`; veja [Mensagens](./messaging.md). `sendDocumentFromFile(to, filePath, options?)`, `sendDocument(to, bytes, options?)` e `sendDocumentFromURL(to, url, options?)` enviam arquivos como anexo `file_attachment`; veja [Documentos no Direct](./documents.md). Para gerenciamento rápido de threads, `IGClient` também expõe `hideThread`, `updateThreadTitle`, `muteThread`, `unmuteThread`, `addThreadUsers`, `createThreadGroup`, `approveThreadRequest`, `threadTheme`, `getThreadTheme`, `selectableThreadThemes`, `listThreadThemes`, `setThreadTheme` e `changeThreadTheme`. A leitura de tema usa os campos `theme`/`theme_data` já presentes na resposta privada da thread. A listagem e a escrita seguem o contrato documentado da API privada (`direct_v2/selectable_themes/` e `direct_v2/threads/{threadId}/set_theme/{themeId}/`) e foram validadas ao vivo com sessão de teste. Temas com imagem personalizada criados no app oficial são lidos pelo tema atual, mas a criação/upload de tema customizado não tem contrato público confirmado.

### Guias por recurso

| Recurso         | Guia                                  |
| --------------- | ------------------------------------- |
| Usuários        | [Usuários](./users.md)                |
| Posts e Reels   | [Posts](./posts.md)                   |
| Comentários     | [Comentários](./comments.md)          |
| Stories         | [Stories](./stories.md)               |
| Destaques       | [Destaques](./highlights.md)          |
| Coleções        | [Coleções](./collections.md)          |
| Descoberta      | [Descoberta](./discovery.md)          |
| Relacionamentos | [Relacionamentos](./relationships.md) |
| Conta           | [Conta](./account.md)                 |
| Insights        | [Insights](./insights.md)             |
| Notificações    | [Notificações](./notifications.md)    |
| Notas           | [Notas](./notes.md)                   |
| Música          | [Música](./music.md)                  |
| Livestream      | [Livestream](./livestream.md)         |
| Cadastro        | [Cadastro](./signup.md)               |
| Utilidades      | [Utilidades](./misc.md)               |

### Getters

`state`, `lastJson`, `sessionId`, `userId`, `userAgent`, `phoneId`, `appVersion`, `locale`, `androidDeviceId`, `uuid`, `csrfToken`, `proxy`, `realtimeOptions`, `logger`, `lowlevel`, `publicApi`, `graphql`.

### Métodos

| Método                                                                              | Uso                                                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `init()`                                                                            | Hidrata sessão/dispositivo sem rede                                                  |
| `connect()`                                                                         | Conecta realtime quando habilitado                                                   |
| `disconnect()`                                                                      | Encerra MQTT sem fazer logout                                                        |
| `close()` / `dispose()`                                                             | Libera realtime, pools/sessões HTTP e túneis para o processo terminar (idempotente)  |
| `login(username, password, options?)`                                               | Login com senha (2FA via opções)                                                     |
| `loginBySessionId(sessionId)`                                                       | Restaura sessão sem senha                                                            |
| `createLoginLink(options?)`                                                         | Cria link de login assistido (Chrome/WebView/app)                                    |
| `getLoginLink(id)` / `cancelLoginLink(id)`                                          | Consulta/cancela link de login assistido                                             |
| `completeLoginLink(id, input)`                                                      | Conclui link com `sessionId`, cookies ou settings exportadas                         |
| `logout()`                                                                          | Encerra sessão e limpa store                                                         |
| `sendText(recipient, text, options?)`                                               | Atalho de envio de texto                                                             |
| `hideThread(threadId, moveToSpam?)`                                                 | Oculta thread; opcionalmente move futuras solicitações para spam                     |
| `updateThreadTitle(threadId, title)`                                                | Renomeia grupo/thread                                                                |
| `muteThread(threadId, revert?)` / `unmuteThread(threadId)`                          | Silencia/reativa thread                                                              |
| `addThreadUsers(threadId, userIds)`                                                 | Adiciona participantes a um grupo                                                    |
| `createThreadGroup(userIds, title?)`                                                | Cria grupo Direct                                                                    |
| `approveThreadRequest(threadId)`                                                    | Aprova solicitação pendente                                                          |
| `threadTheme(threadId)` / `getThreadTheme(threadId)`                                | Lê tema atual (`IGThreadTheme`) da resposta privada da thread                        |
| `selectableThreadThemes()` / `listThreadThemes()`                                   | Lista temas do seletor (`IGSelectableThreadTheme[]`)                                 |
| `setThreadTheme(threadId, themeId)` / `changeThreadTheme(...)`                      | Aplica tema documentado; escrita não validada ao vivo                                |
| `exportSettings()` / `importSettings(value)`                                        | Exporta/importa configuração (sensível), incluindo campos de contexto                |
| `getSettings()` / `setSettings(value)`                                              | Mesmo snapshot de settings, via `client.auth`                                        |
| `loadSettings(path)` / `dumpSettings(path)`                                         | Lê/grava settings em JSON; gravação com permissão `0600`                             |
| `authorization()` / `cookieDict()` / `token()` / `rankToken()` / `device()`         | Identidade da sessão atual (sensível: não registrar em log)                          |
| `relogin(password?, options?)`                                                      | Revalida a sessão guardada ou entra de novo com a senha                              |
| `loginFlow()` / `getTimelineFeed(options?)`                                         | Aquecimento pós-login e feed inicial (`feed/timeline/`)                              |
| `lastUsdidRegistrationOutcome()`                                                    | Diagnóstico sanitizado do registro de dispositivo no preflight CAA                   |
| `setCaptchaHandler(handler)` / `captchaResolve(details?)`                           | Handler de captcha de runtime e resolução manual de um desafio                       |
| `setDevice`, `setLocale`, `setCountry`, `setTimezoneOffset`, `setUuids`, `setProxy` | Configuração em runtime                                                              |
| `setApp`, `setUserAgent`, `setRetryConfig`, `setCountryCode`, `setTimezoneName`, `setPushDisabled`, `setIgURur`, `setIgWwwClaim` | Setters persistidos com a sessão                                      |
| `setTlsVerify(verify)`                                                              | Só confirma `true`; enfraquecer TLS é rejeitado                                      |
| `getLoginThrottleRetry()`                                                           | Consulta a política de retry/throttle de login configurada                           |
| `onAny(listener)`                                                                   | Escuta todos os eventos emitidos; útil para debug/interceptação                      |
| `setHttpCapture(enabled, options?)`                                                 | Captura `raw_request`/`raw_response`; `raw: true` expõe corpos sem filtro (sensível) |

## Mensagens (`IGMessage`)

`IGMessage` normaliza itens do Direct. Além de `id`, `threadId`, `userId`, `timestamp`, `itemType`, `text`, `clientContext`, `reply`, `reactions` e `raw`, expõe campos ricos quando confirmados pelo payload:

- `animatedMedia`: sticker/GIF animado (`item_type: animated_media`) com `id`, `isSticker`, `isRandom`, `stickerId` e `images`.
- `voiceMedia`: metadados de áudio de voz (`item_type: voice_media`) com `durationMs`, `waveformData`, `waveformSamplingFrequencyHz`, `audioSrc`, `mediaId`, `mediaType`, `productType`, `viewMode` e `effect`.
- `voiceMedia.effect`: efeito nativo do app quando presente (`applied`, `name`, `type`, `isCustom`), ex.: Autotune/Whisper capturados ao vivo.
- `xmaClips`: itens `xma_clip` normalizados com `layoutType`, `igProductType`, `targetUrl`, `titleText`, `headerTitleText`, `previewUrl`, `playableUrl`.
- `genericXmas`: itens `generic_xma` normalizados com `layoutType`, `titleText`, `subtitleText`, `targetUrl`, `headerTitleText`, `previewUrl`, `playableUrl`, `cta1Title`, `cta1Type`.
- `auxiliaryText`: texto auxiliar do item (ex.: resposta a nota).
- `visualMedia`: payload visual de `visual_media`/`raven_media` com `mediaType`, `viewMode`, `seenCount`, `replayExpiringAtUs`, `urlExpireAtSecs`, `playbackDurationSecs`.
- `isNoteReply` e `noteReplyPk`: detectam respostas a notas recebidas por `generic_xma`/`instagram://direct-notes?note_pk=...`.

`hasMedia` considera também `animated_media`, `voice_media`, `xma_clip`, `generic_xma` e `raven_media`.

## Ações de thread/grupo

O `IGClient` expõe ações administrativas de Direct:

- `addThreadUsers(threadId, userIds)` / `removeThreadUsers(threadId, userIds)`
- `addThreadAdmins(threadId, userIds)` / `removeThreadAdmins(threadId, userIds)`
- `leaveThread(threadId)`
- `muteThreadMentions(threadId, revert?)` / `unmuteThreadMentions(threadId)`

Esses métodos usam endpoints privados do Direct e devem ser validados em ambiente controlado.

## Modelos, extractors e variantes paginadas

Os payloads normalizados têm tipos próprios: 83 interfaces `IG*Model`
(usuário, mídia, story e Direct) em `igrafy/models` e 35 extractors puros
`extract*` em `igrafy/extractors` — por exemplo `extractUserV1`,
`extractMediaGql`, `extractDirectThread` e `extractStoryWeb`. Extractors
toleram payloads parciais devolvendo modelos com valores padrão e só lançam
erro quando um identificador essencial está ausente. Modelos e extractors
também são exportados da raiz (`igrafy`).

Listagens paginadas por cursor retornam `ChunkPage<T>` (`items` e
`nextMaxId` opcional): passe `nextMaxId` de volta ao mesmo método até ele
sumir. Cursores são opacos e específicos de cada variante (V1, GraphQL,
seções) — não misture cursores entre métodos. `collectChunks(fetchChunk,
amount?)` drena um método chunk até `amount` itens, página vazia ou cursor
repetido/ausente.

## Erros

`InstagramError` é a base. Especializações comuns: `ClientThrottledError`, `ClientLoginRequired`, `ChallengeRequired`, `TwoFactorRequired`, `ReloginAttemptExceeded`, `UnsupportedError`, `ValidationError`. Helpers: `errorFromResponse`, `toError`, `isRetryableSendError`.

## HTTP e transportes

- `PrivateApi.request(endpoint, data?, options?)`, `headers(url)`.
- `PublicApi.request/head/topSearch/graphqlRequest/docIdGraphqlRequest`, além das variantes dedicadas `publicRequest`, `publicHead` (sem seguir redirect por padrão), `publicGraphqlRequest`, `publicDocIdGraphqlRequest`, `locationFeed(locationId, count?, endCursor?)` e `setPublicUserAgent(userAgent, graphqlUserAgent?)`.
- `GraphQlApi.privateRequest/wwwRequest/queryRequest` e `privateGraphqlRequest(data, headers?, domain?)` para o GraphQL privado.
- `createNodeHttpTransport(options)` — HTTP/HTTPS/HTTP2 por ALPN, proxy, redirects e compressão via builtins.
- `createFetchHttpTransport(fetchImpl?)` — adaptador sobre `fetch`.
- `normalizeCurlOptions(options)` valida opções curl conhecidas e separa as não suportadas; `nodeTlsOptions(verify)` resolve TLS.
- `decompressResponseBody(body, encoding)` e `impersonationUnsupported(profile)` completam o transporte; perfis que exigem uTLS lançam `UnsupportedError`.

## Mídia e renderização

- `resolveMedia(source, fetchImpl?, options?)`, `sniffMimeType`, `mimeTypeFor`, `isMediaInput`, `computeWaveform`, `defaultWaveform`.
- `parseMp4Metadata`, `parseMp4CoverArt`, `readVideoCoverArt`.
- `encodePng`, `decodePng`, `cropPngBytes`, `renderPngPoster`, `writePngPoster`.
- `buildStorySvg`, `buildAnimatedStorySvg`, `escapeXml`, `imageDataUri`, `writeSvgFile`.
- `applyRecordingEffect`, `createFfmpegRecordingEffect`, `RuploadClient`, `CutoutStickerClient`.

## MCP

`IgrafyMcpServer`, `IgrafyMcpClient`, `createIgrafyMcpTools`, `createIgrafyMcpResources`, `createIgrafyMcpPrompts`, `sanitizeMcpText`, `validateMcpArguments`, `MCP_ERROR_CODES`, `MCP_PROTOCOL_VERSION`. Transportes: `createInMemoryMcpTransports`, `createStdioMcpTransport`, `createStreamMcpTransport`, `createHttpMcpTransport`, `createSseMcpTransport`. Entrypoint externo: `dist/mcp/stdio-server.js`.

## Segurança e utilitários

- `assertSafeHttpUrl`, `isAllowedInstagramHost`, `isPrivateHost`, `redactUrl`, `safeMerge`, `sanitizeRecord`.
- `retryOperation`, `retryOnThrottle`, `throttleDelayMs`, `parseRetryAfterMs`, `isThrottledError`, `redactThrottleContext`.
- `generateToken`, `generateJazoest`, `generateUuid`, `generateAndroidDeviceId`, `mutationToken`, `signedBody`, `buildAuthorizationHeader`, `parseAuthorizationHeader`, `encodeShortcode`, `decodeShortcode`, `compactJson`.

## Convenções

Nomes em inglês no código e em português na documentação. Nenhum `export default`, nenhum `enum`, nenhuma dependência de runtime. Sempre que um recurso exigir binário externo (uTLS, ffmpeg), use um adaptador injetado ou trate o `UnsupportedError`.
