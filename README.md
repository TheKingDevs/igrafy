# igrafy

> Organização: **TheKingDevs** · Autor: **Alisson .F `<MRX>`**

Cliente TypeScript para a API privada do Instagram com **realtime MQTToT/FBNS integrado**. A API pública é um cliente fino, tipado por eventos, com coordenadores expostos como getters e um método unificado `send(to, content, options?)`.

> **Aviso:** use esta biblioteca apenas com contas próprias ou com autorização explícita. Respeite os termos de uso do Instagram e a legislação aplicável.

## Requisitos

- Node.js `>= 20.9` (usa `fetch`, `node:crypto`, `node:net`, `node:tls` e `node:zlib`)
- TypeScript `>= 5` para consumir as declarações
- Opcional: `node:sqlite` (Node `>= 22.5` com flag, `>= 22.13` sem flag) para o store SQLite

Não há dependências de runtime.

## Instalação

```bash
npm install igrafy
```

## Login e sessão

```ts
import { IGClient } from 'igrafy'

const client = new IGClient({
    sessionPath: './sessao.json',
    locale: 'pt_BR',
    country: 'BR',
    countryCode: 55,
    realtime: { autoConnect: false }
})

await client.login('usuario', 'senha')
// ou, sem precisar de senha:
await client.loginBySessionId(process.env.IG_SESSION_ID!)
```

Se `sessionPath` ou `sessionStore` for informado, cookies, tokens, `authorization`, estado FBNS e últimos UUIDs são persistidos automaticamente. Sem isso, a sessão vive apenas em memória.

```ts
import { createSessionStore, MemorySessionStore } from 'igrafy'

// JSON em disco.
const jsonClient = new IGClient({ sessionStore: 'json', sessionPath: './sessao.json' })

// SQLite em disco (sem dependência externa; usa node:sqlite quando disponível).
const sqliteClient = new IGClient({ sessionStore: 'sqlite', sessionPath: './sessao.db' })

// Store customizado ou em memória.
const store = new MemorySessionStore()
const client = new IGClient({ sessionStore: store })
const sameStore = createSessionStore(store)
```

O store SQLite é detectado em runtime. Em versões de Node sem `node:sqlite`, ele faz fallback para JSON quando há caminho e para memória quando não há. Configurações também podem ser exportadas e restauradas sem rede:

```ts
const settings = client.exportSettings()
await client.importSettings(JSON.stringify(settings))
client.setDevice({ model: 'Pixel 9' })
client.setLocale('pt_BR')
client.setCountry('BR', 55)
client.setTimezoneOffset(-3 * 3600)
client.setUuids({ uuid: 'uuid-personalizado' })
client.setProxy('http://usuario:senha@proxy:8080')
```

## Enviando mensagens

A forma recomendada é o `send` unificado, com conteúdo discriminado por `type`:

```ts
await client.send({ threadId: 17895501382073904 }, { type: 'text', text: 'Oi!' })

await client.send(
    { userId: 123456789 },
    {
        type: 'reply',
        text: 'Resposta',
        quote: { id: '18012345678901234', clientContext: 'ctx-anterior' }
    }
)

await client.send(
    { threadId: 17895501382073904 },
    {
        type: 'image',
        media: './foto.jpg',
        caption: 'legenda opcional'
    }
)
```

Também há helpers explícitos para os casos mais comuns:

```ts
await client.sendText({ threadId }, 'Mensagem simples')
await client.sendReply({ threadId }, mensagem, 'Respondendo')
await client.sendAudioFromFile({ threadId }, './voz.m4a')
await client.sendAudioFromURL({ threadId }, 'https://exemplo.com/voz.mp3')
await client.sendImageFromFile({ threadId }, './foto.jpg')
await client.sendVideoFromURL({ threadId }, 'https://exemplo.com/video.mp4')
await client.upload('./voz.m4a', { type: 'audio' })
```

As mesmas operações também existem como funções nomeadas, para quem prefere importar apenas o helper:

```ts
import { send, sendReply, sendAudioFromFile, sendAudioFromURL } from 'igrafy'

await send(client, { threadId }, { type: 'text', text: 'Oi' })
await sendReply(client, { threadId }, mensagem, 'Resposta')
await sendAudioFromFile(client, { threadId }, './voz.m4a')
await sendAudioFromURL(client, { threadId }, 'https://exemplo.com/voz.mp3')
```

### Stickers recortados (cutout)

O fluxo do Python (`photo_upload_to_cutout_sticker` + `direct_send_cutout_sticker`) também está disponível:

```ts
await client.sendStickerFromFile({ threadId }, './sticker.png')
await client.sendStickerFromURL({ threadId }, 'https://exemplo.com/sticker.png', {
    useAiDetection: true
})

// Reutilize um sticker já configurado.
const { stickerPk } = await client.uploadSticker('./sticker.png')
await client.sendCutoutSticker({ threadId }, stickerPk)

const tray = await client.stickerTray()
```

Por padrão, `uploadSticker` usa `manualBox: [0, 0, 1, 1]` (bypassa a detecção de assunto). Use `useAiDetection: true` para pedir a detecção automática do Instagram.

`media` aceita caminho local, URL `http(s)`, `Buffer`, `Uint8Array`, `ArrayBuffer` ou um stream legível. Para áudio, `waveform`, `durationMs`, `mimetype` e `fileName` podem ser informados em `options` ou no conteúdo.

Opções de envio:

```ts
await client.send(
    to,
    { type: 'text', text: 'Oi' },
    {
        clientContext: 'idempotency-key',
        ackTimeoutMs: 15_000,
        maxAttempts: 3,
        retryDelayMs: 500,
        quiet: false
    }
)
```

O cliente emite `message_send` com o resultado publicado, a menos que `quiet: true` seja usado.

## Mensagens, threads e reações

```ts
const threads = await client.threads.threads(20)
const thread = await client.threads.thread(17895501382073904, 50)
const mensagens = await client.threads.messages(17895501382073904, 50)

await client.message.react(17895501382073904, '18012345678901234', '❤')
await client.message.unsend(17895501382073904, '18012345678901234')
await client.message.sendSeen(17895501382073904, '18012345678901234')

const encontrados = await client.threads.search('nome')
```

As entidades `IGMessage`, `IGThread` e `IGUser` expõem métodos como `mensagem.replyWith(...)`, `mensagem.react(...)` e `mensagem.unsend()`, desde que venham de uma consulta vinculada ao cliente.

## Realtime (MQTToT) e notificações (FBNS)

```ts
const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false, fbns: true }
})

await client.loginBySessionId(process.env.IG_SESSION_ID!)
await client.connect()

client.on('message', (event) => console.log('mensagem', event))
client.on('typing', (event) => console.log('digitando', event.thread_id))
client.on('seen', (event) => console.log('visto', event.thread_id))
client.on('push', (event) => console.log('push', event.collapse_key, event.payload))
client.on('connection', (event) => console.log('conexão', event.status, event.reason))

await client.realtime.sendText(17895501382073904, 'enviado pelo MQTT')
await client.realtime.typing(17895501382073904, true)
await client.disconnect()
```

`client.connect()` conecta ao MQTToT (host `edge-mqtt.facebook.com`, keepalive `20`) e, quando `realtime.fbns` é `true`, também registra o dispositivo no FBNS (`mqtt-mini.facebook.com`). O estado de autenticação FBNS (`ck`, `cs`, `di`, `ds`, `sr`, `rc`) é salvo na sessão.

Quedas não intencionais disparam reconexão automática com backoff exponencial e jitter. Inscrições ativas (GraphQL, Skywalker, Iris e sincronização de Direct) são restauradas depois que o transporte volta. `disconnect()`, `logout()` e eventos de queda intencional não iniciam uma nova tentativa.

```ts
const client = new IGClient({
    realtime: {
        autoReconnect: true,
        maxReconnectAttempts: 5, // 0 = ilimitado
        reconnectDelayMs: 1000,
        reconnectBackoff: 2,
        reconnectJitter: 0.2,
        reconnectMaxDelayMs: 30_000
    }
})

client.on('reconnecting', (event) => console.log('reconectando', event.attempt))
client.on('reconnected', (event) => console.log('reconectado', event.attempt))
client.on('disconnected', (event) => console.log('desconectado', event.reason))
```

Eventos usam `snake_case` e namespaces por coordenador. Além de `message_send`, o cliente emite `revoke_message`, `message_reaction`, `message_seen`, `typing_start`/`typing_stop`, `media_upload` e os eventos sanitizados `raw_request`/`raw_response` para atuação de baixo nível. O catálogo completo está em [`docs/events.md`](./docs/events.md). A interface `IGClient<TPluginEvents>` permite estender o mapa de eventos com eventos de plugins.

## Presença, digitação e efeitos

O Instagram não expõe um comando MQTT chamado `mark_online`; o equivalente real é publicar o estado de foreground no tópico `102`. O `igrafy` encapsula isso:

```ts
await client.markOnline({ keepAliveTimeout: 20, refreshActiveNow: true })
await client.realtime.markOffline()

// Liga "digitando..." e desliga automaticamente após 3 segundos.
await client.typingEffect(threadId, { durationMs: 3000 })
// Use durationMs: 0 para controlar manualmente.
await client.typingEffect(threadId, { durationMs: 0 })
await client.stopTypingEffect(threadId)
```

Não existe campo nativo confirmado para efeitos de voz na API privada. A igrafy aceita os nomes da interface do Direct como aproximações locais via `voiceEffect` e permite injetar um mapper caso o campo privado seja confirmado; veja [`docs/messaging.md`](./docs/messaging.md). O efeito visual disponível no Direct é a reação com emoji:

```ts
await client.reactionEffect(threadId, '18012345678901234', '🔥')
```

Esses fluxos vivem em `src/application/use-cases` e são expostos como getters (`client.markOnlineUseCase`, `client.typingEffectUseCase`, `client.reactionEffectUseCase`) para quem quiser compor a lógica.

## Requisições de baixo nível

```ts
const json = await client.request('users/self/info/')
const bruto = await client.lowlevel.request('direct_v2/inbox/', { params: { limit: 5 } })
```

Helpers REST público e GraphQL também são expostos diretamente:

```ts
await client.publicApi.head('https://www.instagram.com/')
await client.publicApi.request('https://www.instagram.com/web/search/topsearch/', {
    params: { query: 'alisson' }
})
await client.publicApi.graphqlRequest({ username: 'alisson' }, 'hash')
await client.publicApi.docIdGraphqlRequest('doc-id', { username: 'alisson' })
await client.publicApi.topSearch('alisson')

await client.graphql.privateRequest({ fb_api_req_friendly_name: '...' })
await client.graphql.wwwRequest('ProfileQuery', { username: 'alisson' }, 'doc-id')
await client.graphql.queryRequest('ProfileQuery', 'user', {}, 'doc-id')
```

Corpos POST são assinados como `signed_body=SIGNATURE.<json codificado>` por padrão. Use `{ signed: false }` quando o endpoint exigir corpo JSON puro.

O helper geral `expose()` (equivalente ao `qe/expose/` do referência) também está disponível:

```ts
await client.expose()
await client.general.expose()
```

## Coordenadores de conteúdo

Além de Direct e realtime, o cliente expõe coordenadores tipados para as áreas REST/GraphQL mais comuns. Eles retornam registros JSON brutos ou arrays de registros, sem criar entidades opiniáticas:

```ts
const perfil = await client.account.info()
await client.account.setBiography('Desenvolvedor')
await client.users.follow(123456789)
const posts = await client.posts.userMedias(123456789, 20)
await client.posts.like('123456789_456')
await client.comments.add('123456789_456', 'Parabéns!')
const colecoes = await client.collections.list()
await client.notes.create('Olá!')
await client.stories.like('123456789')
const hashtag = await client.discovery.hashtagInfo('igrafy')
await client.notifications.set('likes', 'off')
const insights = await client.insights.account()
```

Todos os coordenadores podem ser importados de forma nomeada (`AccountCoordinator`, `UsersCoordinator`, `PostsCoordinator`, etc.). Os coordenadores de conteúdo usam `{ api, session }`; os de upload e autenticação complementar também recebem `context`.

A paridade com a implementação de referência também cobre `authFlow` (USDID, CAA/Bloks, 2FA, TOTP e attestation), `relationships`, `mediaExtras` (lives, crossposting, clipes, destaques e downloads), `musicUpload` (mídia com música), `misc` (conversão de conta, coleções, comentários, fundraiser e GraphQL extra) e `signupFlow` (cadastro CAA e challenge):

```ts
const nonce = await client.authFlow.caaLoginPrepare('usuario')
await client.relationships.follow(123456789)
await client.mediaExtras.livestreamInfo('123456789')
await client.musicUpload.photoUploadWithMusic('./foto.jpg', './audio.m4a')
await client.misc.commentInfo('123456789_456', '789')
await client.signupFlow.checkUsername('novo_usuario')
```

Para migrar código existente sem renomear chamadas, use a fachada `ReferenceClient`: ela preserva os 548 nomes da implementação de referência em `camelCase`, documenta cada método com TSDoc e delega para o coordenador correspondente.

```ts
import { IGClient, ReferenceClient } from 'igrafy'

const ref = new ReferenceClient(client)
await ref.userInfoByUsername('usuario')
await ref.mediaInfo('123456789_456')
await ref.notificationLikes('off')
```

Helpers que não são métodos do cliente, constantes, modelos e adaptadores da referência ficam no subpath `igrafy/reference` e em `ReferenceExtras`:

```ts
import { DEFAULT_APP_VERSION, IGClient, ReferenceExtras, shareCodeFromUrl } from 'igrafy'

const extras = new ReferenceExtras(client)
await extras.totpGenerateCode('segredo_base32')
shareCodeFromUrl('https://www.instagram.com/reel/ABC/?igsh=x') // 'ABC'
DEFAULT_APP_VERSION // '449.0.0.52.84'
```

O inventário completo, lado a lado com a árvore de referência, está em [`docs/auditoria-de-paridade.md`](./docs/auditoria-de-paridade.md), com anexos por módulo e por símbolo.

## Autenticação complementar e upload de mídia

`AuthExtraCoordinator` cobre fluxos que ficam fora do login principal: pré-login, TOTP, cadastro, challenge, recuperação/alteração de senha, Bloks e atestado. O TOTP é puro (RFC 6238) e não depende de relógio quando o timestamp é informado:

```ts
import { generateTotp } from 'igrafy'

const code = generateTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59) // '287082'
await client.authExtra.preLoginFlow()
await client.authExtra.sendSignupCode('+55 11 99999-9999')
await client.authExtra.signup('+55 11 99999-9999', '123456', 'usuario', 'senha')
await client.authExtra.challengeResolve(challengeUrl, { answer: '123456' })
await client.authExtra.forgotPassword('usuario@exemplo.com')
await client.authExtra.bloksAction('accounts/consent/', { consent: true })
```

`MediaUploadCoordinator` faz o upload via `rupload` e em seguida chama o `configure` correspondente. O resultado é o JSON bruto devolvido pelo Instagram:

```ts
await client.mediaUpload.photoUpload('./foto.jpg', { caption: 'Legenda' })
await client.mediaUpload.videoUpload('./video.mp4', { caption: 'Legenda' })
await client.mediaUpload.clipUpload('./clip.mp4', { hideFromFeed: true })
await client.mediaUpload.igtvUpload('./igtv.mp4', { title: 'IGTV' })
await client.mediaUpload.albumUpload(['./a.jpg', './b.jpg'], { caption: 'Álbum' })
await client.mediaUpload.photoUploadToStory('./story.jpg')
await client.mediaUpload.videoUploadToStory('./story.mp4')
const caminho = await client.mediaUpload.download('https://exemplo.com/foto.jpg', './downloads')
```

As classes também estão disponíveis nos subpaths `igrafy/auth-extra` e `igrafy/media-upload`, além do barrel principal e de `igrafy/coordinators`.

## Integração MCP

A camada `src/mcp/` expõe ferramentas, recursos e prompts MCP **sem dependências de runtime**: transportes injetados (memória, streams ou stdio), JSON-RPC 2.0 validado e delegação integral para o `IGClient` tipado. O protocolo negociado é `2025-06-18`.

```ts
import { createInMemoryMcpTransports, IGClient, IgrafyMcpClient, IgrafyMcpServer } from 'igrafy/mcp'

const igrafy = new IGClient({ sessionStore: 'memory', realtime: { autoConnect: false } })
const transports = createInMemoryMcpTransports()
const server = new IgrafyMcpServer(igrafy, transports.server)
const client = new IgrafyMcpClient(transports.client)

await client.connect()
await client.listTools()
await client.callTool('igrafy_status', {})
```

Ferramentas padrão: `igrafy_send_text`, `igrafy_list_threads`, `igrafy_profile`, `igrafy_status` e `igrafy_import_session`. O recurso `igrafy://client/status` e os prompts `igrafy_compose_message` e `igrafy_summarize_threads` não expõem cookies, tokens ou `sessionid`. Erros de execução voltam como conteúdo MCP com `isError: true` e mensagens sanitizadas; o transporte nunca imprime credenciais.

Para servir via stdio, use `createStdioMcpTransport()`. O entrypoint `dist/mcp/stdio-server.js` já inicia um servidor anônimo e aceita `igrafy_import_session`; com `IG_SESSION_PATH` ele reusa uma sessão JSON. O exemplo `examples/mcp/exemplos/servidor-stdio.ts` mostra a variante autenticada por `IG_SESSION_ID`. Todo registro é opcional: `new IgrafyMcpServer(cliente, transporte, { tools, resources, prompts })` aceita registries próprios.

## Arquitetura

```text
src/
  core/            primitives compartilhados (retry) usados pela application
  domain/          entidades, erros e portas de domínio
  types/           barrel público dos tipos de domínio
  application/     coordenadores (Direct, conteúdo, realtime), portas e casos de uso
  infrastructure/  adaptadores HTTP, sessão, mídia, logging, realtime e config
  realtime/        fachada pública do transporte MQTToT/FBNS
  utils/           ids, JSON, random, tempo, validação e streams
  shared/          alias de compatibilidade para os utilitários públicos
  client/          raiz de composição (IGClient), helpers e barrel público
  compatibility/   fachada com os nomes da referência (TSDoc e delegação)
  mcp/             servidor/cliente MCP isolados, sobre transportes injetados
```

A dependência aponta sempre para dentro: `domain` não conhece `application`, `application` não conhece `infrastructure`, e `client` compõe tudo. Todos os exports são nomeados; não existem `enum`s nem exports default.

## Exemplos

Os exemplos executáveis estão em [`examples/`](./examples), separados por área e com os arquivos dentro de `exemplos/`:

- `basico/exemplos/login-e-envio.ts`: login por `sessionid` e envio de texto
- `direct/exemplos/resposta-de-audio.ts`: resposta encadeada e áudios de arquivo/URL
- `realtime/exemplos/conexao-e-eventos.ts`: conexão MQTToT/FBNS e eventos de mensagem, digitação e push
- `stickers/exemplos/sticker.ts`: upload e envio de cutout stickers
- `sessao/exemplos/reconexao.ts`: sessão SQLite/JSON, reconexão e importação de configurações
- `compatibilidade/exemplos/alias-de-referencia.ts`: nomes da referência via `ReferenceClient`
- `paridade/exemplos/fachada-e-constantes.ts`: `ReferenceExtras`, constantes e valores enum-like da referência
- `autenticacao/exemplos/login-caa.ts`: etapas do login CAA com TSDoc
- `mcp/exemplos/servidor-stdio.ts`: servidor MCP via stdio com sessão do ambiente
- `mcp/exemplos/cliente-em-memoria.ts`: cliente e servidor MCP conectados em memória

## Scripts

```bash
npm run typecheck
npm test
npm run format
npm run build
```

O build gera CommonJS em `dist`, ESM em `dist/esm` e declarações em `dist`. A metodologia e o resultado da auditoria de paridade estão em [`docs/paridade.md`](./docs/paridade.md).

## Convenções de contribuição

- Branchs semânticas: `feat/...`, `fix/...`, `docs/...`, `refactor/...`, `test/...`, `chore/...`
- Commits convencionais agrupados por contexto (`feat: adicionar coordenador de threads`), não commits atômicos por arquivo
- Clean code e Clean Architecture, sem `enum` e sem exports default
- Prettier: aspas simples, sem ponto e vírgula, 4 espaços, largura 100
