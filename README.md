# igrafy

> Organização: **TheKingDevs** · Autor: **Alisson .F `<MRX>`**

Cliente TypeScript para a API privada do Instagram com **realtime MQTToT/FBNS integrado**. A API pública foi desenhada no estilo do [zapo-js](https://github.com/vinikjkkj/zapo): um cliente fino, tipado por eventos, com coordenadores em getters e um método unificado `send(to, content, options?)`.

> **Aviso:** use esta biblioteca apenas com contas próprias ou com autorização explícita. Respeite os termos de uso do Instagram e a legislação aplicável.

## Requisitos

- Node.js `>= 20.9` (usa `fetch`, `node:crypto`, `node:net`, `node:tls` e `node:zlib`)
- TypeScript `>= 5` para consumir as declarações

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
import { MemorySessionStore } from 'igrafy'

const store = new MemorySessionStore()
const client = new IGClient({ sessionStore: store })
```

## Enviando mensagens

A forma recomendada é o `send` unificado, com conteúdo discriminado por `type`:

```ts
await client.send({ threadId: 17895501382073904 }, { type: 'text', text: 'Oi!' })

await client.send({ userId: 123456789 }, {
    type: 'reply',
    text: 'Resposta',
    quote: { id: '18012345678901234', clientContext: 'ctx-anterior' }
})

await client.send({ threadId: 17895501382073904 }, {
    type: 'image',
    media: './foto.jpg',
    caption: 'legenda opcional'
})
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

Opções de envio estilo zapo:

```ts
await client.send(to, { type: 'text', text: 'Oi' }, {
    clientContext: 'idempotency-key',
    ackTimeoutMs: 15_000,
    maxAttempts: 3,
    retryDelayMs: 500,
    quiet: false
})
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

Eventos usam `snake_case` e namespaces por coordenador, seguindo o estilo zapo-js. A interface `IGClient<TPluginEvents>` permite estender o mapa de eventos com eventos de plugins.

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

Também não existe um comando `recognigEffect` no `@aiograpi/`. O efeito visual mais próximo no Direct é a reação com emoji, então `recognigEffect()` é um alias documentado de `reactionEffect()`:

```ts
await client.reactionEffect(threadId, '18012345678901234', '🔥')
await client.recognigEffect(threadId, '18012345678901234', '🔥')
```

Esses fluxos vivem em `src/application/use-cases` e são expostos como getters (`client.markOnlineUseCase`, `client.typingEffectUseCase`, `client.reactionEffectUseCase`) para quem quiser compor a lógica.

## Requisições de baixo nível

```ts
const json = await client.request('users/self/info/')
const bruto = await client.lowlevel.request('direct_v2/inbox/', { params: { limit: 5 } })
```

Corpos POST são assinados como `signed_body=SIGNATURE.<json codificado>` por padrão. Use `{ signed: false }` quando o endpoint exigir corpo JSON puro.

O helper geral `expose()` (equivalente ao `qe/expose/` do aiograpi) também está disponível:

```ts
await client.expose()
await client.general.expose()
```

## Arquitetura

```text
src/
  core/            primitives compartilhados (retry) usados pela application
  domain/          entidades, erros e portas de domínio
  types/           barrel público dos tipos de domínio
  application/     coordenadores, portas e casos de uso (presença, digitação, reações)
  infrastructure/  adaptadores HTTP, sessão, mídia, logging, realtime e config
  realtime/        fachada pública do transporte MQTToT/FBNS
  utils/           ids, JSON, random, tempo, validação e streams
  shared/          alias de compatibilidade para os utilitários públicos
  client/          raiz de composição (IGClient), helpers e barrel público
```

A dependência aponta sempre para dentro: `domain` não conhece `application`, `application` não conhece `infrastructure`, e `client` compõe tudo. Todos os exports são nomeados; não existem `enum`s nem exports default.

## Exemplos

Os exemplos executáveis estão em [`examples/`](./examples):

- `basic.ts`: login por `sessionid` e envio de texto
- `reply-audio.ts`: resposta encadeada e áudios de arquivo/URL
- `realtime.ts`: conexão MQTToT/FBNS e eventos de mensagem, digitação e push
- `stickers.ts`: upload e envio de cutout stickers

## Scripts

```bash
npm run typecheck
npm test
npm run format
npm run build
```

O build gera CommonJS em `dist`, ESM em `dist/esm` e declarações em `dist`.

## Convenções de contribuição

- Branchs semânticas: `feat/...`, `fix/...`, `docs/...`, `refactor/...`, `test/...`, `chore/...`
- Commits convencionais agrupados por contexto (`feat: adicionar coordenador de threads`), não commits atômicos por arquivo
- Clean code e Clean Architecture, sem `enum` e sem exports default
- Prettier: aspas simples, sem ponto e vírgula, 4 espaços, largura 100
