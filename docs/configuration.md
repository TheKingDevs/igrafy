# Configuração

## `IGClientOptions`

| Campo                       | Tipo                                             | Default             | Descrição                                          |
| --------------------------- | ------------------------------------------------ | ------------------- | -------------------------------------------------- |
| `sessionPath`               | `string`                                         | —                   | Caminho do JSON ou do banco SQLite                 |
| `sessionStore`              | `'memory' \| 'json' \| 'sqlite' \| SessionStore` | memória             | Store de sessão                                    |
| `device`                    | `Partial<DeviceSettings>`                        | `IG_DEFAULT_DEVICE` | Dispositivo Android simulado                       |
| `locale`                    | `string`                                         | `en_US`             | Locale enviado nos cabeçalhos                      |
| `country`                   | `string`                                         | derivado do locale  | País da sessão (`pt_BR` → `BR`)                    |
| `countryCode`               | `number`                                         | derivado do país    | Código telefônico (`BR` → `55`)                    |
| `timezoneOffset`            | `number`                                         | `-14400`            | Offset a leste de UTC, em segundos                 |
| `domain`                    | `string`                                         | `i.instagram.com`   | Domínio das requisições privadas                   |
| `proxy`                     | `string`                                         | ambiente (opt-in)   | Proxy `http://`/`https://`; explícito vence        |
| `fetchImpl`                 | `typeof fetch`                                   | pinned embutido     | Transporte HTTP injetado (override confiável)      |
| `requestTimeout`            | `number`                                         | interno             | Timeout por requisição (ms)                        |
| `retries`                   | `number`                                         | interno             | Tentativas de transporte                           |
| `delayRange`                | `[number, number]`                               | `[0.75, 3.75]`      | Pacing aleatório de login/retry, em segundos       |
| `maxAttempts`               | `number`                                         | interno             | Tentativas de envio de mensagem                    |
| `retryDelayMs`              | `number`                                         | interno             | Delay entre tentativas de envio                    |
| `ackTimeoutMs`              | `number`                                         | interno             | Espera pelo ACK do realtime                        |
| `realtime`                  | `IGRealtimeOptions`                              | ver abaixo          | MQTT/FBNS                                          |
| `loginThrottleRetry`        | `ThrottleRetryOptions`                           | desativado          | Retry opt-in para HTTP 429 no envio de credenciais |
| `loginRequestIntervalMs`    | `number`                                         | `1000`              | Janela pós-resposta que dispara o pacing de login  |
| `postLoginDelayRange`       | `[number, number]`                               | `delayRange`        | Pacing antes do fluxo pós-login, em segundos       |
| `loginPacing`               | `IGLoginPacingOptions`                           | relógio real        | `now`/`random`/`sleep` injetáveis (testes)         |
| `postLoginFlow`             | `boolean`                                        | `true`              | Aquecimento tray→timeline após login por senha     |
| `postLoginChallengeHandler` | `IGChallengeCodeHandler`                         | —                   | Resolve challenge do fluxo pós-login (opt-in)      |
| `httpTransport`             | `'fetch' \| 'native-http2'`                      | `'fetch'`           | `native-http2` é o recomendado para login          |

## `IGRealtimeOptions`

| Campo                  |    Default | Descrição                         |
| ---------------------- | ---------: | --------------------------------- |
| `autoConnect`          |     `true` | Conecta MQTT em `connect()`       |
| `fbns`                 |    `false` | Registra dispositivo de push FBNS |
| `host`, `port`         | constantes | Endpoint MQTT                     |
| `keepAliveSeconds`     |  constante | Keep-alive do MQTT                |
| `proxy`                |          — | Proxy do socket                   |
| `timeoutMs`            |    interno | Timeout de conexão                |
| `autoReconnect`        |     `true` | Reconecta após queda inesperada   |
| `maxReconnectAttempts` |        `5` | `0` = ilimitado                   |
| `reconnectDelayMs`     |     `1000` | Delay inicial                     |
| `reconnectBackoff`     |        `2` | Multiplicador exponencial         |
| `reconnectJitter`      |      `0.2` | Variação aleatória                |
| `reconnectMaxDelayMs`  |    `30000` | Teto do delay                     |

## Setters em runtime

```ts
client.setDevice({ model: 'SM-S918B', manufacturer: 'samsung' })
client.setLocale('pt_BR')
client.setCountry('Brasil', 55)
client.setTimezoneOffset(-10800)
client.setUuids({ uuid: '...', phoneId: '...', androidDeviceId: '...' })
client.setProxy('http://usuario:senha@proxy:8080')
client.setApp('448.0.0.0.20') // ou { appVersion, versionCode, bloksVersioningId }, ou { seed }
client.setUserAgent('') // vazio reconstrói do dispositivo/locale; reset=true regenera ids
client.setRetryConfig({ requestTimeout: 5000, publicRequestRetriesCount: 3 })
client.setCountryCode(55)
client.setTimezoneName('America/Sao_Paulo')
client.setPushDisabled(true)
client.setIgURur('...') // aspas ao redor são removidas
client.setIgWwwClaim('...')
client.setTlsVerify(true) // só confirma; false/caminho de CA é rejeitado
client.setCaptchaHandler(async (challenge) => 'token')
```

`setProxy(url)` reconfigura os transportes embutidos na hora e invalida
sessões HTTP/2 em pool; `setProxy()` sem argumento limpa o proxy e desliga
também a paridade de ambiente. Sem proxy explícito, os transportes
embutidos honram o ambiente apenas com `NODE_USE_ENV_PROXY=1`:
`HTTPS_PROXY`/`https_proxy` (com fallback para `HTTP_PROXY`/`http_proxy`)
em alvos HTTPS, `HTTP_PROXY`/`http_proxy` em alvos HTTP e bypass por
`NO_PROXY`/`no_proxy`. Proxy explícito vence ambiente e `NO_PROXY`.
Somente proxies `http://` e `https://` são suportados — `socks5://` e URLs
inválidas falham com `UnsupportedError`. Como quem resolve o destino é o
proxy, tráfego com proxy fica fora da garantia de pinning de DNS. O
transporte padrão continua `fetch` (pinned HTTP/1.1); `native-http2` é o
recomendado para login e também tunela via CONNECT quando há proxy.

O pacing de login é pós-resposta: se a resposta anterior terminou há menos
de `loginRequestIntervalMs`, a próxima requisição de login espera um valor
aleatório de `delayRange` (padrão 750–3750ms). O mesmo intervalo paceia
retries idempotentes e, via `postLoginDelayRange`, o fluxo pós-login;
`[0, 0]` desliga. O timeout é por tentativa, nunca compartilhado com o
pacing ou com tentativas anteriores.

Os setters acima persistem com a sessão e entram no snapshot de
`exportSettings()`/`getSettings()`. `setRetryConfig()` aplica timeout e
orçamento de retry na hora e rejeita transportes diferentes do pinned e
impersonação TLS. `setTlsVerify()` nunca enfraquece a verificação TLS do
transporte pinned: para TLS próprio, injete um `fetchImpl` com a
configuração explícita. User agents públicos são definidos com
`client.publicApi.setPublicUserAgent(userAgent, graphqlUserAgent?)` e
também fazem round-trip nas settings.

Getters úteis: `state`, `sessionId`, `userId`, `csrfToken`, `userAgent`, `uuid`, `phoneId`, `androidDeviceId`, `appVersion`, `locale`, `proxy`, `realtimeOptions`, `logger`, `lastJson`.

## Constantes

Exportadas de `igrafy` e do subpath correspondente:

| Constante                                          | Uso                              |
| -------------------------------------------------- | -------------------------------- |
| `IG_API_CONSTANTS`                                 | App id, capabilities e endpoints |
| `IG_DEFAULT_DEVICE`                                | Dispositivo padrão               |
| `IG_APP_SETTINGS`                                  | Sete perfis de versão do app     |
| `IG_DEFAULT_APP_VERSION`                           | `459.1.0.56.68`                  |
| `IG_LOGIN_EXPERIMENTS`                             | Experimentos do login CAA        |
| `IG_SUPPORTED_CAPABILITIES`                        | Capacidades anunciadas           |
| `IG_REALTIME_CONSTANTS`, `IG_FBNS_CONSTANTS`       | MQTT e push                      |
| `buildUserAgent`, `buildSoftware`                  | Montagem de cabeçalhos           |
| `resolveAppSettings`, `isCurrentOrNewerAppVersion` | Seleção/hidratação de perfil     |

O perfil padrão acompanha a versão corrente do app Android. O `versionCode`
é o código longo que o app anuncia no user agent, não o número de build do
pacote dividido por arquitetura: com o build do pacote o servidor lê o
cliente como versão antiga e rejeita o login como desatualizado mesmo com o
`appVersion` corrente. O `bloksVersioningId` padrão é o da versão corrente,
capturado do pacote do app oficial: casar o id da versão anterior com o app
corrente faz o servidor não executar o fluxo de login novo e devolver
fallback. Para outro perfil, informe o trio completo via
`setApp({ appVersion, versionCode, bloksVersioningId })` com valores de uma
captura real. Sessões persistidas com um perfil conhecido mais antigo têm só
o trio de versão atualizado na restauração (a identidade do dispositivo é
preservada), e uma sessão da versão corrente gravada com código abaixo do
código da tabela tem o código reparado, e uma sessão gravada com o
`bloksVersioningId` de outro perfil conhecido tem o id reparado para o da
versão restaurada (um id customizado do chamador é preservado); versões desconhecidas são mantidas
como estão.

## Logging

```ts
import { ConsoleLogger, createNoopLogger } from 'igrafy'

const client = new IGClient({ sessionStore: 'memory' }, new ConsoleLogger('debug'))
const silent = new IGClient({ sessionStore: 'memory' }, createNoopLogger())
```

O logger nunca recebe cookies, tokens, senhas ou corpos de resposta. Para ambientes com proxy, mantenha TLS ativo; `setProxy()` com credenciais deve ser usado apenas em fontes confiáveis e nunca registrado.
