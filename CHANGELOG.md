# Changelog

Todas as mudanças relevantes deste pacote são documentadas aqui. O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e a versão segue [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [Unreleased]

### Adicionado

- Login CAA com segundo fator: `AuthFlowCoordinator` percorre `entrypoint_async` → `code_entry` → `challenge_picker` e seleciona `EMAIL`, `SMS` ou `AFAD`.
- Correspondência de números (`approve_from_another_device`): o número exibido pelo servidor é lido e devolvido em `number_match`, com `awaitTwoFactorApproval()` para aguardar a aprovação.
- `IGClient.login(user, pass, code, { twoFactorMethod })`, `selectTwoFactorMethod()` e `awaitTwoFactorApproval()`; `TwoFactorRequired` passa a expor `two_step.methods`, `two_step.screen` e `two_step.number_match`.
- `DiscoveryCoordinator.webSearchUsers()` para buscar contas pela caixa de busca web (doc-id `PolarisSearchBoxRefetchableQuery`).
- `DiscoveryCoordinator.mediaSearchTopGql()` e `mediaSearchTopGqlChunk()` para mídia da busca "Top" mobile, com cursor paginado e deduplicação entre páginas.
- `StoriesCoordinator.userStoriesWeb()` para stories via GraphQL web moderno (`PolarisStoriesV3ReelPageStandaloneQuery`).
- `PublicApi.webTokens()` + opções `includeLsd`/`includeFbDtsg`/`friendlyName` em `docIdGraphqlRequest()`, com cache dos tokens `lsd`/`fb_dtsg` da página web autenticada.
- Envio de documentos e arquivos no Direct: `sendDocument()`, `sendDocumentFromFile()` e `sendDocumentFromURL()`, com upload em `messenger_file` e broadcast `file_attachment`; o item é entregue como `media_type: 26`.
- Sessão e settings no `IGClient` e em `client.auth`: `authorization()`, `cookieDict()`, `token()`, `rankToken()`, `device()`, `getSettings()`/`setSettings()`, `loadSettings()`/`dumpSettings()` (arquivo com permissão `0600`), `relogin()`, `loginFlow()`, `getTimelineFeed()`, `syncLauncher()` e `setContactPointPrefill()`. `exportSettings()`/`importSettings()` fazem round-trip de `timezoneName`, `pushDisabled`, `publicUserAgent`, `publicGraphqlUserAgent`, `requestTimeout` e `retries`, além de país/locale/timezone já existentes.
- Setters de runtime persistidos com a sessão: `setApp()`, `setUserAgent()`, `setRetryConfig()`, `setCountryCode()`, `setTimezoneName()`, `setPushDisabled()`, `setIgURur()`, `setIgWwwClaim()` e `setCaptchaHandler()`/`captchaResolve()` (o handler de runtime tem precedência sobre a opção do construtor; handler por chamada continua vencendo).
- Diagnóstico de registro de dispositivo no preflight CAA: `lastUsdidRegistrationOutcome()` em `IGClient`, `client.auth` e `client.authFlow`, com `attempted`/`registered`/`alreadyRegistered`, código de erro GraphQL, status HTTP e tipo de erro — sem reter a mensagem do servidor. Erros de login carregam o mesmo resumo sanitizado em `caaInitialOutcome` (com `preflight_stage`), e `client.authFlow` expõe `getUsdidSettings()`/`setUsdidSettings()` e `lastCaaPreflightStage()`. `attestationCreateAndroidKeystore()` disponível em `client.authExtra` e `client.authFlow`.
- Cadastro e challenge em `client.signup` e `client.authExtra`: `accountsCreate()` (e-mail ou telefone), `challengeApi()`, `challengeCaptcha()`, `challengeFlow()`, `challengeSubmitPhoneNumber()`, `challengeVerifySmsCaptcha()`, `handleChallengeResult()`, `challengeResolveSimple()`, `challengeResolveContactForm()` e `challengeResolveNewPasswordForm()`, além dos helpers Bloks (`bloksApp()`, `bloksAsyncAction()`, `bloksGraphqlApp()`, `bloksChallengeTakeChallenge()`, `bloksFxcalLinkReelsShare()`). Etapas que exigem ação manual (selfie, checkpoint web, nova senha) falham com erro claro em vez de inventar dados.
- Superfície pública/privada dedicada: `PublicApi.publicRequest()`, `publicHead()`, `publicGraphqlRequest()`, `publicDocIdGraphqlRequest()`, `locationFeed()` (teto de 50 itens) e `setPublicUserAgent()`; `GraphQlApi.privateGraphqlRequest()` para o GraphQL privado com headers de sessão.
- Variantes paginadas por cursor (`ChunkPage<T>` com `items`/`nextMaxId`) e variantes V1/GraphQL em usuários, posts, comentários, stories, destaques, descoberta, relacionamentos e insights: por exemplo `users.followersV1Chunk()`/`followersGqlChunk()`, `posts.userMediasChunkV1()`/`userMediasChunkGql()`/`likersGqlChunk()`, `comments.listV1Chunk()`/`listGqlChunk()`/`threadedGqlChunk()`, `stories.viewersChunk()`/`likersChunk()`, `discovery.hashtagMediasV1Chunk()`/`locationMediasV1Chunk()` e `insights.mediaFeedAll()` com filtros tipados (`InsightsPostType`, `InsightsTimeFrame`, `InsightsDataOrdering`). Cursores são opacos e específicos de cada variante. Helpers `collectChunks()`, `clipMusicExtraData()` e `storyMusicExtraData()` exportados da raiz.
- Lugares com identidade comprovada: `discovery.locationResolveIdentity()` e recuperação de `external_id` com fonte explícita (`facebook_places` ou `meta_places`, tipo `LocationExternalIdSource`), aceita apenas com pk, nome e coordenadas compatíveis; sem prova, nenhum id é inventado. `hashtagMediasPaginated*()`, `locationGuidesV1()`, `searchUsersV1()` e `misc.locationBuild()` preservando a fonte do `external_id`.
- Modelos e extractors: 83 interfaces `IG*Model` (usuário, mídia, story, Direct) e 35 extractors puros `extract*` que normalizam payloads privados, web e GraphQL tolerando campos ausentes, exportados da raiz e pelos subpaths `igrafy/models` e `igrafy/extractors`. Entidades existentes ganharam campos opcionais (por exemplo `IGMedia.title`/`viewCount`, `IGThread.isPinned`, `IGNote.noteStyle`).
- Direct, coleções e denúncia: `client.message.sendFile(to, path, 'photo' | 'video')` (tipo `DirectFileContentType`), `collections.mediasChunk()` com cursor (`CollectionMediasChunk`), `collections.mediasByName()` e `relationships.report(userId, 'spam')` percorrendo a cadeia de tags confirmada do fluxo de denúncia.
- Uploads de foto, vídeo, clipe, IGTV, story e álbum aceitam capa explícita (`cover`/`thumbnail`, ou `covers` por item do álbum), metadados por filho (`children`) e opções opt-in de publicação: `scheduleAt`, `coauthorUserIds`, `shareToFacebook` e `shareToThreads`. Crossposting exige `destinationId` explícito e não altera o payload padrão quando omitido.
- Novos métodos de conteúdo: `posts.clipsConnected()`, `posts.clipsDiscover()`, `posts.clipsDiscoverSocial()`, `posts.validateReelUrl()` e `mediaExtras.bookmarkMusic()`/`unbookmarkMusic()`.
- `directExtra.threadMedia()` pagina automaticamente quando `amount` passa de 20.
- Smoke ao vivo somente leitura em `examples/autenticacao/exemplos/smoke-ao-vivo.ts`: uma única tentativa de login (senha ou `IG_SESSION_ID`, sem retry de throttle), leitura de perfil/feed/inbox e relatório sanitizado com etapa, desfecho e contagens — sem usuário, ids, tokens ou corpos.

### Corrigido

- Segundo fator pós-`send_login_request`: o `context_data` de cada tela é lido somente do mapa estático encadeado ao app exato (descendo em `server_params`, só literal), sem emprestar contexto de outra ação do payload — contexto estrangeiro fazia a navegação responder 404 puro e derrubar o login. Um 404 de navegação depois que o send pediu segundo fator não mascara mais o desfecho: `login()` lança `TwoFactorRequired` nomeando o passo (`step`, `http_status`, `methods`, `context_present`, sem valor de contexto), `caa_stage` avança para `two_factor` e o smoke rotula os passos bloks de segundo fator/challenge com nomes fechados (`two_factor/entrypoint`, `two_factor/code_entry`, `two_factor/challenge_picker_async`, `challenge/take_challenge`, entre outros).
- Login Android sem cabeçalhos de navegador: o caminho privado (CAA, attestation, launcher, legado e base privada) não envia mais `Origin`/`Referer`/`Sec-Fetch-*`; `X-FB-Friendly-Name` sem barra dupla, `X-Pigeon-Rawclienttime` em milissegundos, `Accept-Encoding: gzip, deflate`, RUR cru e só ecoado após o login (idem claim e `IG-U-*`). Timezone padrão coerente `-14400` (não mais derivado do relógio do host com sinal invertido) e país/código telefônico derivados do locale (`pt_BR` → `BR`/`55`).
- Pacing de login pós-resposta e aleatório: resposta anterior há menos de 1s dispara espera de 750–3750ms (`delayRange`, em segundos), injetável via `loginPacing` (`now`/`random`/`sleep`) para testes determinísticos. `delayRange` também paceia retries idempotentes, `postLoginDelayRange` paceia o fluxo pós-login e o timeout passou a ser por tentativa. Challenge no fluxo pós-login é resolvido uma única vez apenas com `postLoginChallengeHandler` opt-in; sem handler, o erro sobe.
- Estado CAA efêmero: waterfall novo por prepare, `aac` limpo antes do `process_client_data` e aceito somente da resposta dele, sem persistir/restaurar `aac`/waterfall na sessão. O prepare não retorna mais cedo: attestation sempre roda, OAuth roda sempre que há `aac` e o retorno é `bool(aac && nonce)`.
- Header USDID renovado no prepare sempre que há chave (TTL 1h, margem de 300s), nunca enviado vencido e limpo ao trocar o `phoneId` em `setUuids()`. Cookies ganharam escopo (domínio/path/`Secure`/expiração/host-only); invalidar sessão, trocar de username ou logout limpa cookies, escopos, `userId` e cabeçalhos de identidade juntos.
- Proxy de verdade nos transportes embutidos: túnel CONNECT único para proxy `http://` e TLS até o proxy para `https://`, usado por pinned fetch, `native-http2` e transporte Node — antes o `native-http2` nunca fazia CONNECT. Status 2xx obrigatório com erro por status sem travar (407/502), bytes após a resposta preservados, timeout/abort, `agent: false`, cache de sessão HTTP/2 incluindo o proxy e `setProxy()` mutável invalidando sessões; o getter `client.proxy` inclui `retryConfig.transport.proxy`. `socks5://`/URL inválida falham com `UnsupportedError`. Sem proxy explícito, paridade de ambiente com `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`/`https_proxy`/`HTTP_PROXY`/`http_proxy` + `NO_PROXY`; explícito vence. Proxy resolve o destino e fica fora da garantia de pinning de DNS. O padrão global segue `fetch`; `native-http2` é o recomendado para login.
- Comportamento/API: resposta 200 não-JSON da API privada lança `ClientJSONDecodeError` (não retorna `{}`); corpos `status: fail` preservam o erro tipado (Direct desabilitado, alvo/mídia inválidos, vídeo longo, credencial × IP bloqueado, challenge mascarado em 404 não vira "não encontrado"). GraphQL web (`www`) não envia `Authorization` da sessão privada nem headers Android e usa user agent de navegador; tokens `lsd`/`fb_dtsg` têm cache com expiração e valor vazio nunca é cacheado. Retry público só repete POST com chave de idempotência (`client_context`), com backoff e `Retry-After`. Sessão só com cookie é aceita pelo guard privado e erros GraphQL são tipados (`ClientGraphqlError`).
- Paginação e ids: métodos `*Chunk` de seguidores/seguindo/comentários/viewers retornam uma página por chamada com cursor (as variantes sem `Chunk` drenam com deduplicação e anti-loop); cursor numérico é preservado; `amount` omitido ou `0` significa "tudo" em toda a API. Ids grandes não passam por `Number` (MCP, `recipient_users`, `reel_id`, comentário respondido).
- Settings: importação aceita snake_case (`user_id`, `device_settings`, `uuids`, `override_app_version`) sem trocar a identidade em silêncio; versão de app desconhecida limpa `versionCode`/Bloks em vez de manter o par antigo; `setRetryConfig()` separa os budgets público/privado e honra `sessionRetryTotal`/`sessionRetryStatuses`/`sessionRetryBackoffFactor` no transporte privado.
- Retornos verdadeiros: `attempts` do envio Direct reflete as tentativas reais, `ackTimeoutMs` combina com o `signal` do chamador, coleção por nome inexistente lança `CollectionNotFound` e `comments.listAll()` não engole challenge/login trocando de rota em silêncio.
- Download streaming: `downloadMediaToSink()`/`downloadMediaToFile()` gravam com backpressure sem o teto de 64 MiB da resolução em memória (teto opcional via `maxBytes`). Realtime ganha loop de leitura/ping opt-in (`realtime.readLoop`/`pingIntervalMs`), desligado por padrão.
- Smoke ao vivo reaproveita identidade: sessão persistente em arquivo `0600` gitignored via `IG_SESSION_PATH` (padrão `.session/smoke-session.json`), transporte via `IG_HTTP_TRANSPORT` (`fetch`|`native-http2`, padrão `native-http2`), proxy do ambiente, `allowPrivateHosts` desligado, uma tentativa sem fluxo pós-login automático e leitura perfil→timeline→inbox com JSON sanitizado sem segredo/proxy/usuário/ids.
- Corpos bufferizados carregam `content-length` exato em todos os transportes embutidos (pinned, Node HTTP/1.1 e `native-http2`): o `native-http2` enviava POST de formulário sem o cabeçalho, divergindo do enquadramento que os demais transportes e o cliente Android usam. Diagnóstico CAA ganha `caa_stage` sanitizado (`usdid`/`process`/`attestation`/`oauth`/`send`) e flags de presença (`aac_present`, `attestation_nonce_present`, `bloks_versioning_id_present`) em `caaInitialOutcome` e no relatório do smoke, que também lista a sequência sanitizada de requests (rótulo fechado + status), nomeando o passo exato de um status sem reter mensagem do servidor, endpoint livre ou segredo.

- Upload de vídeo/clipe/IGTV/story valida a capa pelo cabeçalho da imagem (JPEG, PNG, WebP ou GIF) ou usa a arte `covr` embutida no MP4, enviando a capa com o mesmo `upload_id` antes de cada tentativa de configure. O configure é repetido com pacing até 50 vezes para vídeo e 10 para foto enquanto o servidor ainda processa a mídia.
- Dimensões de imagem e metadados MP4 (`mvhd` v0/v1 e `tkhd` v1) são lidos dos cabeçalhos reais, preservando duração fracionária; álbuns enviam metadados próprios por filho, localização como JSON e dispositivo em snake_case.
- Insights de conta/mídia usam `doc_id` e `query_params` aninhado em requisição assinada; `mediaFeedAll()` aceita as dez ordenações tipadas e aguarda 2s entre páginas por padrão (`sleepMs` ajusta ou desliga).
- Instants enviam e excluem com requisição assinada e dimensões reais da imagem; exclusão continua exigindo confirmação estrita do servidor.
- `account.edit()` preserva e-mail/telefone do envelope atual e escreve a biografia uma única vez; `changePassword()` é assinado e inclui o token CSRF da sessão.
- Ações de curtir, salvar, seguir e deixar de seguir enviam o payload completo de ação; busca usa o `timezone_offset` da sessão e o seletor de música de notas usa POST não assinado.
- Upload Direct valida offset, repete os cabeçalhos de vídeo no POST com o mesmo identificador de waterfall e rejeita id de anexo ausente ou zero; vídeo/documento usam ids e metadados reais. O documento continua experimental até confirmação completa do fluxo ao vivo.
- Ignora posições de marcação de usuário inválidas em itens da busca Top, preservando `x`/`y` válidos e evitando descartar o carrossel inteiro.

### Segurança

- Transporte pinned embutido como padrão: resolve o DNS, rejeita destinos com qualquer resposta A/AAAA privada/reservada e conecta somente nos endereços validados (Host/SNI/certificado pelo hostname original), fechando SSRF por DNS rebinding em mídia, MCP e APIs. `fetchImpl` injetado e proxy/`dispatcher` do chamador são overrides confiáveis fora dessa garantia, documentados em `docs/security.md`.
- Redirecionamentos seguidos manualmente com revalidação a cada salto (allowlist das APIs, HTTPS, host privado, sem downgrade `https`→`http`) em API privada/pública, GraphQL, mídia, MCP e transportes Node/HTTP2; cabeçalhos de credencial são removidos quando o host muda.
- Guarda de URL cobre faixas especiais IPv4/IPv6 completas (CGNAT, documentação, benchmarking, multicast, reservado, link-local `fe80::/10`, NAT64/mapped desembrulhados) e grafias alternativas de IP.
- `resolveMedia()` cancela o corpo quando `content-length` excede o limite e aborta downloads parados (`timeoutMs` de inatividade, padrão 30s).
- `setTlsVerify()` não enfraquece a verificação TLS do transporte pinned: `true` confirma o padrão e qualquer outro valor (`false` ou caminho de CA) é rejeitado com erro claro. Quem precisa de TLS próprio injeta um `fetchImpl` com a configuração explícita. `setRetryConfig()` também rejeita transportes diferentes do pinned e impersonação TLS em vez de ignorá-los em silêncio.
- `dumpSettings()` grava settings com permissão `0600`; o diagnóstico de registro de dispositivo e `caaInitialOutcome` não retêm mensagens do servidor nem segredos.

### Alterado

- **Breaking:** vídeo, clipe, IGTV e story de vídeo exigem capa válida explícita ou arte `covr` embutida; sem capa, a chamada falha antes do upload. Não há resize/crop automático da capa ou da foto.
- **Breaking:** dimensões reais são obrigatórias em uploads/configures e duração real é obrigatória para vídeo; valores inventados de largura, altura ou duração não são mais usados. Localização só com `pk`/`id` é rejeitada — informe nome, coordenadas e/ou `external_id`.
- **Breaking:** `discovery.reportExploreMedia()` usa GET com `m_pk` e retorna `boolean`, não o envelope da resposta.
- **Breaking:** `insights.account()` e `insights.media()` retornam o nó de insights desenvelopado, não a resposta GraphQL completa.
- **Breaking:** `comments.add()` retorna o comentário criado, convergindo com `mediaComment()`, em vez do envelope completo.
- **Breaking:** `posts.friendsReels()` agora consulta `clips/connected/`.
- `directExtra.shareProfile()` usa a rota de broadcast de perfil do Direct.
- MCP HTTP/SSE agora exige HTTPS por padrão; `http` puro e destinos privados só com `allowPrivateHosts: true`.
- O transporte padrão do cliente não é mais o `fetch` global, e sim o transporte pinned embutido; injetar `fetchImpl` mantém o comportamento anterior como override confiável. Novo opt-out `allowPrivateHosts` e resolvedor injetável `dnsResolver` nas opções do cliente.
- Notas usam a mutação da bandeja do Direct em `graphql/query`: `notes.create()`/`createMusic()` não chamam mais `notes/create_note/` nem `api/graphql`, e `notes.list()` lê a bandeja (`InboxTrayRequest`) normalizando `id`/`note_id` e autor. O retorno de criação é a nota normalizada (`id`, `text`, `note_style`); audiência fora de `0`/`1` lança `TypeError` antes de qualquer requisição e emoji em `text` é preservado. Novos `noteByUser()`/`noteTextByUser()` retornam uma nota ou `undefined`.
- `collections.medias()` lê `feed/collection/{pk}/` para id numérico (não mais `feed/collection/{pk}/posts/`), `feed/liked/` para `'liked'` e `feed/saved/posts/` para os demais valores, desembrulhando o envelope `media` de cada item. `collections.list()` segue a paginação `more_available` até esgotar, e `medias()` aceita `lastMediaPk` como ponto de parada exclusivo.
- Texto do Direct contendo `http` é enviado como link (`broadcast/link/` com `link_text`/`link_urls`), mesmo sem URL completa. `navChain` inválida e `sendAttribute` incompatível com texto/resposta/link lançam `TypeError` antes de qualquer requisição.
- `instants.delete()` só retorna `true` quando o servidor confirma com `did_delete: true`; `status: ok` sozinho não conta mais como exclusão.
- `signupFlow.checkAgeEligibility()` valida a data localmente (inteiros formando data real, não futura) e lança `TypeError` antes da rede; o retorno continua sendo o JSON já decodificado.
- **Breaking:** métodos `*Chunk` não drenam mais até 200 páginas por chamada — retornam uma página e o cursor; quem quer tudo usa a variante sem `Chunk` ou `collectChunks()`. `amount: 0` passa a significar "tudo" também onde antes retornava vazio.
- **Breaking:** POST público sem `client_context` não é mais repetido em 429/5xx; `publicRequestRetriesCount` não altera mais o budget privado (use `privateRequestRetriesCount`).
- `exportSettings()` inclui os campos de contexto (`country`, `countryCode`, `locale`, `timezoneOffset`, `timezoneName`, `pushDisabled`, user agents públicos, `requestTimeout`, `retries`), não só a sessão persistida.

## [0.1.0-beta] - 2026-12-07

Primeira versão pública, publicada como pré-release (`beta`).

### Adicionado

- Cliente `IGClient` com coordenadores tipados, sessão persistível (memória, JSON e SQLite), realtime MQTToT/FBNS e MCP sobre transporte injetado.
- Envio unificado `send(to, content, options?)` com texto, resposta, mídia, reação, revogação, compartilhamentos e stickers.
- Envio de mídia efêmera no Direct (`viewOnce`/`viewMode`) para imagens e vídeos via fluxo privado `raven_attachment`.
- Efeitos de voz locais antes do upload (`recordingEffect`/`voiceEffect`) e mapper injetável para campo nativo confirmado.
- Eventos ampliados: `message_send`, `revoke_message`, `message_reaction`, `message_seen`, `typing_start`/`typing_stop`, `media_upload`, `raw_request` e `raw_response` sanitizados.
- MCP com ferramentas, recursos e prompts em inglês; transporte injetado e delegação ao `IGClient`.
- Transportes HTTP/HTTPS nativos e renderizadores/utilitários de mídia sem dependências de runtime.
- Guias em português por recurso, catálogo de exemplos executáveis e testes automatizados.

### Segurança

- Allowlist de URLs, proteção contra SSRF/leitura local em helpers de URL, merges seguros e redação de segredos no MCP/logs.

### Alterado

- Documentação e exemplos alinhados à superfície pública real, sem referências a camadas ou helpers removidos.
- Empacotamento validado offline (CommonJS, ESM, subpaths e instalação limpa) antes do corte da versão.

[0.1.0-beta]: https://github.com/TheKingDevs/igrafy/releases/tag/v0.1.0-beta
