# Paridade com aiograpi

Relatório de migração atualizado em 28/11/2026 para a árvore `igrafy` no branch `feat/igrafy-aiograpi-parity`.

## Resumo

| Métrica | Resultado |
| --- | ---: |
| Métodos públicos `async` inventariados no aiograpi | 548 |
| Correspondência nominal (camelCase exato) | 125 (22,8%) |
| Correspondência funcional ajustada | 548 (100%) |
| Gaps funcionais | 0 |

A métrica nominal é conservadora: o `igrafy` expõe uma API moderna em `camelCase`, agrupa variantes de paginação (`_chunk`, `_v1`, `_v2`, `_paginated`) e renomeia métodos para nomes de domínio (`infoByUsername`, `sendAudioFromFile`, `commentInfos`). A métrica funcional considera cada método da referência coberto quando existe um equivalente no cliente, seja pelo mesmo nome, por alias documentado ou por fluxo agrupado. Ela mede cobertura de superfície, não garantia de identidade de assinatura ou de comportamento em produção.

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

Também foram alinhados a extração de `IG-U-RUR`, `X-IG-WWW-Claim`, cookies e autorização do payload CAA, a persistência das chaves USDID/attestation na sessão e o envio de `X-Meta-Usdid` nas requisições privadas subsequentes.

`recognigEffect` não entra na lista: não existe no aiograpi em working tree, branches, tags nem no histórico de commits. O envio de áudio real está coberto por `sendAudioFromFile()`/`sendAudioFromURL()` (voice attachment com waveform), sem campo de efeito/reconhecimento.

## Validação funcional

Executada com Node 20.20.0:

```text
npm run format:check  ok
npm run typecheck     ok
npm test              171 testes / 43 suítes / 0 falhas
npm run build         ok (CJS, ESM, declarações)
smoke CJS             ok
smoke ESM             ok
npm pack --dry-run    ok
auditoria de termos proibidos  nenhum resultado
```

Os testes unitários usam fakes de API e não fazem rede nem esperam timers. Na checagem com credenciais reais executada em 28/11/2026, o cliente concluiu registro USDID, `process_client_data_and_redirect`, attestation HTTP 200, `oauth.token.fetch.async` e `launcher/sync/`; a etapa final `send_login_request` respondeu HTTP 429 (`text/plain` vazio, sem `Retry-After`). Como o corpo de attestation passou a ser codificado como formulário — o mesmo formato aceito pela implementação de referência — o bloqueio restante é o limite de requisições do Instagram para a conta/IP, não uma divergência de fluxo.
