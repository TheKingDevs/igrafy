# Livestream e crossposting

`client.mediaExtras` cobre transmissões RTMP, compartilhamento para Facebook e
Threads, downloads e helpers de clipes.

## Live RTMP

```ts
const live = await client.mediaExtras.createLivestream('Live pelo igrafy')
console.log(live.broadcast_id, live.stream_server)

await client.mediaExtras.startLivestream(live.broadcast_id)
await client.mediaExtras.endLivestream(live.broadcast_id)
```

`createLivestream(title?)` normaliza `upload_url` em `stream_server` e
`stream_key`. Trate `stream_key` como segredo: não registre em logs.

| Método                                | Retorno        | Descrição               |
| ------------------------------------- | -------------- | ----------------------- |
| `createLivestream(title?)`            | `JsonRecord`   | Cria a transmissão RTMP |
| `startLivestream(broadcastId)`        | `boolean`      | Inicia a live           |
| `endLivestream(broadcastId)`          | `boolean`      | Encerra a live          |
| `livestreamInfo(broadcastId)`         | `JsonRecord`   | Metadados               |
| `livestreamComments(broadcastId, n?)` | `JsonRecord[]` | Comentários             |
| `livestreamViewers(broadcastId)`      | `JsonRecord[]` | Espectadores            |

## Compartilhar em Facebook e Threads

```ts
const destinosFb = await client.mediaExtras.shareToFbDestinations()
const destinosThreads = await client.mediaExtras.shareToThreadsDestinations()

const extraFb = await client.mediaExtras.shareToFbExtraData(mediaPk)
const extraThreads = await client.mediaExtras.shareToThreadsExtraData(mediaPk)
```

Esses helpers montam os campos de `configure` usados no upload. Você pode passar
`config` ou `destinationId` para evitar a consulta de configuração.

| Método                                   | Descrição                    |
| ---------------------------------------- | ---------------------------- |
| `shareToFbConfig()`                      | Cache de serviços conectados |
| `shareToFbUnifiedConfig(surfaces?)`      | Configuração unificada       |
| `shareToFbDestinations(config?)`         | Destinos de feed do Facebook |
| `shareToThreadsConfig()`                 | Perfil Threads vinculado     |
| `shareToThreadsDestinations(config?)`    | Destinos Threads             |
| `shareToFbExtraData(mediaPk?, options?)` | Campos `share_to_facebook`   |
| `shareToThreadsExtraData(...)`           | Campos `share_to_threads`    |

## Clipes e downloads

```ts
const info = await client.mediaExtras.clipMashupInfo(mediaPk)
const caminho = await client.mediaExtras.clipDownloadByUrl(url, 'clip.mp4', './saida')
const capa = await client.mediaExtras.clipChangeCover(mediaPk, uploadId)
```

Também há `clipSeen`, `clipInterestTopics`, `clipTrialEligible`,
`photoDownloadByUrl`, `videoDownloadByUrl`, `albumDownloadOrigin`,
`trackDownloadByUrl` e `refreshVideoResources`.

## Exemplo completo

Veja [`examples/livestream/exemplos/live-e-compartilhamento.ts`](../examples/livestream/exemplos/live-e-compartilhamento.ts).
