# Changelog

Todas as mudanças relevantes deste pacote são documentadas aqui. O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e a versão segue [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [0.1.0-beta] - 2026-12-07

Primeira versão pública, publicada como pré-release (`beta`).

### Adicionado

- Cliente `IGClient` com coordenadores tipados, sessão persistível (memória, JSON e SQLite), realtime MQTToT/FBNS e MCP sobre transporte injetado.
- Envio unificado `send(to, content, options?)` com texto, resposta, mídia, reação, revogação, compartilhamentos e stickers.
- Envio de mídia efêmera no Direct (`viewOnce`/`viewMode`) para imagens e vídeos via fluxo privado `raven_attachment`.
- Efeitos de voz locais antes do upload (`recordingEffect`/`voiceEffect`) e mapper injetável para campo nativo confirmado.
- Eventos ampliados: `message_send`, `revoke_message`, `message_reaction`, `message_seen`, `typing_start`/`typing_stop`, `media_upload`, `raw_request` e `raw_response` sanitizados.
- MCP com ferramentas, recursos e prompts em inglês; transporte injetado e delegação ao `IGClient`.
- Transportes HTTP/HTTPS nativos e renderizadores/utilitários de mídia sem dependências de runtime.
- Guias em português por recurso, catálogo de exemplos executáveis e testes automatizados.

### Segurança

- Allowlist de URLs, proteção contra SSRF/leitura local em helpers de URL, merges seguros e redação de segredos no MCP/logs.

### Alterado

- Documentação e exemplos alinhados à superfície pública real, sem referências a camadas ou helpers removidos.
- Empacotamento validado offline (CommonJS, ESM, subpaths e instalação limpa) antes do corte da versão.

[0.1.0-beta]: https://github.com/TheKingDevs/igrafy/releases/tag/v0.1.0-beta
