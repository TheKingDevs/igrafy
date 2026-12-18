# Música

O igrafy expõe o catálogo em `client.discovery` e uploads com áudio em
`client.musicUpload`.

## Catálogo

```ts
const faixas = await client.discovery.musicSearch('lofi')
const trend = await client.discovery.musicTrending('feed_post')
const top = await client.discovery.musicTopTrends('music_in_feed', 15)
const browser = await client.discovery.musicInFeedAudioBrowser()

const info = await client.discovery.trackInfo(faixas[0].id)
```

| Método                                     | Retorno        | Descrição                     |
| ------------------------------------------ | -------------- | ----------------------------- |
| `musicSearch(query, product?)`             | `JsonRecord[]` | Busca de faixas               |
| `musicSearchV2(query, product?, options?)` | `JsonRecord`   | Busca detalhada               |
| `musicTrending(product?)`                  | `JsonRecord`   | Tendências                    |
| `musicTopTrends(product?, pageSize?)`      | `JsonRecord`   | Top trends                    |
| `musicInFeedAudioBrowser(sessionId?)`      | `JsonRecord`   | Navegador de áudio do feed    |
| `musicClipsAudioBrowser(...)`              | `JsonRecord`   | Navegador de áudio dos clipes |
| `musicKeywordSearch(query, ...)`           | `JsonRecord`   | Busca por palavra-chave       |
| `trackInfo` / `trackInfoByCanonicalId`     | `JsonRecord`   | Metadados da faixa            |
| `trackInfoById` / `trackStreamInfoById`    | `JsonRecord`   | Faixa por id/stream           |

## Upload com música

Os helpers aceitam uma faixa retornada pelo catálogo (ou um caminho de áudio) e
cuidam do `music_params`/sticker:

```ts
const faixa = (await client.discovery.musicSearch('lofi'))[0]

await client.musicUpload.photoUploadWithMusic('./foto.jpg', faixa, {
    caption: 'Foto com música',
    musicVolume: 0.8
})

await client.musicUpload.photoUploadToStoryWithMusic('./foto.jpg', faixa, {
    musicVolume: 0.8
})
```

| Método                                       | Destino                          |
| -------------------------------------------- | -------------------------------- |
| `photoUploadWithMusic(photo, audio, extra?)` | Feed                             |
| `photoUploadToStoryWithMusic(photo, ...)`    | Story com sticker de música      |
| `albumUploadWithMusic(photos, audio, ...)`   | Carrossel                        |
| `clipUploadWithMusic(video, audio, ...)`     | Clipe/Reel                       |
| `clipUploadAsReelWithMusic(...)`             | Reel com configuração específica |
| `videoUploadToCutoutSticker(video, extra?)`  | Sticker recortado                |

`MusicUploadExtra` aceita `caption`, `usertags`, `location`, `hideFromFeed`,
`startTimeMs`, `overlapDurationMs`, `originalVolume`, `musicVolume`,
`manualBox`, `useAiDetection` e `extraData`.

## Ritmo entre chamadas

```ts
await client.musicUpload.smallDelay()
await client.musicUpload.verySmallDelay()
```

Os helpers de atraso usam `delay` injetado e servem para espaçar uploads em
lotes sem depender de `setTimeout` global.

## Builders de `extra_data`

`clipMusicExtraData(track, options)` e `storyMusicExtraData(track, options)`
(exportados da raiz, também em `client.mediaExtras.clipMusicExtraData()` e
`client.stories.storyMusicExtraData()`) montam o `extra_data` que anexa uma
faixa a um clipe ou story, preservando entradas existentes. A faixa precisa
de `audio_asset_id` (ou `id`) e `audio_cluster_id`; opções incluem
`audioAssetStartTime`, `overlapDuration`, `originalVolume`, `musicVolume`
e `extraData`.

## Exemplo completo

Veja [`examples/musica/exemplos/upload-com-musica.ts`](../examples/musica/exemplos/upload-com-musica.ts).

`client.mediaExtras.bookmarkMusic(audioAssetId)` marca uma faixa e
`unbookmarkMusic(audioAssetId)` remove a marcação; ambos retornam `boolean`.
O seletor de música das notas (`notes.musicBrowser()`) usa POST não assinado.
Uploads com música seguem as mesmas exigências de capa e metadados reais dos
uploads comuns.
