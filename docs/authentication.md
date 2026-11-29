# Autenticação

## Login por sessão (recomendado para exemplos)

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionStore: 'memory', realtime: { autoConnect: false } })
await client.loginBySessionId(process.env.IG_SESSION_ID!)
```

Use `IG_SESSION_ID` por variável de ambiente. Nunca coloque o valor no código nem em logs.

## Login por senha

```ts
await client.login(process.env.IG_TEST_USER!, process.env.IG_TEST_PASS!)
console.log(client.state) // 'logged_in'
```

O fluxo segue a ordem da implementação de referência:

1. `authFlow.usdidRegister()` — identidade do dispositivo com chave P-256.
2. `caaLoginPrepare(email)` — `process_client_data_and_redirect`.
3. `authExtra.attestation(deviceToken)` — keystore Android.
4. `caaOAuthTokenFetch(...)` — quando há `aac`.
5. `launcher/sync/` — chave pública de criptografia da senha.
6. `caaLoginSendRequest(...)` — envelope da senha; **uma única tentativa**.
7. Fallback `accounts/login/` apenas quando o payload contém `CAA_LOGIN_FALLBACK:`.

Após o sucesso, feeds `reels_tray` e `timeline` são aquecidos de forma tolerante a falha.

## Verificação em duas etapas

`client.login()` rejeita com `TwoFactorRequired` quando o Instagram exige código. Continue o fluxo com `client.authFlow`:

```ts
import { TwoFactorRequired } from 'igrafy'

try {
    await client.login(usuario, senha)
} catch (error) {
    if (error instanceof TwoFactorRequired) {
        await client.authFlow.twoFactorEntryPoint()
        await client.authFlow.twoFactorMethodPicker()
        await client.authFlow.selectTwoFactorMethod('totp')
        await client.authFlow.enterTotpCode(codigo)
    } else {
        throw error
    }
}
```

Métodos disponíveis: `twoFactorEntryPoint`, `twoFactorMethodPicker`, `selectTwoFactorMethod`, `enterTotpCode`, `enterBackupCode`, `verifyTwoFactorCode`, `caaResolveTwoFactor`, `caaProcessClientData`, `caaOAuthTokenFetch`, `totpGenerateSeed`, `totpEnable`, `totpDisable`.

## TOTP local

```ts
import { generateTotp } from 'igrafy'

const code = generateTotp('JBSWY3DPEHPK3PXP')
const deterministic = generateTotp('JBSWY3DPEHPK3PXP', 1_700_000_000)
```

Também disponível como `client.authExtra.generateTotp(secret, timestampSeconds?)`.

## Challenge e recuperação

```ts
await client.authExtra.preLoginFlow()
await client.authExtra.challengeResolve(url, { choice: 1 })
await client.authExtra.challengeReset(url)
await client.authExtra.forgotPassword(email)
await client.authExtra.changePassword(senhaAntiga, senhaNova)
await client.authExtra.bloksAction('com.bloks.www.ig.challenge.redirect.async', {})
```

## Cadastro

`client.signupFlow` expõe `getSignupConfig`, `checkUsername`, `checkEmail`, `checkPhoneNumber`, `checkAgeEligibility`, `sendVerifyEmail`, `checkConfirmationCode`, `caaRegAsyncAction`, `challengeCodeOrRaised`, `fbDtsg` e `signupCaaEmail`.

## Estado e logout

```ts
client.on('auth', (state) => console.log('autenticação', state))
const credentials = client.getCredentials()
await client.logout()
```

`getCredentials()` devolve um resumo da sessão sem expor senha nem tokens em claro em logs. `logout()` limpa o store e emite o motivo `client_logout`.

## Limites observados

Em 29/11/2026, `client_data`, attestation, `oauth-token` e `launcher-sync` responderam HTTP 200; `send_login_request` respondeu HTTP 429. Isso é um limite externo do Instagram, não uma divergência de fluxo. Veja [FAQ](./faq.md).
