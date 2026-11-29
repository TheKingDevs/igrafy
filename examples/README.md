# Exemplos

Todos os exemplos usam exports nomeados de `src/` e são executados com `tsx`:

```bash
npm run example -- examples/basico/exemplos/login-e-envio.ts
```

Nenhum segredo é gravado no código. Credenciais vêm de `IG_TEST_USER`, `IG_TEST_PASS`, `IG_SESSION_ID`, `IG_2FA_CODE`, `IG_THREAD_ID`, `IG_USER_ID`, `IG_SHORTCODE`, `IG_PHOTO_PATH` e `IG_VIDEO_PATH`. Nunca imprima sessões, tokens, corpos de mensagem ou payloads de push.

## Catálogo

| Pasta          | Exemplo                   | O que mostra                                        |
| -------------- | ------------------------- | --------------------------------------------------- |
| `basico`       | `login-e-envio.ts`        | Sessão em disco e envio de texto                    |
| `autenticacao` | `login-caa.ts`            | Preflight e envio de credenciais CAA                |
| `autenticacao` | `verificacao-2fa.ts`      | Login com código TOTP                               |
| `sessao`       | `reconexao.ts`            | Reidratação e reconexão                             |
| `sessao`       | `stores.ts`               | Stores em memória e em arquivo                      |
| `mensagens`    | `envio-unificado.ts`      | `send()` com texto e resposta, validação de retry   |
| `direct`       | `resposta-de-audio.ts`    | Áudio e waveform                                    |
| `entidades`    | `usuarios-e-posts.ts`     | Busca de usuários e consulta de posts por shortcode |
| `realtime`     | `conexao-e-eventos.ts`    | MQTT, presença e eventos                            |
| `realtime`     | `eventos-avancados.ts`    | Reconexão, FBNS e `markOnline()`                    |
| `stickers`     | `sticker.ts`              | Stickers e cutout                                   |
| `uploads`      | `feed-e-story.ts`         | Upload de feed e story SVG local                    |
| `graphql`      | `consulta.ts`             | `wwwRequest()` com tokens da sessão                 |
| `mcp`          | `cliente-em-memoria.ts`   | Cliente/servidor no mesmo processo                  |
| `mcp`          | `servidor-stdio.ts`       | Servidor via `dist/mcp/stdio-server.js`             |
| `mcp`          | `recursos-e-prompts.ts`   | Recursos e prompts customizados                     |
| `erros`        | `retry-e-throttle.ts`     | Retry opt-in e `ClientThrottledError`               |
| `config`       | `utilitarios.ts`          | User agent, shortcodes, URL redação e merge seguro  |
| `paridade`     | `fachada-e-constantes.ts` | Fachada de compatibilidade e constantes             |
| `paridade`     | `renderizadores.ts`       | PNG/SVG, capa MP4 e renderizadores                  |

## Ambiente

- Use uma conta própria ou autorizada e respeite limites da plataforma.
- O login CAA pode retornar HTTP 429 externamente; o retry de credenciais é desativado por padrão. Habilite-o com `enableLoginThrottleRetry(client, { maxAttempts: 2 })` apenas com consentimento.
- `createFfmpegCliRenderer()` exige `ffmpeg` no `PATH`; sem ele, use os renderizadores PNG/SVG embutidos.
- Para depurar, habilite um logger com nível `debug` — nunca registre segredos.
