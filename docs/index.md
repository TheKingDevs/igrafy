# Documentação do igrafy

Cliente TypeScript para a API privada do Instagram, com realtime MQTToT/FBNS e MCP integrado.

## Comece aqui

| Guia                                       | Para que serve                                                 |
| ------------------------------------------ | -------------------------------------------------------------- |
| [Instalação](./installation.md)            | Requisitos, subpaths, CJS/ESM e execução dos exemplos          |
| [Quickstart](./quickstart.md)              | Primeira sessão, envio de mensagem e leitura de threads        |
| [Autenticação](./authentication.md)        | Login por senha, sessão, 2FA, CAA e logout                     |
| [Sessões](./sessions.md)                   | Stores, persistência, exportação e configuração do dispositivo |
| [Mensagens](./messaging.md)                | `send()`, destinatários, mídia, opções e entidades             |
| [Documentos no Direct](./documents.md)     | Envio de PDF e arquivos como anexo de documento                |
| [Eventos](./events.md)                     | Eventos de mensagem, transporte e atuação de baixo nível       |
| [Upload de mídia](./media-upload.md)       | Feed, stories, clipes, IGTV, álbuns e música                   |
| [Visualização única](./view-once.md)       | Envio efêmero (`viewOnce`/`viewMode`) no Direct                |
| [Instants](./instants.md)                  | QuickSnaps experimentais: histórico, publicação e exclusão     |
| [Realtime](./realtime.md)                  | MQTT, FBNS, presença, efeitos e eventos                        |
| [MCP](./mcp.md)                            | Servidor stdio, cliente em memória, tools/resources/prompts    |
| [Usuários](./users.md)                     | Perfis, busca, seguidores e ações de relacionamento            |
| [Posts e Reels](./posts.md)                | Feed, clipes, curtidas, salvos, arquivo e oEmbed               |
| [Comentários](./comments.md)               | Listar, publicar, curtir, fixar e moderar comentários          |
| [Stories](./stories.md)                    | Stories ativos/arquivados, interações e download               |
| [Destaques](./highlights.md)               | Tray, criação, edição e capa de destaques                      |
| [Coleções](./collections.md)               | Salvar e organizar mídias em coleções                          |
| [Descoberta](./discovery.md)               | Hashtags, lugares, busca, explorar e catálogo de músicas       |
| [Relacionamentos](./relationships.md)      | Listas GraphQL, sugestões, relatórios e múltiplas contas       |
| [Conta](./account.md)                      | Perfil, privacidade, segurança e conversão profissional        |
| [Insights](./insights.md)                  | Métricas de conta, post e consultas GraphQL customizadas       |
| [Notificações](./notifications.md)         | Preferências, silenciar e desligar notificações                |
| [Notas](./notes.md)                        | Notas de perfil, notas musicais e notas em posts               |
| [Música](./music.md)                       | Catálogo, tendências e upload de mídia com áudio               |
| [Livestream](./livestream.md)              | Live RTMP, crossposting, clipes e downloads                    |
| [Cadastro](./signup.md)                    | Checagens de username, e-mail, telefone e idade                |
| [Utilidades](./misc.md)                    | Typeahead, coleções por nome, tray e consultas extras          |
| [Configuração](./configuration.md)         | Opções do cliente, constantes e setters em runtime             |
| [Tratamento de erros](./error-handling.md) | Hierarquia, throttling, challenge e retry                      |
| [Segurança](./security.md)                 | Credenciais, sessão, TLS e limites de logging                  |
| [FAQ](./faq.md)                            | Problemas comuns e diagnósticos                                |
| [Referência da API](./api-reference.md)    | Índice de classes, getters e subpaths                          |

## Convenções

- Exports nomeados; sem `enum` e sem `export default`.
- Zero dependências de runtime; CJS, ESM e declarações no mesmo pacote.
- Transportes (HTTP, MQTT, MCP, captcha e renderização de mídia) são injetados.
- Documentação e exemplos em português; comentários de código em inglês.
