# Instalação

## Requisitos

| Item          | Versão                         | Observação                                                       |
| ------------- | ------------------------------ | ---------------------------------------------------------------- |
| Node.js       | `>= 20.9`                      | Usa `fetch`, `node:crypto`, `node:net`, `node:tls` e `node:zlib` |
| TypeScript    | `>= 5`                         | Necessário apenas para consumir as declarações                   |
| `node:sqlite` | `>= 22.5` (flag) ou `>= 22.13` | Opcional; sem ele o store SQLite faz fallback para JSON/memória  |

O pacote **não tem dependências de runtime**.

```bash
npm install igrafy
```

## Formatos de importação

```ts
// ESM
import { IGClient } from 'igrafy'

// CommonJS
const { IGClient } = require('igrafy')
```

O build publica CommonJS em `dist`, ESM em `dist/esm` e declarações em `dist`.

## Subpaths

| Import                                                               | Conteúdo principal                                 |
| -------------------------------------------------------------------- | -------------------------------------------------- |
| `igrafy`                                                             | `IGClient`, coordenadores, MCP e utilitários       |
| `igrafy/client`                                                      | Cliente e helpers de sessão                        |
| `igrafy/helpers`                                                     | Helpers de sessão do cliente                       |
| `igrafy/coordinators`                                                | Coordenadores de conteúdo, autenticação e realtime |
| `igrafy/types`                                                       | Interfaces e tipos públicos                        |
| `igrafy/utils`                                                       | Utilitários de id, JSON, random, stream e tempo    |
| `igrafy/mcp`                                                         | Servidor, cliente, transportes e protocolo MCP     |
| `igrafy/message`                                                     | Coordenador de mensagens                           |
| `igrafy/auth`, `igrafy/auth-extra`, `igrafy/auth-flow`               | Coordenadores de autenticação                      |
| `igrafy/relationships`, `igrafy/media-extras`, `igrafy/music-upload` | Coordenadores complementares                       |
| `igrafy/direct-extra`, `igrafy/signup-flow`, `igrafy/misc-extras`    | Fluxos adicionais                                  |
| `igrafy/media`, `igrafy/media-upload`                                | Upload e processamento de mídia                    |
| `igrafy/realtime`                                                    | Cliente realtime e transportes                     |
| `igrafy/session`, `igrafy/http`, `igrafy/util`                       | Sessão, HTTP e utilitários compartilhados          |

## Executando os exemplos

Os exemplos usam `tsx` e variáveis de ambiente; nenhuma credencial fica no código.

```bash
npm run example -- examples/basico/exemplos/login-e-envio.ts
```

Variáveis comuns:

| Variável                                         | Uso                                         |
| ------------------------------------------------ | ------------------------------------------- |
| `IG_SESSION_ID`                                  | Restaura uma sessão existente sem senha     |
| `IG_TEST_USER`, `IG_TEST_PASS`                   | Login por senha em exemplos de autenticação |
| `IG_TARGET_USER`, `IG_THREAD_ID`, `IG_REEL_CODE` | Alvos de consulta/envio                     |

Exemplos que não fazem rede usam transportes em memória e podem ser executados sem credenciais, por exemplo `examples/config/exemplos/utilitarios.ts` ou `examples/mcp/exemplos/cliente-em-memoria.ts`.
