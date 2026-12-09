# Changelog

Todas as mudanças relevantes deste pacote são documentadas aqui. O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e a versão segue [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [Unreleased]

### Adicionado

- Login CAA com segundo fator: `AuthFlowCoordinator` percorre `entrypoint_async` → `code_entry` → `challenge_picker` e seleciona `EMAIL`, `SMS` ou `AFAD`.
- Correspondência de números (`approve_from_another_device`): o número exibido pelo servidor é lido e devolvido em `number_match`, com `awaitTwoFactorApproval()` para aguardar a aprovação.
- `IGClient.login(user, pass, code, { twoFactorMethod })`, `selectTwoFactorMethod()` e `awaitTwoFactorApproval()`; `TwoFactorRequired` passa a expor `two_step.methods`, `two_step.screen` e `two_step.number_match`.
- `DiscoveryCoordinator.webSearchUsers()` para buscar contas pela caixa de busca web (doc-id `PolarisSearchBoxRefetchableQuery`).
- `DiscoveryCoordinator.mediaSearchTopGql()` e `mediaSearchTopGqlChunk()` para mídia da busca "Top" mobile, com cursor paginado e deduplicação entre páginas.
- `StoriesCoordinator.userStoriesWeb()` para stories via GraphQL web moderno (`PolarisStoriesV3ReelPageStandaloneQuery`).
- `PublicApi.webTokens()` + opções `includeLsd`/`includeFbDtsg`/`friendlyName` em `docIdGraphqlRequest()`, com cache dos tokens `lsd`/`fb_dtsg` da página web autenticada.
- Envio de documentos e arquivos no Direct: `sendDocument()`, `sendDocumentFromFile()` e `sendDocumentFromURL()`, com upload em `messenger_file` e broadcast `file_attachment`; o item é entregue como `media_type: 26`.

### Corrigido

- Ignora posições de marcação de usuário inválidas em itens da busca Top, preservando `x`/`y` válidos e evitando descartar o carrossel inteiro.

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
