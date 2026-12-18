# Segurança

## Responsabilidade

Use a biblioteca apenas com contas próprias ou explicitamente autorizadas. Respeite limites de requisição e termos de uso da plataforma. A automatização de login com senha pode ser bloqueada pelo Instagram; isso é tratado como limite externo, não como falha da biblioteca.

## Credenciais e sessão

- `IG_TEST_USER` e `IG_TEST_PASS` são lidos somente de variáveis de ambiente nos exemplos.
- `IG_SESSION_ID` também deve vir do ambiente, nunca de literais no código.
- O arquivo de sessão contém cookies e tokens e é gravado com permissão `0600`. `.gitignore` já ignora `.session/`, `sessao.json`, `sessao.db` e `*.db`; mantenha caminhos customizados dentro de `.session/` ou fora do repositório.
- Use `await client.logout()` ou `store.clear()` para descartar sessões.
- `exportSettings()` devolve um objeto sensível: não o envie para logs, MCP ou serviços terceiros.

## Limites de logging

O logger (`ConsoleLogger`, `createNoopLogger`) recebe apenas metadados: método HTTP, endpoint, status e duração. Nunca cookies, `authorization`, `IG_TEST_PASS`, `#PWD_...`, `aac`, respostas de attestation ou corpos de mensagens.

No MCP, `igrafy_status` e `igrafy://client/status` expõem somente `state`, `userId`, `locale` e `appVersion`. Ferramentas com falha retornam texto sanitizado por `sanitizeMcpText`. Em stdio, a stdout é reservada para JSON-RPC; use stderr para diagnósticos.

## Transportes e proxy

- Prefira `https` e mantenha verificação TLS ativa.
- `setProxy()` com credenciais deve receber URLs de fontes confiáveis; o valor não deve ser logado.
- Sem `fetchImpl` injetado, o cliente usa o transporte pinned embutido (`createPinnedFetch()`): ele resolve o DNS, rejeita o destino se qualquer resposta A/AAAA for privada/reservada e conecta somente nos endereços validados, mantendo o hostname original para `Host`, SNI e verificação de certificado. Isso fecha DNS rebinding/TOCTOU entre validação e conexão.
- `fetchImpl` injetado é um override confiável: validação de DNS e pinning passam a ser responsabilidade do transporte injetado. O mesmo vale para qualquer proxy — embutido ou `dispatcher` do chamador — porque quem resolve o destino é o proxy: tráfego com proxy está fora da garantia de pinning, e o resolvedor da origem nem é chamado. Redirecionamentos continuam sendo seguidos manualmente com revalidação de cada salto (allowlist, HTTPS, host privado) nos caminhos de API, mídia e MCP, desde que o transporte respeite `redirect: 'manual'`.
- Proxy embutido (`proxy`, `retryConfig.transport.proxy`, `setProxy()`): CONNECT para proxy `http://`, TLS até o proxy para `https://`, status 2xx obrigatório com erro por status (407/502 não travam), timeout/abort e `agent: false`. `socks5://` e URL inválida falham com `UnsupportedError`. Sem proxy explícito, o ambiente só é honrado com `NODE_USE_ENV_PROXY=1` (`HTTPS_PROXY`/`https_proxy`/`HTTP_PROXY`/`http_proxy` + `NO_PROXY`); proxy explícito vence ambiente e `NO_PROXY`.
- Cookies são enviados com escopo (domínio, path, `Secure`, expiração, host-only) quando o servidor o declara; cookies restaurados de sessões antigas, sem escopo registrado, continuam sendo enviados para não quebrar a sessão. Indicadores de região/claim e cabeçalhos `IG-U-*` só são ecoados depois do login.
- O estado efêmero de uma tentativa CAA (`aac`, waterfall) nunca é persistido nem restaurado da sessão; cada prepare gera um waterfall novo. O header de identidade do dispositivo tem TTL de 1h, é renovado no prepare com margem de 300s, nunca é enviado vencido e é limpo ao trocar o `phoneId`.
- `allowPrivateHosts: true` (cliente, mídia, MCP e transportes Node) é o opt-out explícito para desenvolvimento local: permite destinos privados/reservados e, no MCP, `http` puro. Não habilite para URLs vindas de payloads ou de terceiros.
- `dnsResolver`/`resolver` permite injetar a resolução DNS do transporte embutido (testes, resolvedor corporativo); as respostas continuam validadas.
- `createNodeHttpTransport()`, `createFetchHttpTransport()` e o adaptador `native-http2` também validam DNS e fazem pinning sem proxy e tunelam via CONNECT com proxy, usando apenas builtins do Node; `normalizeCurlOptions()` valida opções curl conhecidas e reporta as não suportadas. `native-http2` é o transporte recomendado para login; o padrão global segue `fetch` porque mídia/streaming ainda não foram provados sobre HTTP/2.

## Adaptadores nativos e externos

A biblioteca não carrega nem executa `.so`, `.dylib` ou binários externos. Perfis que dependeriam de curl/uTLS chamam `impersonationUnsupported()` e lançam `UnsupportedError`. Efeitos de voz exigem um adaptador ffmpeg injetado explicitamente (`createFfmpegRecordingEffect`); sem ele, o áudio original segue sem alteração.

Renderizadores SVG/PNG são gerados localmente por utilitários do pacote. Para processamento externo, injete um adaptador auditado no nível da aplicação e não passe credenciais ao processo.

## Validação de entrada

- URLs de API e de mídia passam por `assertSafeHttpUrl`: apenas `http(s)`, sem credenciais na URL e sem hosts privados/reservados por padrão, incluindo grafias alternativas de IP (`0x7f.1`, `2130706433`, IPv4 mapeado em IPv6, link-local `fe80::/10` completo). Destinos fora de `instagram.com`, `ig.me` e domínios configurados nunca recebem `Cookie` ou `Authorization`; redirecionamentos das APIs são seguidos manualmente e cada salto precisa continuar dentro da allowlist em HTTPS.
- `createHttpMcpTransport()` e `createSseMcpTransport()` exigem HTTPS e permitem `localhost`/destinos privados somente com `allowPrivateHosts: true`; redirecionamentos são revalidados a cada salto e linhas e eventos têm limite de tamanho.
- `resolveMedia()` impõe limite de bytes (cancelando o corpo ao excedê-lo), valida `content-type`, segue no máximo três redirecionamentos validando cada destino, rejeita downgrade `https`→`http` e aborta downloads sem dados por mais de `timeoutMs` (padrão 30s de inatividade, não prazo total). Helpers `...FromURL` não aceitam caminhos locais; use `...FromFile` para arquivos.
- `safeMerge()` e `sanitizeRecord()` descartam `__proto__`, `prototype` e `constructor` em objetos vindos de rede ou de configuração.
- `igrafy_import_session` devolve apenas `ok`, `userId` e `username`; o `sessionid` nunca volta no resultado do MCP.
- `parseMcpMessage` valida frames antes de despachá-los.
- `validateSendOptions` rejeita combinações inválidas de destinatário/conteúdo.
- Extractors normalizam dados vindos da API e não confiam em formato de `payload`.
- Stores em disco gravam apenas dados da sessão, sem execução de conteúdo: JSON é analisado como dados, não como código.

## Captura HTTP de baixo nível

- `client.onAny(...)` e `client.setHttpCapture(...)` são ferramentas de depuração/interceptação.
- `setHttpCapture(true)` inclui corpos redigidos em `raw_request`/`raw_response`; `setHttpCapture(true, { raw: true })` expõe corpos sem filtro.
- O modo raw pode expor tokens, `sessionid`, cookies, senhas e conteúdo de mensagens. Habilite apenas em ambiente controlado e trate/descartar os dados capturados com cuidado.

## Reportar vulnerabilidades

Não abra issue pública. Envie o relato para `thekingkodersdevs@gmail.com` conforme [`SECURITY.md`](../SECURITY.md), incluindo versão, passos de reprodução e impacto — sem anexar credenciais reais.
