# Configuração

## `IGClientOptions`

| Campo                | Tipo                                             | Default             | Descrição                                          |
| -------------------- | ------------------------------------------------ | ------------------- | -------------------------------------------------- |
| `sessionPath`        | `string`                                         | —                   | Caminho do JSON ou do banco SQLite                 |
| `sessionStore`       | `'memory' \| 'json' \| 'sqlite' \| SessionStore` | memória             | Store de sessão                                    |
| `device`             | `Partial<DeviceSettings>`                        | `IG_DEFAULT_DEVICE` | Dispositivo Android simulado                       |
| `locale`             | `string`                                         | `en_US`             | Locale enviado nos cabeçalhos                      |
| `country`            | `string`                                         | `US`                | País da sessão                                     |
| `countryCode`        | `number`                                         | `1`                 | Código telefônico                                  |
| `timezoneOffset`     | `number`                                         | `0`                 | Offset em segundos                                 |
| `domain`             | `string`                                         | `i.instagram.com`   | Domínio das requisições privadas                   |
| `proxy`              | `string`                                         | —                   | URL do proxy                                       |
| `fetchImpl`          | `typeof fetch`                                   | `globalThis.fetch`  | Transporte HTTP injetado                           |
| `requestTimeout`     | `number`                                         | interno             | Timeout por requisição (ms)                        |
| `retries`            | `number`                                         | interno             | Tentativas de transporte                           |
| `delayRange`         | `[number, number]`                               | interno             | Intervalo de jitter (ms)                           |
| `maxAttempts`        | `number`                                         | interno             | Tentativas de envio de mensagem                    |
| `retryDelayMs`       | `number`                                         | interno             | Delay entre tentativas de envio                    |
| `ackTimeoutMs`       | `number`                                         | interno             | Espera pelo ACK do realtime                        |
| `realtime`           | `IGRealtimeOptions`                              | ver abaixo          | MQTT/FBNS                                          |
| `loginThrottleRetry` | `ThrottleRetryOptions`                           | desativado          | Retry opt-in para HTTP 429 no envio de credenciais |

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
| `IG_APP_SETTINGS`                                  | Seis perfis de versão do app     |
| `IG_DEFAULT_APP_VERSION`                           | `449.0.0.52.84`                  |
| `IG_LOGIN_EXPERIMENTS`                             | Experimentos do login CAA        |
| `IG_SUPPORTED_CAPABILITIES`                        | Capacidades anunciadas           |
| `IG_REALTIME_CONSTANTS`, `IG_FBNS_CONSTANTS`       | MQTT e push                      |
| `buildUserAgent`, `buildSoftware`                  | Montagem de cabeçalhos           |
| `resolveAppSettings`, `isCurrentOrNewerAppVersion` | Seleção/hidratação de perfil     |

## Logging

```ts
import { ConsoleLogger, createNoopLogger } from 'igrafy'

const client = new IGClient({ sessionStore: 'memory' }, new ConsoleLogger('debug'))
const silent = new IGClient({ sessionStore: 'memory' }, createNoopLogger())
```

O logger nunca recebe cookies, tokens, senhas ou corpos de resposta. Para ambientes com proxy, mantenha TLS ativo; `setProxy()` com credenciais deve ser usado apenas em fontes confiáveis e nunca registrado.
