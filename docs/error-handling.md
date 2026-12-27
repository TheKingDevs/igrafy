# Tratamento de erros

Todas as falhas específicas herdam de `InstagramError`. O helper `errorFromResponse` converte status HTTP e corpo em uma exceção tipada; `toError` normaliza valores desconhecidos.

```ts
import {
    ChallengeRequired,
    ClientThrottledError,
    InstagramError,
    TwoFactorRequired,
    errorFromResponse,
    toError
} from 'igrafy'

try {
    await client.users.info('123')
} catch (cause) {
    const error = toError(cause)
    if (error instanceof ClientThrottledError) {
        console.log('Instagram limitou a conta; tente novamente mais tarde')
    } else if (error instanceof TwoFactorRequired) {
        console.log('É necessário informar o código 2FA')
    } else if (error instanceof ChallengeRequired) {
        console.log('Desafio de segurança: resolva com client.authExtra.challengeResolve()')
    } else if (error instanceof InstagramError) {
        console.log('Falha do Instagram', error.name, error.message)
    } else {
        throw error
    }
}
```

## Classificações comuns

| Situação                 | Exceção                                         |
| ------------------------ | ----------------------------------------------- |
| HTTP 429                 | `ClientThrottledError` (`Too many requests`)    |
| HTTP 400 com `challenge` | `ChallengeRequired`                             |
| Login 2FA                | `TwoFactorRequired`                             |
| Sessão expirada          | `ClientLoginRequired`                           |
| Versão antiga do app     | `NeedsUpgradeError` / `ClientNeedsUpgradeError` |
| Recurso nativo ausente   | `UnsupportedError`                              |
| Falha genérica de API    | `InstagramError` e especializações              |

São 112 classes de erro com mensagens preservadas.

## Evento `error`

```ts
client.on('error', (error) => {
    console.error(error.name, error.message)
})
```

O evento não inclui cookies, tokens nem corpos de resposta. Para diagnóstico de transporte, use `debug_transport_frame_in` com cautela: ele expõe metadados de quadro, não credenciais.

## Retry

`retryOperation()` aplica backoff com jitter a operações idempotentes. Requisições de login **não** são repetidas por padrão: uma resposta 429 no envio de credenciais é devolvida imediatamente como `ClientThrottledError`. O retry de login é estritamente opt-in e limitado ao envio de credenciais — nunca a logout, desafios ou criação de conta.

`ClientThrottledError.retryAfter` traz a espera declarada pelo servidor em segundos quando a resposta envia um header `Retry-After` válido (delta-seconds ou HTTP-date), e `null` caso contrário. O 429 do envio de credenciais não traz esse header: nesse caso aplique um cooldown próprio (minutos, não segundos) antes de qualquer nova tentativa — repetir na hora só alimenta o gate de risco descrito em [Autenticação](./authentication.md#limites-observados).

```ts
import { isRetryableSendError, parseRetryAfterMs, retryOnThrottle, retryOperation } from 'igrafy'

await retryOperation(() => client.users.info('123'), {
    maxAttempts: 3,
    retryDelayMs: 500,
    isRetryable: isRetryableSendError
})

console.log(parseRetryAfterMs('3')) // 3000
await retryOnThrottle(() => client.users.info('123'), { maxAttempts: 2 })
```

`parseRetryAfterMs`, `throttleDelayMs`, `retryOnThrottle` e `redactThrottleContext` são exportados pelo bundle principal (`igrafy`) por meio de `src/core`. O logging do retry usa apenas `status`, `endpoint`, `attempt`, `delayMs` e `retryAfter` — nunca senha, token ou corpo. Requisições de login não devem ser repetidas automaticamente sem política explícita e consentimento do operador.

## Sanitização MCP

Erros devolvidos ao MCP passam por `sanitizeMcpText`, que remove quebras de linha e identificadores longos. Ferramentas com falha retornam `isError: true` em vez de lançar exceção para o transporte.
