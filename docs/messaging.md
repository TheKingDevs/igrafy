# Mensagens

## Envio unificado

`client.send(destinatário, conteúdo, opções?)` aceita texto ou um objeto discriminado por `type`.

```ts
const threadId = process.env.IG_THREAD_ID!

await client.send(threadId, 'Texto simples')
await client.send(threadId, { type: 'text', text: 'Texto explícito' })
await client.send(threadId, { type: 'reply', text: 'Resposta', quote: 'msg-123' })
await client.send(threadId, { type: 'image', media: './foto.jpg', caption: 'Legenda' })
await client.send(threadId, { type: 'reaction', emoji: '❤️', target: 'msg-123' })
await client.send(threadId, { type: 'revoke', target: 'msg-123' })
```

## Destinatários (`IGRecipient`)

| Forma | Exemplo |
|---|---|
| Thread id | `'123456'` ou `123456` |
| Usuário | `{ userId: '123' }` |
| Vários usuários | `{ userIds: ['1', '2'] }` |
| Thread com contexto | `{ id: 'msg-1', threadId: '123', clientContext: 'ctx' }` |

Se não houver thread, o cliente cria uma conversa com os usuários informados.

## Conteúdo (`IGSendMessageContent`)

| `type` | Campos | Descrição |
|---|---|---|
| `text` | `text` | Texto simples |
| `reply` | `text`, `quote` | Resposta a mensagem/id/`client_context` |
| `image`, `video`, `audio`, `document` | `media`, `mimetype`, `fileName`, `caption`, `waveform`, `durationMs`, `width`, `height`, `recordingEffect` | Mídia de arquivo, URL, bytes, `ArrayBuffer` ou stream |
| `reaction` | `emoji`, `target`, `action` | Reação criada ou removida |
| `revoke` | `target` | Desfazer envio |
| `media_share`, `story_share`, `profile_share` | `target`, `mediaType` | Compartilhamento de conteúdo |
| `sticker` | `stickerPk` | Sticker do tray |

`IGMediaInput` aceita `Uint8Array`, `ArrayBuffer`, `Readable`, caminho local ou URL.

## Opções

| Opção | Default | Finalidade |
|---|---|---|
| `clientContext` / `id` | gerado | Chave de idempotência |
| `navChain` | interno | Cadeia de navegação do Direct |
| `sendAttribute` | `message_button` | Origem do envio |
| `quiet` | `false` | Envio silencioso |
| `ackTimeoutMs` | interno | Tempo limite do ACK |
| `maxAttempts`, `retryDelayMs` | internos | Tentativas de envio |
| `signal` | — | Abortamento |
| `mentions`, `quote` | — | Menções e contexto de resposta |

```ts
const result = await client.send(
    threadId,
    { type: 'text', text: 'Importante' },
    { clientContext: 'idempotency-123', quiet: true, ackTimeoutMs: 15000 }
)
console.log(result.id, result.clientContext, result.attempts)
```

## Atalhos

```ts
await client.sendText(threadId, 'Olá')
await client.sendReply(threadId, 'Resposta', 'msg-123')
await client.sendImageFromFile(threadId, './foto.jpg', 'Legenda')
await client.sendVideoFromFile(threadId, './video.mp4')
await client.sendAudioFromFile(threadId, './audio.m4a')
await client.sendCutoutSticker(threadId, './sticker.png')
```

As mesmas funções existem como exports nomeados (`send`, `sendText`, `uploadMedia`, `sendStickerFromFile`, ...).

## Efeito de gravação (`recordingEffect`)

O envio de áudio aceita `recordingEffect` para transformar o arquivo **localmente antes do upload**.
Não é o efeito nativo do aplicativo do Instagram: é processamento de áudio feito pelo seu código,
com o resultado enviado como o attachment de voz.

Efeitos embutidos (`chipmunk`, `deep`, `robot`, `underwater`, `echo`) operam em WAV PCM de 16 bits.
Para M4A/AAC, MP3 ou outros formatos comprimidos, use o adaptador com ffmpeg: ele decodifica, aplica
o efeito e recodifica em AAC/M4A. O ffmpeg é opcional e precisa estar instalado no ambiente.

```ts
import { createFfmpegRecordingEffect, IGClient } from 'igrafy'

const client = new IGClient({ sessionPath: './sessao.json' })
const efeito = createFfmpegRecordingEffect({ effect: 'robot' })

await client.sendAudioFromFile('123456', './voz.m4a', { recordingEffect: efeito })
```

Para WAV já decodificado, basta o nome do efeito:

```ts
await client.send('123456', { type: 'audio', media: './voz.wav' }, {
    recordingEffect: 'chipmunk'
})
```

Um adaptador próprio pode ser injetado com `apply({ data, mimeType, effect })` e deve retornar
`{ data, mimeType?, fileName? }`. O waveform é calculado sobre o áudio **já processado**, a menos que
você informe `waveform` explicitamente.

## Entidades

```ts
const message = (await client.threads.messages(threadId, 1))[0]
await message.replyWith('Obrigado!')
await message.react('👍')
await message.unsend()
message.isReaction()
message.hasMedia()
```

## Threads e inbox

```ts
const threads = await client.threads.threads(20)
const thread = await client.threads.thread(threadId)
await client.threads.pendingInbox()
await client.threads.requests()
await client.threads.pendingApprove(threadId)
await client.threads.createGroup(['1', '2'], 'Grupo')
await client.threads.updateTitle(threadId, 'Novo título')
await client.threads.mute(threadId, true)
await client.threads.messageSearch('termo')
```

`client.directExtra` complementa com `createThread`, `shareProfile`, `shareStory`, `shareMedia`, `likeMessage`, `usersPresence` e canais.

## Eventos

```ts
client.on('message_send', (result) => console.log('enviado', result.id))
client.on('message_update', (message) => console.log('atualizado', message.id))
```
