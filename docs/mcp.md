# MCP (Model Context Protocol)

O pacote expõe um servidor MCP de baixo nível com transporte injetado. Não há dependência do SDK oficial em runtime: a negociação usa `2025-06-18` e códigos JSON-RPC padrão.

## Servidor stdio

O entrypoint externo é `dist/mcp/stdio-server.js`, normalmente invocado por caminho (não há `bin` no pacote):

```json
{
    "mcpServers": {
        "igrafy": {
            "command": "node",
            "args": ["/caminho/para/igrafy/dist/mcp/stdio-server.js"],
            "env": { "IG_SESSION_PATH": "/caminho/seguro/sessao.json" }
        }
    }
}
```

A stdout é reservada exclusivamente para frames JSON-RPC. Diagnósticos devem ir para stderr. O cliente do servidor usa `sessionStore: 'json'` quando `IG_SESSION_PATH` está definido; caso contrário, memória.

## Ferramentas padrão

| Nome | Entrada | Ação |
|---|---|---|
| `igrafy_enviar_texto` | `threadId` ou `userId`, `text`, `clientContext?` | Envia texto via `client.sendText()` |
| `igrafy_listar_threads` | `limit?` | Lista threads recentes |
| `igrafy_perfil` | `username?` | Consulta perfil ou conta autenticada |
| `igrafy_estado` | — | Estado público: `state`, `userId`, `locale`, `appVersion` |
| `igrafy_entrar_com_sessao` | `sessionId` | Restaura sessão informada pelo chamador |

`igrafy_estado` e o recurso abaixo **nunca** devolvem cookies, `sessionid`, tokens ou corpos de resposta.

## Recurso e prompts

| Tipo | Nome / URI | Descrição |
|---|---|---|
| Resource | `igrafy://cliente/estado` | Estado público em JSON |
| Prompt | `igrafy_enviar_mensagem` | Prepara envio e pede confirmação humana |
| Prompt | `igrafy_resumir_threads` | Resumo das conversas recentes |

## Cliente em memória

```ts
import { createInMemoryMcpTransports, IgrafyMcpClient, IgrafyMcpServer } from 'igrafy'

const { client: clientTransport, server: serverTransport } = createInMemoryMcpTransports()
const server = new IgrafyMcpServer(igrafyClient, serverTransport)
const client = new IgrafyMcpClient(clientTransport)

await client.connect()
console.log(await client.listTools())
await client.callTool('igrafy_estado', {})
console.log(await client.listResources())
console.log(await client.readResource('igrafy://cliente/estado'))
console.log(await client.listPrompts())
console.log(await client.getPrompt('igrafy_enviar_mensagem', {
    threadId: '123',
    text: 'Olá'
}))
await client.ping()
await client.close()
server.close()
```

`connect()` envia `initialize` com `MCP_PROTOCOL_VERSION` e aguarda `notifications/initialized`.

## Transportes

| Factory | Uso |
|---|---|
| `createInMemoryMcpTransports()` | Testes e integração no mesmo processo |
| `createStdioMcpTransport()` | EntryPoint stdio |
| `createStreamMcpTransport(input, output)` | Streams arbitrários (sockets já conectados) |
| `createHttpMcpTransport(url, options)` | POST NDJSON com `fetch` injetável |
| `createSseMcpTransport(url, options)` | Event stream + POST para enviar mensagens |

## Registros customizados

```ts
import {
    createIgrafyMcpPrompts,
    createIgrafyMcpResources,
    createIgrafyMcpTools,
    IgrafyMcpServer,
    sanitizeMcpText,
    validateMcpArguments
} from 'igrafy'

const tools = createIgrafyMcpTools(igrafyClient).filter(
    (tool) => tool.definition.name !== 'igrafy_entrar_com_sessao'
)
const server = new IgrafyMcpServer(igrafyClient, transport, {
    tools,
    resources: createIgrafyMcpResources(igrafyClient),
    prompts: createIgrafyMcpPrompts()
})

validateMcpArguments(tools[0].definition, { text: sanitizeMcpText('Olá') })
```

Remover `igrafy_entrar_com_sessao` é recomendado quando o agente não deve fornecer credenciais.

## Erros

`MCP_ERROR_CODES` contém os códigos padrão (`methodNotFound`, `invalidParams`, ...). Falhas de ferramentas retornam `isError: true` com texto sanitizado; textos longos são truncados. `parseMcpMessage`, `isMcpRequest` e `isMcpResponse` validam frames sem confiar em formato externo.
