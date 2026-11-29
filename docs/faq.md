# FAQ e solução de problemas

## `ClientThrottledError: Too many requests` no login

O Instagram limitou a conta ou o IP em `send_login_request`. O cliente envia as credenciais **uma única vez** e não repete automaticamente. Aguarde, troque de rede se apropriado e tente novamente. Não há `Retry-After` nessa resposta; quando houver, ele será respeitado por helpers de retry opt-in. Veja [Tratamento de erros](./error-handling.md).

## `TwoFactorRequired`

Use os métodos de `client.authFlow` (`enterTotpCode`, `enterBackupCode`, `selectTwoFactorMethod`) ou o fluxo descrito em [Autenticação](./authentication.md). O segredo TOTP pode ser gerado localmente com `generateTotp(secret)` sem depender de relógio se você informar o timestamp.

## Sessão inválida ou expirada

Confirme que `IG_SESSION_ID` está correto e que a conta não foi desconectada no aplicativo. Sessões persistidas em JSON/SQLite são recarregadas automaticamente quando `sessionPath` é informado. Nunca compartilhe o arquivo de sessão.

## SQLite não funciona

`node:sqlite` existe no Node `>= 22.5` com flag e `>= 22.13` sem flag. Em versões anteriores, o store faz fallback para JSON (quando há caminho) ou memória. Use `sessionStore: 'json'` para comportamento previsível.

## Realtime não conecta

- Use `realtime: { autoConnect: true }` ou chame `client.realtime.connect()`.
- Verifique `realtime.autoReconnect`, `maxReconnectAttempts` e `reconnectDelayMs`.
- FBNS é opt-in (`fbns: true`) e exige um dispositivo registrado.
- Para testar sem rede, use `createInMemoryMcpTransports()` para MCP e `fetchImpl` injetado para HTTP; exemplos offline não precisam de credenciais.

## MCP stdio não responde

O entrypoint é `dist/mcp/stdio-server.js`. A stdout é reservada para frames JSON-RPC: nunca escreva logs nela. Use `stderr` para diagnóstico e defina `IG_SESSION_PATH` se quiser persistir sessão. Detalhes em [MCP](./mcp.md).

## Erro de versão do app

`ClientAppVersionOutdatedError` indica perfil de app desatualizado. O pacote já inclui seis perfis em `IG_APP_SETTINGS`; use `setApp()` da camada de referência ou atualize a biblioteca.

## Falta um método da implementação antiga

Use `ReferenceClient` ou `ReferenceExtras`. A auditoria cobre 1.251 nomes públicos exclusivos e está em [`auditoria-aiograpi-igrafy.md`](./auditoria-aiograpi-igrafy.md). Nomes que exigem binários nativos lançam `UnsupportedError` de forma explícita.

## Como executar os exemplos?

```bash
npm run example -- examples/basico/exemplos/login-e-envio.ts
```

Variáveis usadas: `IG_SESSION_ID`, `IG_TEST_USER`, `IG_TEST_PASS`, `IG_TARGET_USER`, `IG_THREAD_ID`. Exemplos offline estão em `examples/erros/` e `examples/utils/`.

## Node mais antigo que 20.9

O script `preinstall` bloqueia a instalação. Atualize o Node: recursos nativos de `fetch`, TLS e realtime são necessários.
