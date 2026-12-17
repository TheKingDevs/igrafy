# Exemplos

Todos os exemplos usam exports nomeados de `src/` e são executados com `tsx`:

```bash
npm run example -- examples/basico/exemplos/login-e-envio.ts
```

Nenhum segredo é gravado no código. Credenciais vêm de variáveis de ambiente
(`IG_TEST_USER`, `IG_TEST_PASS`, `IG_SESSION_ID`, `IG_2FA_CODE`, `IG_THREAD_ID`,
`IG_USER_ID`, `IG_SHORTCODE`, `IG_PHOTO_PATH`, `IG_VIDEO_PATH`, `IG_USERNAME`,
`IG_QUERY`, `IG_HASHTAG`, `IG_MUSIC_QUERY`, `IG_BROADCAST_ID`, `IG_OUTPUT_DIR`,
entre outras). Nunca imprima sessões, tokens, corpos de mensagem ou payloads de
push.

## Catálogo

| Pasta          | Exemplo                      | O que mostra                                         |
| -------------- | ---------------------------- | ---------------------------------------------------- |
| `basico`       | `login-e-envio.ts`           | Sessão em disco e envio de texto                     |
| `autenticacao` | `login-caa.ts`               | Preflight e envio de credenciais CAA                 |
| `autenticacao` | `login-link-assistido.ts`    | Gera link de login assistido e conclui com sessão    |
| `autenticacao` | `verificacao-2fa.ts`         | Login com código TOTP                                |
| `autenticacao` | `checagem-de-cadastro.ts`    | Checagens de username, e-mail, telefone e idade      |
| `autenticacao` | `smoke-ao-vivo.ts`           | Smoke somente leitura: 1 login, perfil, feed e inbox |
| `sessao`       | `reconexao.ts`               | Reidratação e reconexão                              |
| `sessao`       | `stores.ts`                  | Stores em memória e em arquivo                       |
| `mensagens`    | `envio-unificado.ts`         | `send()` com texto e resposta, validação de retry    |
| `mensagens`    | `notas.ts`                   | Notas de texto e música com audiências               |
| `mensagens`    | `card-de-musica.ts`          | Envio de card de música no Direct                    |
| `mensagens`    | `temas.ts`                   | Ler/listar/aplicar temas oficiais de thread          |
| `direct`       | `resposta-de-audio.ts`       | Áudio e waveform                                     |
| `direct`       | `audio-com-efeito.ts`        | Áudio com efeito de gravação antes do upload         |
| `direct`       | `efeitos-de-voz.ts`          | Efeitos de voz suportados e envio de áudio           |
| `instants`     | `historico-e-envio.ts`       | Histórico e publicação de Instant sem exclusão       |
| `entidades`    | `usuarios-e-posts.ts`        | Busca de usuários e consulta de posts por shortcode  |
| `conta`        | `perfil-e-privacidade.ts`    | Perfil, bio, link, foto e privacidade                |
| `social`       | `relacionamentos.ts`         | Seguir, bloquear, listas, sugestões e contas         |
| `posts`        | `feed-e-interacoes.ts`       | Post, oEmbed, curtidas, feeds de perfil e Reels      |
| `posts`        | `comentarios.ts`             | Listar, responder, curtir e moderar comentários      |
| `stories`      | `stories-e-destaques.ts`     | Stories, arquivo, viewers, download e destaques      |
| `collections`  | `colecoes.ts`                | Listar coleções, resolver por nome e ler mídias      |
| `descoberta`   | `hashtags-e-lugares.ts`      | Hashtags, lugares, exploração e catálogo de música   |
| `insights`     | `insights.ts`                | Insights da conta, de post e consulta customizada    |
| `insights`     | `notificacoes.ts`            | Preferências de notificação (opt-in)                 |
| `livestream`   | `live-e-compartilhamento.ts` | Live RTMP, comentários, viewers e crossposting       |
| `musica`       | `upload-com-musica.ts`       | Catálogo de faixas e upload de foto com música       |
| `misc`         | `consultas-extras.ts`        | Typeahead, perfil GraphQL, feed novo e tray          |
| `realtime`     | `conexao-e-eventos.ts`       | MQTT, presença e eventos                             |
| `realtime`     | `eventos-avancados.ts`       | Reconexão, FBNS e `markOnline()`                     |
| `stickers`     | `sticker.ts`                 | Stickers e cutout                                    |
| `uploads`      | `feed-e-story.ts`            | Upload de feed e story SVG local                     |
| `graphql`      | `consulta.ts`                | `wwwRequest()` com tokens da sessão                  |
| `mcp`          | `cliente-em-memoria.ts`      | Cliente/servidor no mesmo processo                   |
| `mcp`          | `servidor-stdio.ts`          | Servidor via `dist/mcp/stdio-server.js`              |
| `mcp`          | `recursos-e-prompts.ts`      | Recursos e prompts customizados                      |
| `erros`        | `retry-e-throttle.ts`        | Retry opt-in e `ClientThrottledError`                |
| `config`       | `utilitarios.ts`             | User agent, shortcodes, URL redação e merge seguro   |

## Ambiente

- Use uma conta própria ou autorizada e respeite limites da plataforma.
- O login CAA pode retornar HTTP 429 externamente; não repita credenciais automaticamente sem política explícita e consentimento.
- `smoke-ao-vivo.ts` faz exatamente uma tentativa de login (senha via `IG_TEST_USER`/`IG_TEST_PASS` ou sessão via `IG_SESSION_ID`), sem retry de throttle e sem nenhuma escrita; a saída traz só etapa, desfecho e contagens, sem usuário, ids, tokens ou corpos. Em 429/challenge ele para na etapa atual.
- Para processamento avançado de vídeo, injete um adaptador externo na aplicação; o núcleo do igrafy não depende de binários externos.
- Para depurar, habilite um logger com nível `debug` — nunca registre segredos.
