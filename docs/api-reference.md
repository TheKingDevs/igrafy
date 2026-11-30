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

`instants` é experimental e expõe `history(amount?, endCursor?)`, `send(source, options?)` e `delete(mediaId)`; veja [Instants](./instants.md). `notes` expõe `create(text, audience)`, `createMusic(track, options?)`, `musicBrowser()`, `musicTracks()`, `directMusicBrowser()`, `directMusicTracks()`, `list()`, `delete(noteId)` e `updateLastSeen()`. `sendMusicCard(to, source, options?)` envia um card de música experimental pelo Direct; veja [Mensagens](./messaging.md).

### Getters

`state`, `lastJson`, `sessionId`, `userId`, `userAgent`, `phoneId`, `appVersion`, `locale`, `androidDeviceId`, `uuid`, `csrfToken`, `proxy`, `realtimeOptions`, `logger`, `lowlevel`, `publicApi`, `graphql`.

### Métodos

| Método                                                                              | Uso                                                        |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `init()`                                                                            | Hidrata sessão/dispositivo sem rede                        |
| `connect()`                                                                         | Conecta realtime quando habilitado                         |
| `disconnect()`                                                                      | Encerra MQTT sem fazer logout                              |
| `login(username, password, options?)`                                               | Login com senha (2FA via opções)                           |
| `loginBySessionId(sessionId)`                                                       | Restaura sessão sem senha                                  |
| `logout()`                                                                          | Encerra sessão e limpa store                               |
| `sendText(recipient, text, options?)`                                               | Atalho de envio de texto                                   |
| `exportSettings()` / `importSettings(value)`                                        | Exporta/importa configuração (sensível)                    |
| `setDevice`, `setLocale`, `setCountry`, `setTimezoneOffset`, `setUuids`, `setProxy` | Configuração em runtime                                    |
| `getLoginThrottleRetry()`                                                           | Consulta a política de retry/throttle de login configurada |

## Erros

`InstagramError` é a base. Especializações comuns: `ClientThrottledError`, `ClientLoginRequired`, `ChallengeRequired`, `TwoFactorRequired`, `ReloginAttemptExceeded`, `UnsupportedError`, `ValidationError`. Helpers: `errorFromResponse`, `toError`, `isRetryableSendError`.

## HTTP e transportes

- `PrivateApi.request(endpoint, data?, options?)`, `headers(url)`.
- `PublicApi.request/head/topSearch/graphqlRequest/docIdGraphqlRequest`.
- `GraphQlApi.privateRequest/wwwRequest/queryRequest`.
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
