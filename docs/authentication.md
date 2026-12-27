# Autenticação

## Login por sessão (recomendado para bots)

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionStore: 'memory', realtime: { autoConnect: false } })
await client.loginBySessionId(process.env.IG_SESSION_ID!)
```

Use `IG_SESSION_ID` por variável de ambiente. Nunca coloque o valor no código nem em logs.

## Login por link assistido (Chrome/WebView/app)

Para usuários que não querem fornecer senha ao bot, a lib pode gerar um link de login. O ponto importante: **um link aberto em um navegador externo comum não consegue entregar cookies de `instagram.com` para a lib automaticamente**. A captura da sessão precisa acontecer em um componente controlado pelo integrador.

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({ sessionStore: 'json', sessionPath: './sessao.json' })

const link = client.createLoginLink({
    expiresInMs: 10 * 60_000
    // loginUrl: 'https://www.instagram.com/accounts/login/', // padrão
    // callbackUrl: 'https://meuapp.com/ig-auth/callback',   // opcional
})
console.log(link.url) // mostre ao usuário

// Depois que seu WebView/app capturar a sessão:
await client.completeLoginLink(link.id, { sessionId: process.env.IG_SESSION_ID! })
// ou: await client.completeLoginLink(link.id, { cookies: { sessionid, ds_user_id, csrftoken } })
// ou: await client.completeLoginLink(link.id, { settings: exportedSettings })
```

Estratégias suportadas:

- **Chrome/WebView embutido (recomendado para apps/bots com UI):** abra `link.url`, deixe o usuário fazer login no Instagram e capture cookies da sessão no WebView. Envie `sessionid` (ou cookies/settings) para `completeLoginLink`.
- **Navegador externo (Chrome comum):** mostre `link.url` para o usuário entrar, mas a conclusão precisa de uma ação manual assistida — por exemplo, extensão interna, copiar `sessionid` de ferramenta de dev, ou fluxo do próprio integrador. A lib não lê cookies do Chrome do usuário.
- **Backend/próprio site:** use `callbackUrl` para seu app saber qual `authId` concluir; o backend só deve aceitar a sessão por HTTPS, expirar rápido e usar o `id` uma vez.

Métodos relacionados: `createLoginLink`, `getLoginLink`, `cancelLoginLink`, `completeLoginLink`. Os métodos existentes (`login`, `loginBySessionId`, `importSettings`) continuam funcionando.

O `sessionid` é aceito nas duas formas: como o cookie é emitido, com separadores `%3A` (o que Cookie-Editor/DevTools mostram), ou decodificado, com `:` literal. A biblioteca normaliza para a forma emitida antes de guardar. Se mesmo assim a validação responder `login_required`, não é formato: o Instagram rejeitou aquela sessão web na API privada do app — acontece com sessão recém-criada no navegador. Nesse caso, conclua qualquer verificação no app oficial e capture uma sessão nova; não adianta recodificar o mesmo valor.

## Login por senha

> **Limite atual do servidor (veredito de 27/12/2026):** o caminho abaixo é o
> fluxo CAA/Bloks vigente do app — não é uma rota legada. Mesmo assim, sem
> atestação real de aparelho, o Instagram tende a responder HTTP 429 já no
> envio das credenciais, antes de avaliar a senha. Para uso contínuo, o
> caminho recomendado é importar uma sessão obtida na superfície oficial
> (login por sessão, acima). Detalhes em
> [Limites observados](#limites-observados).

```ts
await client.login(process.env.IG_TEST_USER!, process.env.IG_TEST_PASS!)
console.log(client.state) // 'logged_in'
```

O fluxo segue esta ordem:

1. `authFlow.usdidRegister()` — identidade do dispositivo com chave P-256.
2. `caaLoginPrepare(email)` — `process_client_data_and_redirect`.
3. `authExtra.attestation(deviceToken)` — keystore Android.
4. `caaOAuthTokenFetch(...)` — quando há `aac`.
5. `launcher/sync/` — chave pública de criptografia da senha.
6. `caaLoginSendRequest(...)` — envelope da senha; **uma única tentativa**.
7. Fallback `accounts/login/` apenas quando o payload contém `CAA_LOGIN_FALLBACK:`.

Após o sucesso, feeds `reels_tray` e `timeline` são aquecidos de forma tolerante a falha.
O mesmo aquecimento pode ser chamado depois com `client.loginFlow()`, e o
feed inicial com `client.getTimelineFeed({ reason, maxId, seenPosts })`
(paginação reutiliza os ids vistos nas respostas anteriores do processo).

Se o preflight falhar, `client.lastUsdidRegistrationOutcome()` devolve o
diagnóstico sanitizado do registro de dispositivo (`attempted`,
`registered`, `alreadyRegistered`, código de erro GraphQL, status HTTP e
tipo de erro, sem a mensagem do servidor). Erros de login também carregam
esse resumo em `caaInitialOutcome`, junto de `preflight_stage`. Quando a
resposta de credenciais não emite sessão, o mesmo resumo traz `send` (e
`retry_send` se o retry após o fallback legado também não emitir) só com
flags de presença e enums fechados — status, `error_type`, challenge,
checkpoint, segundo fator, âncoras de tela, marcadores `CAA_*`,
`fallback_marker_present` e presença de campos de sessão por nome
(`login_response_present`, `authorization_present`, `sessionid_present`,
`ds_user_id_present`, `logged_in_user_present`) — e `final_leg` (`caa`
ou `legacy`) nomeando a perna que produziu o erro final, sem reter
valores nem corpos do payload. Sessão extraível no payload (autorização
ou cookie de sessão) conclui o login mesmo que o mesmo payload também
referencie um marcador de fallback; o marcador só manda quando não há
sessão nem segundo fator.
Para
inspecionar ou substituir a identidade guardada, use
`client.authFlow.getUsdidSettings()`/`setUsdidSettings()`.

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

### Aprovar em outro dispositivo (correspondência de números)

Quando a conta usa "aprovar em outro dispositivo", escolha o canal `AFAD`. O
servidor devolve um número que deve ser tocado no aparelho que recebeu a notificação:

```ts
import { TwoFactorRequired } from 'igrafy'

try {
    await client.login(usuario, senha, '', { twoFactorMethod: 'AFAD' })
} catch (error) {
    if (error instanceof TwoFactorRequired) {
        const twoStep = error.data?.two_step as Record<string, unknown> | undefined
        console.log(`Toque no número ${twoStep?.number_match} no seu outro dispositivo`)
        const result = await client.awaitTwoFactorApproval({ timeoutMs: 120_000 })
        if (!result.logged_in) console.log(result.reason)
    } else {
        throw error
    }
}
```

Algumas contas são roteadas do `entrypoint_async` direto para a aprovação, sem
tela de código e sem seletor de método: nesse caso as opções expõem
`screen: 'approve_from_another_device'` e `methods: ['AFAD']`, e selecionar
`AFAD` abre a tela de aprovação com os parâmetros que o próprio entrypoint
encadeou ao app de aprovação, devolvendo `number_match` como no caminho pelo
seletor. Pedir `SMS`/`EMAIL` nesse estado retorna `unavailable` com
`gate: 'direct_approval_only'`, sem emitir pedido ao seletor que o servidor
não ofereceu e sem declarar tela de código; `AFAD` continua selecionável na
mesma tentativa. Uma âncora de aprovação sem mapa de parâmetros encadeado a
ela não basta: a navegação para no gate `code_entry_context`, sem emprestar
parâmetros de outra ação.

`TwoFactorRequired.data.two_step` expõe `screen`, `methods` e `number_match`.
`awaitTwoFactorApproval()` consulta a ação assíncrona embutida na própria tela
de aprovação, com os parâmetros encadeados a ela e atualizados a cada
resposta — a tela de aprovação nunca é reaberta como consulta. Os parâmetros
são montados como nas demais etapas do segundo fator: literais mantêm o tipo
descrito pela tela, valores que a tela espera do cliente (como `aac` e
identificadores do aparelho) são supridos da sessão e contexto/identificador
da tela só completam o que a ação não encadeou. O resultado traz
`approval_poll` sanitizado (desfecho fechado como `approved`, `denied`,
`expired`, `poll_action_missing` ou `timeout`, número de consultas, tipo e
sufixo fechados da ação retida, `candidate_usable`/`ambiguous` e
`candidate_kinds` fechados descrevendo o candidato da tela mais recente,
presença de parâmetros por chave conhecida e flags de presença da tela, sem
valores de parâmetros nem contextos).
Se a tela inicial não embutir uma ação de consulta utilizável — inclusive
quando os parâmetros encadeados a ela exigem avaliação de expressão no
cliente que esta biblioteca não reproduz — a espera para de imediato com
`poll_action_missing` em vez de invocar a ação incompleta ou repetir pedidos
às cegas. Durante a espera, uma resposta que reembute um candidato da
família de aprovação continua sendo tela de espera mesmo quando esse novo
candidato não é invocável ou empata com outro: a ação utilizável já retida
segue consultando até aprovação, negação, expiração, challenge ou timeout,
sem parar como tela alterada após uma única consulta. Os parâmetros do seletor de método ficam retidos durante a espera,
então outro canal, como `SMS`, continua selecionável na mesma tentativa
depois de uma espera sem ação utilizável, rejeitada ou expirada.
Para `EMAIL` ou `SMS`, selecione o canal e submeta o código recebido pelo
mesmo cliente, sem repetir a senha:

```ts
try {
    await client.login(usuario, senha)
} catch (error) {
    if (error instanceof TwoFactorRequired) {
        const selection = await client.selectTwoFactorMethod('SMS')
        if (selection.screen === 'code_entry') {
            const codigo = await pedirCodigoAoUsuario()
            const result = await client.submitTwoFactorCode(codigo)
            if (!result.logged_in) console.log(result.gate ?? result.reason)
        }
    } else {
        throw error
    }
}
```

`client.submitTwoFactorCode(codigo)` (também em `client.auth`) roda no mesmo
fluxo que o `login()` deixou pendente e persiste a sessão quando o código é
aceito. `client.authFlow` é essa mesma instância compartilhada — nunca um
fluxo separado —, então `client.authFlow.caaSubmitSelectedTwoFactorCode(codigo)`
continua equivalente para quem já usa a superfície de baixo nível do fluxo.
Também é possível passar `{ twoFactorMethod: 'EMAIL' }`/`'SMS'` ao `login`
para já abrir a tela de código, ou repetir `login` com `verificationCode`. A seleção só devolve a tela `code_entry` quando há um
contexto de envio utilizável retido — o da própria tela de código ou, sem ele,
o que a resposta da seleção já carregava para a ação de envio. Sem esse
contexto, a seleção devolve `unavailable` com `gate: 'submit_context'`, flags
de presença da seleção e da tela, método e métodos preservados, e os
parâmetros do seletor continuam retidos para escolher outro canal na mesma
tentativa. Enviar um código sem contexto pendente também retorna esse
diagnóstico nomeado, sem emitir pedido; trocar de canal descarta o contexto
do canal anterior.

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

`client.signup` e `client.authExtra` também expõem o fluxo de challenge em
etapas: `challengeApi()`, `challengeCaptcha()`, `challengeFlow()`,
`challengeSubmitPhoneNumber()`, `challengeVerifySmsCaptcha()`,
`handleChallengeResult()`, `challengeResolveSimple()` e
`challengeResolveContactForm()`. Etapas que exigem ação manual — selfie,
checkpoint web ou formulário de nova senha
(`challengeResolveNewPasswordForm()`) — falham com erro claro para serem
concluídas no app ou no fluxo web oficial, sem inventar dados. Helpers
Bloks: `bloksApp()`, `bloksAsyncAction()`, `bloksGraphqlApp()`,
`bloksChallengeTakeChallenge()` e `bloksFxcalLinkReelsShare()`.

Captcha pode ser resolvido por um handler: defina com
`client.setCaptchaHandler(handler)` (vale para os próximos logins e tem
precedência sobre a opção `captchaHandler` do construtor; handler por
chamada em `login(..., { captchaHandler })` continua vencendo), limpe com
`client.setCaptchaHandler(null)` e resolva um desafio isolado com
`client.captchaResolve({ siteKey, pageUrl })`. Quando o login é
interrompido por um desafio de captcha e o handler devolve um token, a
tentativa é repetida uma vez com o token em `captcha_token` nos
parâmetros de cliente do `send_login_request`; sem captcha, o campo não
é enviado.

## Cadastro

`client.signupFlow` expõe `getSignupConfig`, `checkUsername`, `checkEmail`, `checkPhoneNumber`, `checkAgeEligibility`, `sendVerifyEmail`, `checkConfirmationCode`, `caaRegAsyncAction`, `challengeCodeOrRaised`, `fbDtsg` e `signupCaaEmail`.

## Estado e logout

```ts
client.on('auth', (state) => console.log('autenticação', state))
const credentials = client.getCredentials()
await client.logout()
```

`getCredentials()` devolve um resumo da sessão sem expor senha nem tokens em claro em logs. `logout()` limpa o store e emite o motivo `client_logout`.

`client.relogin()` revalida a sessão guardada e a devolve se ainda estiver
válida; se tiver expirado, exige a senha de novo
(`client.relogin(senha)`) — senhas nunca são persistidas. Identidade atual:
`client.authorization()`, `client.cookieDict()`, `client.token()`,
`client.rankToken()` e `client.device()` (não registre os valores em log).

## Smoke ao vivo

Para validar uma conta real sem escrever nada, rode o smoke somente
leitura: uma única tentativa de login (sem retry de throttle e sem o
fluxo pós-login automático), depois perfil → timeline → inbox, nessa
ordem. Em 429/challenge ele para na etapa atual e reporta o desfecho em
JSON sanitizado — sem usuário, ids, proxy ou segredos. A sessão persiste
em arquivo `0600` fora do git (`IG_SESSION_PATH`, padrão
`.session/smoke-session.json`) e a identidade do aparelho é reaproveitada
entre execuções. `IG_HTTP_TRANSPORT` aceita `fetch` ou `native-http2`
(padrão, recomendado para login); o proxy vem do ambiente
(`NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`/`HTTP_PROXY`, com `NO_PROXY`) e
`allowPrivateHosts` fica desligado:

```bash
IG_SESSION_PATH=.session/smoke-session.json IG_HTTP_TRANSPORT=native-http2 NODE_USE_ENV_PROXY=1 IG_TEST_USER=... IG_TEST_PASS=... npm run example -- examples/autenticacao/exemplos/smoke-ao-vivo.ts
# ou, com uma sessão já válida (sem enviar senha):
IG_SESSION_PATH=.session/smoke-session.json IG_HTTP_TRANSPORT=native-http2 NODE_USE_ENV_PROXY=1 IG_SESSION_ID=... npm run example -- examples/autenticacao/exemplos/smoke-ao-vivo.ts
```

O login paceia as requisições de forma aleatória (750–3750ms por padrão)
quando a resposta anterior terminou há menos de 1s, e o fluxo pós-login
(tray→timeline) tem pacing próprio configurável em `postLoginDelayRange`
ou desligável por chamada com `{ postLoginFlow: false }`. Se o fluxo
pós-login cair em challenge, `postLoginChallengeHandler` (opção do
cliente ou da chamada) pode fornecer o código uma única vez; sem handler,
o erro sobe — nenhum código é inventado.

## Limites observados

### A rota de senha não é legada

O login por senha desta biblioteca usa o fluxo CAA/Bloks atual do app
(`send_login_request`), o mesmo adotado pelos clientes alternativos da API
privada desde a migração de setembro de 2026. A rota legada é
`accounts/login/`, que aqui só aparece como fallback quando o próprio
servidor o pede (`CAA_LOGIN_FALLBACK:`). Trocar de rota não resolve o limite
descrito abaixo: relatos públicos de outros clientes completos da API
privada registram o mesmo HTTP 429 no envio de credenciais.

### Por que o servidor responde 429

Em 29/11/2026, `client_data`, attestation, `oauth-token` e `launcher-sync`
responderam HTTP 200; `send_login_request` respondeu HTTP 429. Em
27/12/2026 o mesmo 429 se repetiu em duas contas distintas. O padrão é um
gate de risco **antes** de avaliar a credencial — a senha nem chega a ser
conferida. Os fatores conhecidos, em conjunto:

- **Atestação de aparelho ausente de verdade:** a etapa de keystore declara
  a ausência (`errors: [-1013]`, `signed_nonce`/`key_hash` vazios) e não há
  Play Integrity real por trás. Uma biblioteca rodando fora do aparelho não
  tem como produzir essa prova.
- **Reputação do IP** de onde a tentativa parte.
- **Fingerprint sintético compartilhado:** o perfil de aparelho declarado é
  o mesmo para todos os usuários da biblioteca, o que o servidor consegue
  reconhecer como tráfego não oficial.
- **Transporte:** a pilha HTTP não é a do app oficial.

Variar o payload no chute não muda esse quadro — identidade fresca e
formato enxuto do envio já foram testados e responderam igual. O que pode
mudar o resultado é o estado externo (rede, reputação, tempo), não o formato
da requisição.

### O que funciona hoje

- **Sessão obtida na superfície oficial e importada** (login por sessão ou
  link assistido, acima): é o caminho recomendado e provado ao vivo.
- **Login por senha quando o servidor aceita:** o fluxo está completo
  (incluindo 2FA), mas a aceitação depende do gate acima e não é garantida.
- Não existe alternativa sem senha que entregue uma sessão do app: código
  por e-mail/SMS só destrava checkpoint **depois** de um login por senha
  aceito, e fluxos web/OAuth não emitem sessão da API privada.

Ao receber 429 (`ClientThrottledError`), não repita o login em seguida:
cada nova tentativa alimenta o gate. Aguarde, conclua qualquer verificação
no app oficial e prefira importar uma sessão nova. Veja também
[FAQ](./faq.md) e [Tratamento de erros](./error-handling.md).
