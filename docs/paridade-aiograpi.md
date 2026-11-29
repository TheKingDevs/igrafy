# Paridade com aiograpi

Relatório de migração atualizado em 29/11/2026 para a árvore `igrafy` no branch `feat/mcp-integration`.

## Resumo

| Métrica | Resultado |
| --- | ---: |
| Métodos públicos `async` inventariados no aiograpi | 548 |
| Correspondência nominal (camelCase exato) | 548 (100%) |
| Correspondência funcional ajustada | 548 (100%) |
| Nomes públicos exclusivos por AST (funções, classes, constantes) | 1251 |
| Nomes públicos localizados no igrafy | 1251 (100%) |
| Gaps funcionais | 0 |

A auditoria ampliada está em [`auditoria-aiograpi-igrafy.md`](./auditoria-aiograpi-igrafy.md), com os anexos [`auditoria-modulos.md`](./auditoria-modulos.md) (68 arquivos Python) e [`auditoria-simbolos.md`](./auditoria-simbolos.md) (1.251 nomes, lado a lado).

A paridade nominal passou a ser completa com `ReferenceClient`, uma fachada que expõe os 548 nomes da referência em `camelCase` e delega para os coordenadores modernos. A API recomendada continua sendo a dos coordenadores (`user.infoByUsername()`, `posts.info()`, `message.sendImageFromFile()` etc.); a fachada existe para reduzir o custo de migração de código existente. Cada método gerado tem TSDoc com o nome original, o coordenador responsável, os argumentos da assinatura de referência e flags de modo injetadas quando o equivalente moderno usa um parâmetro booleano. A métrica funcional considera cada método da referência coberto quando existe um equivalente no cliente, seja pelo mesmo nome, por alias documentado ou por fluxo agrupado. Nenhuma das duas métricas garante identidade de assinatura ou de comportamento em produção.

## Cobertura funcional por área

| Área | Cobertos | Total | % |
| --- | ---: | ---: | ---: |
| account | 21 | 21 | 100 |
| album | 6 | 6 | 100 |
| attestation | 2 | 2 | 100 |
| auth | 15 | 15 | 100 |
| bloks | 22 | 22 | 100 |
| challenge | 5 | 5 | 100 |
| clip | 18 | 18 | 100 |
| collection | 9 | 9 | 100 |
| comment | 26 | 26 | 100 |
| crossposting | 8 | 8 | 100 |
| direct | 52 | 52 | 100 |
| explore | 3 | 3 | 100 |
| fbsearch | 20 | 20 | 100 |
| fundraiser | 1 | 1 | 100 |
| graphql | 10 | 10 | 100 |
| hashtag | 16 | 16 | 100 |
| highlight | 11 | 11 | 100 |
| igtv | 4 | 4 | 100 |
| insights | 3 | 3 | 100 |
| location | 14 | 14 | 100 |
| media | 61 | 61 | 100 |
| multiple_accounts | 3 | 3 | 100 |
| note | 6 | 6 | 100 |
| notification | 27 | 27 | 100 |
| password | 2 | 2 | 100 |
| photo | 11 | 11 | 100 |
| private | 3 | 3 | 100 |
| public | 7 | 7 | 100 |
| realtime | 8 | 8 | 100 |
| signup | 18 | 18 | 100 |
| story | 24 | 24 | 100 |
| timeline | 4 | 4 | 100 |
| totp | 3 | 3 | 100 |
| track | 13 | 13 | 100 |
| user | 82 | 82 | 100 |
| video | 11 | 11 | 100 |

## Coordenadores adicionados nesta rodada

- `AuthFlowCoordinator`: USDID, CAA/Bloks, 2FA Bloks, TOTP, senha, `X-Meta-Usdid`, attestation e `launcher/sync/`.
- `RelationshipsCoordinator`: seguir/deixar de seguir, solicitações, close friends, silêncio, busca de seguidores/seguindo e contas secundárias.
- `MediaExtrasCoordinator`: lives, crossposting, clipes, destaques, downloads, FBSearch e membros fixados.
- `DirectExtraCoordinator`: reações, like/unlike de mensagem e compartilhamento de mídia.
- `SignupFlowCoordinator`: cadastro CAA, checagens de username/e-mail/telefone/idade, challenge e tokens `fb_dtsg`.
- `MiscExtrasCoordinator`: conversão de conta, coleções, comentários, explore/location/media/user, fundraiser e GraphQL complementar.
- `MusicUploadCoordinator`: foto/vídeo/álbum/clipe com música, cutout sticker e helpers de delay configurável.

Todos são exportados de forma nomeada pelo barrel `igrafy/coordinators` e pelo pacote raiz. O `IGClient` expõe os getters `authFlow`, `relationships`, `mediaExtras`, `musicUpload`, `misc` e `signupFlow`.

## Fachada de compatibilidade

`ReferenceClient` (exportado por `igrafy` e `igrafy/compatibility`) mantém os 548 nomes da referência em `camelCase` com TSDoc e os delega para o coordenador que implementa a operação. Exemplos: `userInfoByUsername()` → `users.infoByUsername()`, `mediaInfo()` → `posts.info()`, `notificationLikes()` → `notifications.set('likes', ...)`. Os argumentos são posicionais e seguem a ordem da assinatura de referência; os testes cobrem delegação, injeção de flags e falha quando um alvo não existe.

O arquivo `src/compatibility/reference-client.ts` é gerado por `scripts/generate-compat.cjs` a partir de `scripts/compat-aliases.json`. A regeneração lê a árvore de mixins da implementação de referência e pode ser apontada com `AIOGRAPI_MIXINS`; o resultado gerado é commitado, então build e testes não dependem dessa árvore.

## Login: alinhamento com a implementação de referência

O fluxo de login foi revisado contra a implementação de referência e agora segue a mesma ordem:

1. Registro USDID com `X-Graphql-Client-Library: pando` e assinatura P-256.
2. `bloks.caa.login.process_client_data_and_redirect` no domínio `b.i.instagram.com`.
3. `attestation/create_android_keystore/`; o nonce é obrigatório e sua ausência aborta o CAA.
4. `caa.login.oauth.token.fetch.async` quando há `aac`.
5. `launcher/sync/` para a chave RSA de senha.
6. `caa.login.async.send_login_request` com envelope de senha e `X-IG-Attest-Params`.
7. Apenas quando o payload CAA contém `CAA_LOGIN_FALLBACK:`, o fluxo legacy `accounts/login/` é usado.
8. Após o sucesso, feeds de `reels_tray` e `timeline` são aquecidos de forma tolerante a falha.

O preflight `process_client_data_and_redirect` mantém `logged_out_user` vazio, como a referência. Além disso, o orçamento de retry do transporte não se aplica a requisições com `login: true`: um `429` no envio de credenciais é devolvido imediatamente como `ClientThrottledError`, sem repetir uma operação com efeito colateral.

Também foram alinhados a extração de `IG-U-RUR`, `X-IG-WWW-Claim`, cookies e autorização do payload CAA, a persistência das chaves USDID/attestation na sessão e o envio de `X-Meta-Usdid` nas requisições privadas subsequentes.

`recognigEffect` não entra na lista: não existe no aiograpi em working tree, branches, tags nem no histórico de commits. O envio de áudio real está coberto por `sendAudioFromFile()`/`sendAudioFromURL()` (voice attachment com waveform), sem campo de efeito/reconhecimento.

## Validação funcional

Executada com Node 20.20.0:

```text
npm run format:check  ok
npm run typecheck     ok
npm run lint          0 erros (10 avisos de non-null assertion)
npm test              217 testes / 50 suítes / 0 falhas
npm run build         ok (CJS, ESM, declarações)
smoke CJS             ok
smoke ESM             ok
smoke MCP stdio       ok
npm pack --dry-run    ok
auditoria de termos proibidos  nenhum resultado
```

A auditoria de segurança realizada após a migração corrigiu quatro achados: vazamento de cabeçalhos autenticados para URLs arbitrárias (allowlist de hosts), leitura local/SSRF em `resolveMedia` (com limites de tamanho, tipo e redirects), prototype pollution em merges (`safeMerge`/`sanitizeRecord`) e exposição do `sessionid` no MCP (resultado redacionado). Cada correção tem teste de regressão.

A documentação em português foi ampliada com índice, guias por recurso e referência de API; os exemplos passaram a cobrir 2FA, stores, envio unificado, entidades, realtime avançado, uploads, GraphQL, MCP, erros, configuração e renderizadores. `@modelcontextprotocol/sdk` foi removido de `devDependencies` porque nenhum arquivo o importa.

Os testes unitários usam fakes de API e não fazem rede nem esperam timers. A checagem com credenciais reais foi repetida em 29/11/2026: `process_client_data_and_redirect`, attestation, `oauth.token.fetch.async` e `launcher/sync/` responderam HTTP 200, e `send_login_request` voltou a responder HTTP 429 (`text/plain` vazio, sem `Retry-After`). Depois do ajuste de retry, a etapa final foi enviada uma única vez e o erro exposto foi `ClientThrottledError`. Como o corpo de attestation está codificado como formulário — o mesmo formato aceito pela implementação de referência — o bloqueio restante é o limite de requisições do Instagram para a conta/IP, não uma divergência de fluxo.
