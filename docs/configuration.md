# Configuração

## `IGClientOptions`

| Campo                | Tipo                                             | Default             | Descrição                                            |
| -------------------- | ------------------------------------------------ | ------------------- | ---------------------------------------------------- |
| `sessionPath`        | `string`                                         | —                   | Caminho do JSON ou do banco SQLite                   |
| `sessionStore`       | `'memory' \| 'json' \| 'sqlite' \| SessionStore` | memória             | Store de sessão                                      |
| `device`             | `Partial<DeviceSettings>`                        | `IG_DEFAULT_DEVICE` | Dispositivo Android simulado                         |
| `locale`             | `string`                                         | `en_US`             | Locale enviado nos cabeçalhos                        |
| `country`            | `string`                                         | `US`                | País da sessão                                       |
| `countryCode`        | `number`                                         | `1`                 | Código telefônico                                    |
| `timezoneOffset`     | `number`                                         | `0`                 | Offset em segundos                                   |
| `domain`             | `string`                                         | `i.instagram.com`   | Domínio das requisições privadas                     |
| `proxy`              | `string`                                         | —                   | URL do proxy                                         |
| `fetchImpl`          | `typeof fetch`                                   | `globalThis.fetch`  | Transporte HTTP injetado                             |
| `requestTimeout`     | `number`                                         | interno             | Timeout por requisição (ms)                          |
| `retries`            | `number`                                         | interno             | Tentativas de transporte                             |
| `delayRange`         | `[number, number]`                               | interno             | Intervalo de jitter (ms)                             |
| `maxAttempts`        | `number`                                         | interno             | Tentativas de envio de mensagem                      |
| `retryDelayMs`       | `number`                                         | interno             | Delay entre tentativas de envio                      |
| `ackTimeoutMs`       | `number`                                         | interno             | Espera pelo ACK do realtime                          |
| `realtime`           | `IGRealtimeOptions`                              | ver abaixo          | MQTT/FBNS                                            |
| `loginThrottleRetry` | `ThrottleRetryOptions`                           | desativado          | Retry opt-in para HTTP 429 no envio de credenciais   |
| `unipile`            | `IGUnipileOptions`                               | desativado          | Credenciais opcionais para ações de chat via Unipile |

## `IGUnipileOptions`

| Campo       | Tipo                     | Default                      | Descrição                                                                 |
| ----------- | ------------------------ | ---------------------------- | ------------------------------------------------------------------------- |
| `apiKey`    | `string`                 | —                            | Chave enviada em `X-API-KEY`; nunca registre em logs                      |
| `accountId` | `string`                 | —                            | Conta Unipile (`acc_...`) anexada ao path                                 |
| `baseUrl`   | `string`                 | `https://api.unipile.com/v2` | Base da API; use `https://api.unipile.com/api/v2` se o seu gateway exigir |
| `headers`   | `Record<string, string>` | —                            | Cabeçalhos extras; não substitui `X-API-KEY`                              |

```ts
const client = new IGClient({
    sessionPath: './sessao.json',
    unipile: {
        apiKey: process.env.UNIPILE_API_KEY!,
        accountId: 'acc_123456789'
    }
})
```

Essa integração é opcional e separada da sessão do Instagram. Os IDs de `chatId`/`messageId`
usados por `pinMessage`, `unpinMessage` e `setChatPicture` são do Unipile.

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
```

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
