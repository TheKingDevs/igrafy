# Paridade com aiograpi

Relatório de migração gerado em 28/11/2026 para a árvore `igrafy` no branch `feat/igrafy-aiograpi-parity`.

## Resumo

| Métrica | Resultado |
| --- | ---: |
| Métodos públicos `async` inventariados no aiograpi | 548 |
| Correspondência por nome/camelCase | 193 (35,2%) |
| Correspondência por equivalência funcional | 402 (73,4%) |
| Ainda ausentes | 146 (26,6%) |

A contagem funcional agrupa variantes de paginação (`_chunk`, `_v1`, `_v2`, `_paginated`), variantes GraphQL e métodos que fazem a mesma coisa com outro nome (`notification_likes` → `notifications.set('likes')`, `direct_thread_update_title` → `directExtra.updateTitle`, etc.). Ela mede cobertura de fluxo, não garantia de assinatura ou comportamento idêntico em produção. Nenhuma chamada de rede real foi feita na validação.

## Cobertura por área

| Área | Cobertos | Total | % |
| --- | ---: | ---: | ---: |
| account | 16 | 21 | 76 |
| album | 3 | 6 | 50 |
| attestation | 1 | 2 | 50 |
| auth | 11 | 15 | 73 |
| bloks | 4 | 22 | 18 |
| challenge | 3 | 5 | 60 |
| clip | 7 | 18 | 39 |
| collection | 7 | 9 | 78 |
| comment | 24 | 26 | 92 |
| crossposting | 0 | 8 | 0 |
| direct | 48 | 52 | 92 |
| explore | 2 | 3 | 67 |
| fbsearch | 12 | 20 | 60 |
| fundraiser | 0 | 1 | 0 |
| graphql | 4 | 10 | 40 |
| hashtag | 16 | 16 | 100 |
| highlight | 5 | 11 | 45 |
| igtv | 4 | 4 | 100 |
| insights | 3 | 3 | 100 |
| location | 13 | 14 | 93 |
| media | 49 | 61 | 80 |
| multiple_accounts | 0 | 3 | 0 |
| note | 6 | 6 | 100 |
| notification | 27 | 27 | 100 |
| password | 0 | 2 | 0 |
| photo | 9 | 11 | 82 |
| private | 1 | 3 | 33 |
| public | 7 | 7 | 100 |
| realtime | 8 | 8 | 100 |
| signup | 8 | 18 | 44 |
| story | 24 | 24 | 100 |
| timeline | 4 | 4 | 100 |
| totp | 0 | 3 | 0 |
| track | 11 | 13 | 85 |
| user | 56 | 82 | 68 |
| video | 10 | 11 | 91 |

## Recursos migrados nesta rodada

- Sessão: stores `memory`, `json` e `sqlite` opcional via feature detection de `node:sqlite`, com fallback gracioso no Node 20.
- Realtime: reconexão exponencial com jitter, eventos `reconnecting`/`reconnected`/`disconnected` e restauração de subscriptions GraphQL/Skywalker/Iris/directSync/FBNS.
- HTTP: `PublicApi`, `GraphQlApi` e `PrivateApi` com requests nomeados e assinatura padrão.
- Coordenadores de conteúdo: conta, usuários, posts, comentários, coleções, notas, histórias, destaques, descoberta, notificações e insights.
- Direct estendido: aprovar solicitação, ocultar thread, título, adicionar usuários, criar grupo, marcar não lido, silenciar, presença, canais, mídia e compartilhamentos.
- Autenticação complementar: pré-login, TOTP RFC 6238, cadastro, challenge, recuperação/alteração de senha, Bloks e atestado.
- Upload de mídia: foto, vídeo, clipe, IGTV, álbum, histórias, configure equivalente e download.
- Cliente: setters de device/locale/país/timezone/UUIDs/proxy, `exportSettings()`/`importSettings()` e getters para todos os coordenadores.

## Ainda faltando

Os maiores blocos restantes são fluxos de alto risco ou muito específicos do cliente Android:

1. **Bloks (18):** 2FA/CAA, entrypoints, seleção de método, envio de código e resolve.
2. **Usuários (26):** relacionamentos GraphQL privados, busca de seguidores/seguindo, streams de perfil, `user_report`, agenda de contatos e recomendações por categoria.
3. **Mídia (12) e crossposting (8):** lives, template, `media_link_reel`, `media_user`, pinned medias e config/destinos de compartilhamento para Facebook/Threads.
4. **Clip (11) e destaques (6):** mashup, interesses, elegibilidade, music uploads, share-to-FB e criar/editar/adicionar/remover destaques.
5. **Signup/TOTP (14):** CAA registration, checagem de username/e-mail/idade, seed e enable/disable de TOTP.
6. **GraphQL/FBSearch (14):** `fb_dtsg`, memórias,_region hint, typeahead, places e variantes flat/v2.
7. **Outros:** reset de senha com token, conversão de conta, USDid register, fundraiser, múltiplas contas e helpers internos de delay.

`recognigEffect` não entra na lista: não existe no aiograpi em working tree, branches, tags nem no histórico de commits. O envio de áudio real está coberto por `sendAudioFromFile()`/`sendAudioFromURL()` (voice attachment com waveform), sem campo de efeito/reconhecimento.

## Validação funcional

Executada com Node 20.20.0:

```text
npm run format:check  ok
npm run typecheck     ok
npm test              95 testes / 21 suítes / 0 falhas
npm run build         ok (CJS, ESM, declarações)
smoke CJS             ok
smoke ESM             ok
npm pack --dry-run    ok (330 arquivos)
auditoria de termos proibidos  nenhum resultado
```
