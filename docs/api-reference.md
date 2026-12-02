# Referência da API

Este índice resume a superfície pública. Para assinaturas completas, use os arquivos `.d.ts` gerados em `dist/`; todas as APIs são exports nomeados.

## Entrypoints

| Subpath                                                              | Conteúdo principal                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `igrafy`                                                             | `IGClient`, coordenadores, erros, constantes, utilitários, MCP e camada de referência |
| `igrafy/client`                                                      | `IGClient`, `IGClientOptions`, helpers de envio                                       |
| `igrafy/helpers`                                                     | `sendText`, `sendImageFromFile`, `sendAudioFromURL` e aliases                         |
| `igrafy/media`                                                       | Utilitários de mídia, parsing MP4, PNG/SVG e waveform                                 |
| `igrafy/mcp`                                                         | `IgrafyMcpServer`, `IgrafyMcpClient`, transportes, tools/resources/prompts            |
| `igrafy/http`                                                        | `PrivateApi`, `PublicApi`, `GraphQlApi`, transportes HTTP/TLS                         |
| `igrafy/media`                                                       | `resolveMedia`, parsers MP4, PNG, SVG, cover art                                      |
| `igrafy/session`                                                     | Stores em memória, JSON e SQLite                                                      |
| `igrafy/realtime`                                                    | Coordenador MQTT/FBNS e transportes                                                   |
| `igrafy/types`, `igrafy/utils`, `igrafy/util`, `igrafy/coordinators` | Tipos, helpers e agrupamentos                                                         |

## `IGClient`

Construtor: `new IGClient(options?: IGClientOptions, logger?: Logger)`.

### Coordenadores (properties)

`auth`, `authExtra`, `authFlow`, `general`, `message`, `threads`, `directExtra`, `account`, `users`, `posts`, `comments`, `collections`, `notes`, `stories`, `highlights`, `instants`, `discovery`, `notifications`, `insights`, `mediaUpload`, `mediaExtras`, `musicUpload`, `misc`, `relationships`, `signupFlow`, `realtime`, `presence`. Casos de uso: `markOnlineUseCase`, `typingEffectUseCase`, `reactionEffectUseCase`.

`instants` é experimental e expõe `history(amount?, endCursor?)`, `send(source, options?)` e `delete(mediaId)`; veja [Instants](./instants.md). `notes` expõe `create(text, audience)`, `createMusic(track, options?)`, `musicBrowser()`, `musicTracks()`, `directMusicBrowser()`, `directMusicTracks()`, `list()`, `delete(noteId)` e `updateLastSeen()`. `sendReelsAudioCard(to, source, options?)` envia o card de áudio do Reels. `sendMusicCard(...)` permanece como alias compatível de `sendReelsAudioCard(...)`; veja [Mensagens](./messaging.md). Para gerenciamento rápido de threads, `IGClient` também expõe `hideThread`, `updateThreadTitle`, `muteThread`, `unmuteThread`, `addThreadUsers`, `createThreadGroup`, `approveThreadRequest`, `threadTheme`, `getThreadTheme`, `selectableThreadThemes`, `listThreadThemes`, `setThreadTheme` e `changeThreadTheme`. A leitura de tema usa os campos `theme`/`theme_data` já presentes na resposta privada da thread. A listagem e a escrita seguem o contrato documentado do igpapi (`direct_v2/selectable_themes/` e `direct_v2/threads/{threadId}/set_theme/{themeId}/`) e foram validadas ao vivo com sessão de teste. Temas com imagem personalizada criados no app oficial são lidos pelo tema atual, mas a criação/upload de tema customizado não tem contrato público confirmado.

### Getters

`state`, `lastJson`, `sessionId`, `userId`, `userAgent`, `phoneId`, `appVersion`, `locale`, `androidDeviceId`, `uuid`, `csrfToken`, `proxy`, `realtimeOptions`, `logger`, `lowlevel`, `publicApi`, `graphql`.

### Métodos

| Método                                                                              | Uso                                                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `init()`                                                                            | Hidrata sessão/dispositivo sem rede                                                  |
| `connect()`                                                                         | Conecta realtime quando habilitado                                                   |
| `disconnect()`                                                                      | Encerra MQTT sem fazer logout                                                        |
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
| `exportSettings()` / `importSettings(value)`                                        | Exporta/importa configuração (sensível)                                              |
| `setDevice`, `setLocale`, `setCountry`, `setTimezoneOffset`, `setUuids`, `setProxy` | Configuração em runtime                                                              |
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

## Pin/unpin de mensagem (Unipile)

O Instagram não expõe fixação de mensagem no Direct privado. Para essa ação, o cliente oferece
um adaptador opcional para o endpoint de mensagens do Unipile:

```ts
const client = new IGClient({
    sessionPath: './sessao.json',
    unipile: {
        apiKey: process.env.UNIPILE_API_KEY!,
        accountId: 'acc_123456789', // opcional quando a baseUrl já inclui a conta
        baseUrl: 'https://api.unipile.com/v2'
    }
})

await client.pinMessage(chatId, messageId) // pin_status: true
await client.unpinMessage(chatId, messageId) // pin_status: false
```

O adaptador envia `POST /chats/{chat_id}/messages/{message_id}/pin` com
`{ pin_status: true | false }`. `chatId` e `messageId` são identificadores do Unipile, não do
Direct privado. Também é possível usar `client.unipile.pinMessage(...)` e
`client.unipile.request(...)` para chamadas de baixo nível.

Para trocar a foto de um grupo, use `setChatPicture`:

```ts
await client.setChatPicture(chatId, './foto-do-grupo.jpg')
```

O adaptador envia `PATCH /chats/{chat_id}` com o objeto `picture` do Unipile
(`content` em base64, `content_type` e `filename`). Também aceita URL, bytes, stream ou
`MediaInput`. A conta do Unipile precisa ter permissão de administrador no grupo.

## Erros

`InstagramError` é a base. Especializações comuns: `ClientThrottledError`, `ClientLoginRequired`, `ChallengeRequired`, `TwoFactorRequired`, `ReloginAttemptExceeded`, `UnsupportedError`, `ValidationError`. Helpers: `errorFromResponse`, `toError`, `isRetryableSendError`.

## HTTP e transportes

- `PrivateApi.request(endpoint, data?, options?)`, `headers(url)`.
- `PublicApi.request/head/topSearch/graphqlRequest/docIdGraphqlRequest`.
- `GraphQlApi.privateRequest/wwwRequest/queryRequest`.
- `UnipileApi.pinMessage/unpinMessage/setChatPicture/updateChat/request` — integração opcional
  para ações de chat que o Direct privado não expõe.
- `createNodeHttpTransport(options)` — HTTP/HTTPS/HTTP2 por ALPN, proxy, redirects e compressão via builtins.
- `createFetchHttpTransport(fetchImpl?)` — adaptador sobre `fetch`.
- `impersonationUnsupported(...)`, `nodeTlsOptions`, `normalizeCurlOptions`, `decompressResponseBody`.
- `setCurlOptions`, `setVerify`, `buildNativeLibrary`, `loadLibrary` — descritores sem execução de código nativo.

## Mídia e renderização

- `resolveMedia(source, fetchImpl?, options?)`, `sniffMimeType`, `mimeTypeFor`, `computeWaveform`.
- `parseMp4Metadata`, `parseMp4CoverArt`, `readVideoCoverArt`, `readVideoMetadata`, `resolveThumbnailPath`.
- `encodePng`, `decodePng`, `cropPngBytes`, `renderPngPoster`, `writePngPoster`.
- `buildStorySvg`, `buildAnimatedStorySvg`, `escapeXml`, `imageDataUri`, `writeSvgFile`.

## MCP

`IgrafyMcpServer`, `IgrafyMcpClient`, `createIgrafyMcpTools`, `createIgrafyMcpResources`, `createIgrafyMcpPrompts`, `sanitizeMcpText`, `validateMcpArguments`, `MCP_ERROR_CODES`, `MCP_PROTOCOL_VERSION`. Transportes: `createInMemoryMcpTransports`, `createStdioMcpTransport`, `createStreamMcpTransport`, `createHttpMcpTransport`, `createSseMcpTransport`. Entrypoint externo: `dist/mcp/stdio-server.js`.

## Segurança e utilitários

- `assertSafeHttpUrl`, `isAllowedInstagramHost`, `isPrivateHost`, `redactUrl`, `safeMerge`, `sanitizeRecord`.
- `retryOperation`, `retryOnThrottle`, `throttleDelayMs`, `parseRetryAfterMs`, `isThrottledError`, `redactThrottleContext`.
- `generateSignature`, `genToken`, `genPassword`, `encodeShortcode`, `decodeShortcode`, `compactJson`.

## Convenções

Nomes em inglês no código e em português na documentação. Nenhum `export default`, nenhum `enum`, nenhuma dependência de runtime. Sempre que um recurso exigir binário externo (uTLS, ffmpeg), use um adaptador injetado ou trate o `UnsupportedError`.
