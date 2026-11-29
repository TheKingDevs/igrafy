# Documentação do igrafy

Cliente TypeScript para a API privada do Instagram, com realtime MQTToT/FBNS, MCP integrado e uma camada de compatibilidade com a implementação de referência.

## Comece aqui

| Guia                                       | Para que serve                                                 |
| ------------------------------------------ | -------------------------------------------------------------- |
| [Instalação](./installation.md)            | Requisitos, subpaths, CJS/ESM e execução dos exemplos          |
| [Quickstart](./quickstart.md)              | Primeira sessão, envio de mensagem e leitura de threads        |
| [Autenticação](./authentication.md)        | Login por senha, sessão, 2FA, CAA e logout                     |
| [Sessões](./sessions.md)                   | Stores, persistência, exportação e configuração do dispositivo |
| [Mensagens](./messaging.md)                | `send()`, destinatários, mídia, opções e entidades             |
| [Eventos](./events.md)                     | Eventos de mensagem, transporte e atuação de baixo nível       |
| [Upload de mídia](./media-upload.md)       | Feed, stories, clipes, IGTV, álbuns e música                   |
| [Visualização única](./view-once.md)       | Viabilidade de `view once` e proposta de API                   |
| [Realtime](./realtime.md)                  | MQTT, FBNS, presença, efeitos e eventos                        |
| [MCP](./mcp.md)                            | Servidor stdio, cliente em memória, tools/resources/prompts    |
| [Configuração](./configuration.md)         | Opções do cliente, constantes e setters em runtime             |
| [Tratamento de erros](./error-handling.md) | Hierarquia, throttling, challenge e retry                      |
| [Segurança](./security.md)                 | Credenciais, sessão, TLS e limites de logging                  |
| [Compatibilidade](./compatibility.md)      | Migração dos nomes da referência para os coordenadores         |
| [FAQ](./faq.md)                            | Problemas comuns e diagnósticos                                |
| [Referência da API](./api-reference.md)    | Índice de classes, getters e subpaths                          |

## Auditoria de paridade

- [Resumo lado a lado](./auditoria-de-paridade.md)
- [Inventário por módulo](./auditoria-modulos.md)
- [Inventário por símbolo](./auditoria-simbolos.md)
- [Relatório de migração e validação](./paridade.md)

## Convenções

- Exports nomeados; sem `enum` e sem `export default`.
- Zero dependências de runtime; CJS, ESM e declarações no mesmo pacote.
- Transportes (HTTP, MQTT, MCP, captcha e renderização de mídia) são injetados.
- Documentação e exemplos em português; comentários de código em inglês.
