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

| Método | Resultado |
|---|---|
| `photoUpload(path)` / `photoConfigure(id, options)` | Foto no feed |
| `videoUpload(path)` / `videoConfigure(id, options)` | Vídeo no feed |
| `albumUpload(paths)` / `albumConfigure(id, options)` | Álbum/carrossel |
| `clipUpload(path)` / `clipConfigure(id, options)` | Reels/clipe |
| `igtvUpload(path)` / `igtvConfigure(id, options)` | IGTV |
| `photoUploadToStory(path)` / `photoConfigureToStory(id, options)` | Foto no story |
| `videoUploadToStory(path)` / `videoConfigureToStory(id, options)` | Vídeo no story |
| `download(url, folder?)` | Baixa mídia para o diretório informado |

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

`MusicTrack` inclui `trackId`, `audioUrl`, `artist`, `title` e timings (`timingOffset`, `timingDuration`, `shouldMuteAudio`).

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

- `readImageSize`, `calcResize`, `calcCrop` e `prepareImage` leem PNG/JPEG/WebP sem dependências.
- `readVideoMetadata` usa um parser MP4 embutido; `readVideoMetadataWithFallback` aceita um `VideoRenderer` injetado.
- Extração real de quadros exige um renderizador externo (`createFfmpegCliRenderer()` com `ffmpeg` no `PATH`, ou adaptador injetado). Sem ele, `generateVideoThumbnail` usa `covr`/MP4 embutido quando disponível e, como último recurso, grava um pôster PNG determinístico em `.png` (nunca em `.jpg`). `resolveThumbnailPath()` converte a extensão quando necessário.
- `parseMp4CoverArt()` e `readVideoCoverArt()` leem capas embutidas sem dependências. `createNodeVideoRenderer()` usa essa capa antes do pôster PNG.
- `StoryBuilder` usa `StoryRenderer` injetado; `createNodeStoryRenderer()` gera composições SVG com dados de imagem embutidos e texto escapado, e `createNodeVideoRenderer()` reutiliza a capa MP4.

```ts
import { createNodeStoryRenderer, StoryBuilder } from 'igrafy/reference'

const story = new StoryBuilder('./video.mp4', 'Legenda', [], undefined, createNodeStoryRenderer())
const result = await story.videoFit()
console.log(result.path, result.width, result.height)
```

Nunca registre bytes de mídia, respostas de upload ou tokens em logs. Para solução de problemas, veja [FAQ](./faq.md).
