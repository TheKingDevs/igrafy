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

Texto contendo `http` é enviado como link (`broadcast/link/`, com
`link_text` e `link_urls`), mesmo quando não há uma URL completa no texto;
sem `http`, vai como texto comum (`broadcast/text/`). `navChain` precisa ser
ASCII imprimível sem espaços nas pontas e, para texto/resposta/link,
`sendAttribute` aceita apenas `message_button`, `inbox_search` ou `inbox` —
valores inválidos lançam `TypeError` antes de qualquer requisição.

## Destinatários (`IGRecipient`)

| Forma               | Exemplo                                                  |
| ------------------- | -------------------------------------------------------- |
| Thread id           | `'123456'` ou `123456`                                   |
| Usuário             | `{ userId: '123' }`                                      |
| Vários usuários     | `{ userIds: ['1', '2'] }`                                |
| Thread com contexto | `{ id: 'msg-1', threadId: '123', clientContext: 'ctx' }` |

Se não houver thread, o cliente cria uma conversa com os usuários informados.

## Conteúdo (`IGSendMessageContent`)

| `type`                                        | Campos                                                                                                                             | Descrição                                             |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `text`                                        | `text`                                                                                                                             | Texto simples                                         |
| `reply`                                       | `text`, `quote`                                                                                                                    | Resposta a mensagem/id/`client_context`               |
| `image`, `video`, `audio`, `document`         | `media`, `mimetype`, `fileName`, `caption`, `waveform`, `durationMs`, `width`, `height`, `recordingEffect`, `viewOnce`, `viewMode` | Mídia de arquivo, URL, bytes, `ArrayBuffer` ou stream |
| `reaction`                                    | `emoji`, `target`, `action`                                                                                                        | Reação criada ou removida                             |
| `revoke`                                      | `target`                                                                                                                           | Desfazer envio                                        |
| `media_share`, `story_share`, `profile_share` | `target`, `mediaType`                                                                                                              | Compartilhamento de conteúdo                          |
| `sticker`                                     | `stickerPk`                                                                                                                        | Sticker do tray                                       |

`IGMediaInput` aceita `Uint8Array`, `ArrayBuffer`, `Readable`, caminho local ou URL.

## Opções

| Opção                         | Default          | Finalidade                                                                   |
| ----------------------------- | ---------------- | ---------------------------------------------------------------------------- |
| `clientContext` / `id`        | gerado           | Chave de idempotência                                                        |
| `navChain`                    | interno          | Cadeia de navegação do Direct                                                |
| `sendAttribute`               | `message_button` | Origem do envio                                                              |
| `quiet`                       | `false`          | Envio silencioso                                                             |
| `ackTimeoutMs`                | interno          | Tempo limite do ACK                                                          |
| `maxAttempts`, `retryDelayMs` | internos         | Tentativas de envio                                                          |
| `signal`                      | —                | Abortamento                                                                  |
| `mentions`                    | —                | Declarado no tipo; o fluxo Direct atual rejeita com `TypeError` quando usado |
| `quote` (opção)               | —                | Use `type: 'reply'` com `quote` para responder                               |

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
await client.sendReply(threadId, 'msg-123', 'Resposta')
await client.sendImageFromFile(threadId, './foto.jpg')
await client.sendImageFromURL(threadId, 'https://exemplo.com/foto.jpg')
await client.sendVideoFromFile(threadId, './video.mp4')
await client.sendAudioFromFile(threadId, './audio.m4a')
await client.sendDocumentFromFile(threadId, './contrato.pdf')
await client.sendCutoutSticker(threadId, 'sticker-pk')
await client.message.sendFile(threadId, './foto.jpg', 'photo')
await client.message.sendFile(threadId, './video.mp4', 'video')
```

`client.message.sendFile(to, filePath, contentType)` despacha pelo tipo
(`'photo'` é o padrão, `'video'` envia como vídeo; tipo
`DirectFileContentType`). Qualquer outro `contentType` lança `TypeError`.

As mesmas funções existem como exports nomeados (`send`, `sendText`, `uploadMedia`, `sendStickerFromFile`, ...).

## Documentos e arquivos

Arquivos arbitrários vão como anexo de documento via
`sendDocumentFromFile`, `sendDocument` (bytes) ou `sendDocumentFromURL`. O upload usa
`rupload.facebook.com/messenger_file/` e o broadcast `file_attachment`; o item chega como
`media_type: 26`. O fluxo é experimental: o contrato ainda não foi confirmado de ponta a
ponta ao vivo. Veja [Documentos no Direct](./documents.md) para o contrato completo e limitações.

```ts
const anexo = await client.sendDocumentFromFile(threadId, './contrato.pdf', {
    fileName: 'contrato.pdf',
    mimetype: 'application/pdf'
})
console.log(anexo.id, anexo.status)
```

## Mídia de visualização única (`viewOnce`)

Para imagens e vídeos, use `viewOnce: true` ou `viewMode: 'once' | 'replayable'`. O padrão é `permanent`.

```ts
await client.sendImageFromFile(threadId, './foto.jpg', { viewOnce: true })
await client.sendVideoFromFile(threadId, './clip.mp4', { viewMode: 'replayable' })
```

Áudio não suporta modo efêmero e gera `TypeError`. Veja [mídia de visualização única](./view-once.md).

## Efeitos de voz (`recordingEffect` / `voiceEffect`)

O envio de áudio transforma o arquivo **localmente antes do upload**. `voiceEffect` é um alias
ergonômico de `recordingEffect`; ambos aceitam um nome ou um adaptador injetado.

Os nomes exibidos no gravador do Direct (`chipmunk`, `demon`, `alien`, `robot`, `underwater`,
`stadium`, `wobble`, `fishbowl`, `goal`, `pirate`, `autotune`, `whisper`, `grandpa`, `grandma` e
`princess`) são aceitos como **aproximações locais**. `deep` e `echo` permanecem disponíveis por
compatibilidade. Para envio, a igrafy **não afirma aplicar o efeito nativo do app** sem contrato
confirmado; use `nativeVoiceEffect` com um mapper quando o campo privado real for conhecido por
captura autorizada.

Na leitura de mensagens recebidas, a igrafy expõe metadados nativos de efeito de voz quando o item
`voice_media` traz `ai_voice_effect_applied`, `ai_voice_effect_name`, `ai_voice_effect_type` e
`is_custom_voice_effect` em `message.voiceMedia.effect`.

```ts
import { createFfmpegRecordingEffect, IGClient } from 'igrafy'

const client = new IGClient({ sessionPath: './sessao.json' })

// M4A/AAC: o adaptador decodifica, aplica o efeito e recodifica em AAC.
const efeito = createFfmpegRecordingEffect({ effect: 'robot' })
await client.sendAudioFromFile('123456', './voz.m4a', { voiceEffect: efeito })

// WAV PCM 16 bits: basta o nome da UI.
await client.send(
    '123456',
    { type: 'audio', media: './voz.wav' },
    {
        voiceEffect: 'chipmunk'
    }
)
```

Se você obtiver o campo privado real por captura autorizada do aplicativo, injete um mapper em vez
de processar o áudio localmente. O mapper recebe `effect`, `threadId`, `attachmentFbid` e `uploadId`,
e os campos retornados são mesclados no payload de `voice_attachment/`. Nenhum campo é inventado
pela biblioteca; combinar mapper com efeito local gera `TypeError`.

```ts
await client.sendAudioFromFile('123456', './voz.m4a', {
    nativeVoiceEffect: {
        effect: 'robot',
        mapper: {
            map: ({ effect }) => ({ campo_privado_confirmado: effect })
        }
    }
})
```

Um adaptador próprio pode ser injetado com `apply({ data, mimeType, effect })` e deve retornar
`{ data, mimeType?, fileName? }`. O waveform é calculado sobre o áudio **já processado**, a menos que
você informe `waveform` explicitamente. Veja também [eventos](./events.md) e
[mídia de visualização única](./view-once.md).

## Notas e respostas a notas

A igrafy expõe leitura de notas (`client.notes.list/create/delete`) e normaliza respostas a
notas recebidas como `generic_xma` com `auxiliaryText`, `isNoteReply` e `noteReplyPk` quando o
payload traz `instagram://direct-notes?note_pk=...`.

O envio programático de resposta a nota não é exposto como API pública sem contrato privado
confirmado por captura real; o endpoint público do Meta para "private reply" cobre respostas a
comentários, não respostas a notas do Direct.

## Ações administrativas de grupo

Além de `muteThread`/`unmuteThread`, `updateThreadTitle`, `hideThread`, `addThreadUsers` e
`createThreadGroup`, o cliente expõe ações administrativas de Direct:

```ts
await client.addThreadUsers(threadId, [userId])
await client.removeThreadUsers(threadId, [userId])
await client.addThreadAdmins(threadId, [userId])
await client.removeThreadAdmins(threadId, [userId])
await client.leaveThread(threadId)
await client.muteThreadMentions(threadId) // revert: true para reativar
await client.unmuteThreadMentions(threadId)
```

Essas ações usam endpoints privados do Direct (`add_user`, `remove_users`, `add_admins`,
`remove_admins`, `leave`, `mute_mentions`/`unmute_mentions`). Como dependem do comportamento
privado do Instagram, valide em ambiente controlado antes de uso em produção.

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

## Notas

Notas usam audiência `0` (seguidores em comum) ou `1` (amigos próximos). O estilo `0` é texto; o
estilo `1` anexa música e usa a mesma sessão privada do Direct.

```ts
const texto = await client.notes.create('Mensagem curta', 0)
const amigos = await client.notes.create('Só amigos próximos', 1)

const faixas = await client.notes.musicTracks()
const musica = await client.notes.createMusic(faixas[0], {
    text: 'Nota com música',
    audience: 0
})

await client.notes.list()
await client.notes.delete(String(musica.id))
```

`musicBrowser()` devolve a resposta bruta do seletor de músicas; `musicTracks()` achata as playlists
em faixas prontas para `createMusic()`. `updateLastSeen()` marca o feed de notas como visto.
Criação e listagem usam a bandeja do Direct em `graphql/query` e devolvem a
nota normalizada (`id`, `text`, `note_style`); veja [Notas](./notes.md).

```ts
// Exemplo completo: examples/mensagens/exemplos/notas.ts
```

## Temas de thread

O tema atual já vem na resposta privada da thread nos campos `theme` e `theme_data`. A leitura é
exposta sem exigir realtime:

```ts
const tema = await client.threadTheme(process.env.IG_THREAD_ID!)
console.log(tema?.id, tema?.name, tema?.gradientColors)
```

O retorno é `IGThreadTheme | null`, com `id`, `name`, `themeType`, `gradientColors`,
`alternatives` e `raw`. `IGThread.theme` oferece o mesmo resultado a partir de um objeto de thread
já carregado, e `threadTheme(client, threadId)` é o alias standalone.

O seletor do aplicativo (`Customize chat → Theme`) também é exposto:

```ts
const temas = await client.selectableThreadThemes()
const escolhido = temas.find((tema) => tema.name === 'Love')
if (escolhido) {
    const resultado = await client.setThreadTheme(process.env.IG_THREAD_ID!, escolhido.id)
    console.log(resultado.ok, resultado.statusCode)
}
```

`IGSelectableThreadTheme` traz `id`, `name`, `subtitle`, `themeType`, `isDeprecated`,
`gradientColors`, `backgroundPreviewUrl`, `iconUrl`, `alternatives` e `raw`. `setThreadTheme`
retorna `IGThreadThemeChangeResult` (`ok`, `status`, `statusCode`), exige que `themeId` e
`threadId` sejam dígitos e envia `theme_id`/`thread_v2_id` para
`direct_v2/threads/{threadId}/set_theme/{themeId}/`. Os aliases `listThreadThemes`,
`changeThreadTheme`, `getThreadTheme` e os helpers standalone equivalentes estão disponíveis.

Use `selectableThreadThemes()` para obter temas oficiais do app (incluindo temas escuros/claros do
seletor). Para aplicar: escolha pelo `id` ou pelo `name` e chame `setThreadTheme`. Isso funciona
mesmo quando o usuário não tem imagem própria.

Temas com **imagem/foto personalizada** são criados no app oficial do Instagram; a API pública
desta lib não implementa upload/criação de tema customizado por falta de contrato confirmado.
Quando o app já aplicou um tema com imagem, `threadTheme()`/`IGThread.theme` ainda expõe o tema
atual lido da resposta privada.

Contrato validado ao vivo: listagem e escrita confirmadas com sessão de teste (leitura,
seletor com 73 temas, `setThreadTheme` retornando `ok=true status=ok code=200` e leitura posterior
confirmando o tema aplicado). Para depurar tráfego, use `client.onAny()` e
`client.setHttpCapture(true, { raw: true })`; o modo bruto expõe sessão/tokens e dados sensíveis,
trate e descarte o log com cuidado.

## Cards de música no Direct

Existem dois cards nativos de música no Direct, com contratos diferentes:

### 1) Card de áudio do Reels

É o card nativo de compartilhamento de áudio do Reels. O envio usa
`direct_v2/threads/broadcast/reels_audio_share/` e o item recebido fica como
`item_type: "reels_audio_share"`. `sendMusicCard()` foi mantido como alias compatível desse card
porque ele já foi validado ao vivo anteriormente.

```ts
const reelsCard = await client.sendReelsAudioCard(
    { threadId: process.env.IG_THREAD_ID! },
    faixas[0]
)
// Equivalente compatível:
await client.sendMusicCard({ threadId: process.env.IG_THREAD_ID! }, faixas[0])
```

Em ambos os casos, o campo decisivo é o **`audio_cluster_id`** da faixa. `directMusicTracks()` usa
`music/direct_music_sticker_audio_browser/`, o seletor específico do Direct. Também é possível
passar diretamente o id do cluster de áudio.

```ts
// Exemplo completo: examples/mensagens/exemplos/card-de-musica.ts
```

`directExtra.shareProfile()` compartilha um perfil pela rota de broadcast
de perfil. `directExtra.threadMedia(threadId, amount)` pagina em blocos de
20 quando `amount` é maior que 20. Vídeos do Direct exigem dimensões e
duração reais (cabeçalho MP4 ou opções explícitas); ids de anexo ausentes ou
zero são rejeitados em vez de transmitidos.
