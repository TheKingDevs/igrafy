# Cadastro (signup)

`client.signupFlow` permite validar dados antes de criar uma conta. As
checagens não exigem login. O cadastro completo via CAA cria uma conta real e
não é coberto por um exemplo executável.

## Configuração e checagens

```ts
const config = await client.signupFlow.getSignupConfig()

const usuario = await client.signupFlow.checkUsername('meu_usuario')
const email = await client.signupFlow.checkEmail('email@example.com')
const telefone = await client.signupFlow.checkPhoneNumber('+5511999999999')
const idade = await client.signupFlow.checkAgeEligibility(6, 12, 1990)
```

| Método                                  | Retorno      | Descrição                   |
| --------------------------------------- | ------------ | --------------------------- |
| `getSignupConfig()`                     | `JsonRecord` | Configuração do fluxo       |
| `checkUsername(username)`               | `JsonRecord` | Disponibilidade do username |
| `checkEmail(email)`                     | `JsonRecord` | Validade/uso do e-mail      |
| `checkPhoneNumber(phone)`               | `JsonRecord` | Validade/uso do telefone    |
| `checkAgeEligibility(day, month, year)` | `JsonRecord` | Elegibilidade por idade     |

`checkAgeEligibility` recebe dia, mês e ano nessa ordem.

## Verificação de e-mail

```ts
await client.signupFlow.sendVerifyEmail('email@example.com')
await client.signupFlow.checkConfirmationCode('123456', 'email@example.com')
```

## CAA e desafios

O fluxo CAA é exposto por métodos de baixo nível como `signupCaaEmail`,
`caaRegGraphql`, `caaRegAsyncAction`, `challengeCodeOrRaised`,
`challengeBloksRedirectDismiss` e `fbDtsg`/`fetchFbDtsg`. Ele depende de
cookies, tokens e tratamento de challenge; use apenas com consentimento e uma
conta de teste.

> O igrafy não automatiza a aceitação de termos nem contorna desafios. Respeite
> os limites e as políticas da plataforma.

## Exemplo completo

Veja [`examples/autenticacao/exemplos/checagem-de-cadastro.ts`](../examples/autenticacao/exemplos/checagem-de-cadastro.ts).
