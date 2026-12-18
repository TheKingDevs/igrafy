# Realtime (MQTToT e FBNS)

## Conexão

```ts
const client = new IGClient({
    sessionStore: 'memory',
    realtime: {
        autoConnect: true,
        fbns: false,
        autoReconnect: true,
        maxReconnectAttempts: 5,
        reconnectDelayMs: 1000,
        reconnectBackoff: 2,
        reconnectJitter: 0.2,
        reconnectMaxDelayMs: 30000
    }
})

await client.connect()
await client.realtime.connect()
```

`connect()` prepara a sessão e conecta MQTT quando `autoConnect` é `true`. `disconnect()` encerra MQTT e FBNS (inclusive uma reconexão pendente); `client.close()` faz isso e também libera os sockets do transporte HTTP, para o processo terminar.

## Inscrições

```ts
await client.realtime.subscribe(['/direct_v2/threads/123/', '/direct_v2/threads/123/notification/'])
await client.realtime.skywalkerSubscribe('/async/threads/123/')
await client.realtime.irisSubscribe('/css/threads/123/')
```

As inscrições são enviadas ao broker MQTToT; tópicos inválidos são descartados sem quebrar a conexão.

## Envio pelo canal realtime

```ts
await client.realtime.sendText('123', 'Olá pelo MQTT')
await client.realtime.sendReaction('123', 'msg-456', '❤️')
await client.realtime.markSeen('123', 'msg-456')
await client.realtime.indicateActivity('123', true)
await client.realtime.typing('123', true)
await client.realtime.markOnline(20)
await client.realtime.markOffline()
await client.realtime.ping()
await client.realtime.readOnce()
```

Quando o cliente não está conectado, esses métodos fazem fallback para a API HTTP ou lançam erro, conforme a operação.

## Presença e efeitos

```ts
await client.presence.fetch(['123', '456'])
await client.presence.activeNow()
await client.presence.typing('123', true)
await client.presence.seen('123', 'msg-456')

await client.typingEffect('123', 4000)
await client.stopTypingEffect('123')
await client.reactionEffect('123', 'msg-456', '👍')
```

## Eventos

| Evento | Quando ocorre |
|---|---|
| `connection`, `reconnecting`, `reconnected`, `disconnected` | Estado da conexão |
| `message`, `message_send`, `message_update` | Direct |
| `typing`, `seen`, `presence`, `reaction`, `direct` | Atividade em threads |
| `receive`, `realtime_sub`, `send_response`, `iris_sub_response`, `thread_update` | Quadros MQTT/iris |
| `push`, `registered`, `reg_response` | FBNS |
| `auth` | Mudança de estado de autenticação |
| `error` | Falhas de transporte/processamento |
| `debug_transport_frame_in` | `{ topic, length }` de quadros recebidos |

```ts
client.on('connection', (event) => console.log('conexão', event.status, event.reason))
client.on('message', (event) => console.log('mensagem recebida'))
client.on('error', (error) => console.error(error.name, error.message))
```

O evento de debug inclui apenas tópico e tamanho do quadro. Nunca registre o payload bruto.

## FBNS

Defina `realtime.fbns: true` para registrar o dispositivo de push. O token de registro aparece no evento `registered`; o estado de autenticação FBNS é persistido junto com a sessão. Veja [Sessões](./sessions.md).

## Testes sem rede

`MqttTransport` e `SocketMqttTransport` são injetáveis. Para testar o servidor MCP sem rede use `createInMemoryMcpTransports()`; para HTTP use `fetchImpl` em `IGClientOptions`. Exemplo em `examples/realtime/exemplos/conexao-e-eventos.ts`.
