# Upload de mídia

## Fluxo geral

Uploads de feed usam um par `upload` + `configure`: o primeiro envia os bytes para o endpoint de upload e devolve um `uploadId`; o segundo publica o item com legenda, usuários marcados e configurações.

```ts
const upload = await client.mediaUpload.photoUpload('./foto.jpg')
const post = await client.mediaUpload.photoConfigure(upload.uploadId, {
    caption: 'Legenda da publicação',
    usertags: [{ userId: '123', x: 0.5, y: 0.5 }]
})
```

`MediaUploadSource` aceita caminho local, `Uint8Array` ou `ArrayBuffer`. URLs Devem ser baixadas antes com `client.mediaUpload.download(url, destino)`.

## Feed, stories, clipes, IGTV e álbuns

| Método                                                            | Resultado                              |
| ----------------------------------------------------------------- | -------------------------------------- |
| `photoUpload(path)` / `photoConfigure(id, options)`               | Foto no feed                           |
| `videoUpload(path)` / `videoConfigure(id, options)`               | Vídeo no feed                          |
| `albumUpload(paths)` / `albumConfigure(id, options)`              | Álbum/carrossel                        |
| `clipUpload(path)` / `clipConfigure(id, options)`                 | Reels/clipe                            |
| `igtvUpload(path)` / `igtvConfigure(id, options)`                 | IGTV                                   |
| `photoUploadToStory(path)` / `photoConfigureToStory(id, options)` | Foto no story                          |
| `videoUploadToStory(path)` / `videoConfigureToStory(id, options)` | Vídeo no story                         |
| `download(url, folder?)`                                          | Baixa mídia para o diretório informado |

```ts
const video = await client.mediaUpload.videoUpload('./video.mp4')
await client.mediaUpload.videoConfigure(video.uploadId, {
    caption: 'Novo vídeo',
    locationId: '123',
    disableComments: false
})

const story = await client.mediaUpload.photoUploadToStory('./story.jpg')
await client.mediaUpload.photoConfigureToStory(story.uploadId, {
    caption: 'Story',
    mentions: [{ userId: '123', x: 0.4, y: 0.6 }]
})
```

## Música

`client.musicUpload` aceita faixas do catálogo ou um `MediaSource` próprio:

```ts
await client.musicUpload.photoUploadWithMusic('./foto.jpg', { trackId: '123' })
await client.musicUpload.clipUploadWithMusic('./video.mp4', { trackId: '123' })
await client.musicUpload.albumUploadWithMusic(['./a.jpg', './b.jpg'], { trackId: '123' })
await client.musicUpload.photoUploadToStoryWithMusic('./story.jpg', { trackId: '123' })
await client.musicUpload.clipUploadAsReelWithMusic('./video.mp4', { trackId: '123' })
```

`MusicTrack` aceita `id`, `audio_asset_id`, `audio_cluster_id`, `music_canonical_id`, `title`/`track_name` e `artist_name`/`display_artist`. Opções de mixagem como `startTimeMs`, `originalVolume`, `musicVolume` e `overlapDurationMs` vão no `MusicUploadExtra`.

## Downloads por pk e link de Reel

`client.mediaExtras` baixa pela melhor variante disponível:
`photoDownload(pk)`, `videoDownload(pk)`, `clipDownload(pk)`,
`igtvDownload(pk)` e `albumDownload(pk)` gravam em disco com nome derivado
do username quando disponível. `mediaLinkReel(pk)` resolve o link do Reel
pela rota de link.

## Extras de mídia

```ts
const live = await client.mediaExtras.createLivestream('Live de teste')
await client.mediaExtras.startLivestream(live.broadcastId)
await client.mediaExtras.livestreamInfo(live.broadcastId)
await client.mediaExtras.livestreamComments(live.broadcastId)

await client.mediaExtras.shareToFbConfig()
await client.mediaExtras.shareToThreadsConfig()
await client.mediaExtras.linkReel('123456789')
await client.mediaExtras.pinnedMedias('123456789')
await client.mediaExtras.photoDownloadByUrl(url, './downloads')
await client.mediaExtras.albumDownloadOrigin('123456789', './downloads')
```

## Metadados e limites

- `resolveMedia`, `sniffMimeType`, `mimeTypeFor` e `isMediaInput` aceitam caminho local, `ArrayBuffer`, `Uint8Array` ou stream; URLs devem ser baixadas antes com `download`.
- `parseMp4Metadata`, `parseMp4CoverArt` e `readVideoCoverArt` leem metadados e capa embutida sem dependências.
- `computeWaveform` e `defaultWaveform` geram a waveform usada nos envios de áudio.
- `encodePng`, `decodePng`, `cropPngBytes`, `renderPngPoster` e `writePngPoster` compõem pôsteres locais.
- `applyRecordingEffect` e `createFfmpegRecordingEffect` aplicam efeitos de voz quando há um binário ffmpeg disponível; sem ele, o envio deve usar o áudio original.
- Utilitários SVG/PNG (`buildStorySvg`, `buildAnimatedStorySvg`, `escapeXml`, `imageDataUri`, `writeSvgFile`) podem ser usados para composições locais sem binários externos.

Nunca registre bytes de mídia, respostas de upload ou tokens em logs. Para solução de problemas, veja [FAQ](./faq.md).

## Capa, metadados reais e opções de publicação

Vídeo, clipe, IGTV e story de vídeo exigem uma capa válida: informe
`cover` (ou o alias `thumbnail`) com JPEG, PNG, WebP ou GIF, ou use um MP4
com arte `covr` embutida válida. Em álbuns, `covers` fornece a capa por item.
A capa é validada pelo cabeçalho e enviada com o mesmo `upload_id` antes de
cada tentativa de configure. Não há resize/crop automático; envie a imagem
já no enquadramento desejado.

Largura, altura e duração vêm dos cabeçalhos reais da imagem/MP4. Valores
explícitos servem apenas como fallback quando o cabeçalho não é legível;
configure direto exige dimensões reais e, para vídeo, duração maior que zero.
Álbuns preservam metadados por filho, incluindo duração de vídeos, e aceitam
`children` alinhado aos itens. `location` deve trazer nome, coordenadas e/ou
`external_id`; localização só com `pk`/`id` é rejeitada.

Opções de publicação são opt-in e não mudam o payload padrão:
`scheduleAt`, `coauthorUserIds`, `shareToFacebook` e `shareToThreads`.
Crossposting exige destino explícito, por exemplo
`shareToFacebook: { destinationId: '...' }`; `true` sem destino lança erro
antes da rede.
