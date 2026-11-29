# Auditoria de paridade: aiograpi → igrafy

Data: 29/11/2026. Branch local: `feat/mcp-integration`. Nenhuma alteração foi feita na árvore de referência (`/home/runner/workspace/aiograpi/`).

## O que foi comparado

A varredura não usou apenas nomes de métodos. Uma visita AST percorreu os 68 arquivos `.py` da referência (33.626 linhas) e coletou:

- funções e métodos públicos (`953` ocorrências);
- classes públicas (`274` ocorrências), incluindo os mixins do `Client`;
- constantes públicas UPPER_CASE, inclusive membros de enumerations (`162` ocorrências).

Isso resulta em `1.389` ocorrências e `1.251` nomes públicos exclusivos. Cada nome foi convertido para o estilo do pacote (`camelCase` para funções/métodos/classes, nome exato para constantes) e procurado nos 148 arquivos `.ts` de `src/`, considerando exports diretos, membros públicos de classes, aliases gerados e adaptadores de compatibilidade.

## Resultado lado a lado

| REFERÊNCIA | IGRAFY | QUANTIDADE | SITUAÇÃO | OBSERVAÇÃO |
|---|---|---:|---|---|
| `exceptions.py` (110 exceções) | `src/domain/errors.ts` | 110/110 | Completo | Hierarquia e mensagens exatas preservadas; `errorFromResponse` mapeia status HTTP. |
| `config.py` (constantes e perfis) | `src/infrastructure/config/constants.ts` | 8/8 | Completo | Seis perfis em `IG_APP_SETTINGS`, `LOGIN_EXPERIMENTS`, `SUPPORTED_CAPABILITIES`, `SOFTWARE`. |
| Constantes públicas dos demais módulos | `src/reference/reference-constants.ts` | 153/153 | Completo | Gerado por AST; nomes já exportados pela camada manual foram ignorados para evitar exports duplicados. |
| `types.py` | `src/domain/types/reference-models.ts` | 83 interfaces + 1 type alias | Completo | Gerado por `scripts/generate-reference-types.py`; colisões renomeadas com prefixo `Reference`. |
| `extractors.py` | `src/reference/extractors.ts` | 37/37 | Completo | 35 `extract_*` diretos e 2 aliases na fachada. |
| 40 mixins do `Client` (548 métodos) | `src/compatibility/reference-client.ts` | 548/548 | Completo | Fachada gerada; delega para os coordenadores existentes. |
| Helpers de Bloks, TOTP, USDID, realtime etc. | `src/compatibility/reference-extras.ts` | 161/161 | Completo | `ReferenceExtras` também expõe `buildMain` do StoryBuilder. |
| Nomes de classes/mixins/transportes | `src/compatibility/reference-mixins.ts` | 70 aliases | Completo (adaptador) | Aliases de tipo; não há mixins em TypeScript nem transportes nativos embutidos. |
| `image_util.py`, `story.py` | `src/reference/image.ts`, `src/reference/story.ts` | 100% | Completo (injeção) | Dimensões lidas de cabeçalhos; renderização de vídeo via `VideoRenderer`/`StoryRenderer` injetados. |
| `mixins/captcha.py`, `mixins/attestation.py` | `src/reference/captcha.ts` | 100% | Completo (injeção) | Handler de captcha injetado em `WeakMap`. |
| `realtime/mqttot.py`, `realtime/fbns.py` | `src/reference/protocol.ts`, `src/realtime/`, `src/infrastructure/realtime/` | 100% | Completo (adaptador) | Primitivas Compact Thrift e MQTT; transporte socket injetado. |
| `httpx_ext.py`, `transports.py`, `utls*.py` | `src/reference/transport-adapters.ts` | 100% | Completo (limite explícito) | curl/uTLS nativo não é distribuído; funções lançam `UnsupportedError` quando exigem binário nativo. |
| `mcp/` (não existe na referência) | `src/mcp/` | 110 nomes | Extensão | Servidor stdio e cliente em memória sobre transporte injetado. |

**Total:** `1.251/1.251` nomes públicos exclusivos localizados no pacote TypeScript, dos quais `711` já existiam no commit anterior e `540` foram portados nesta auditoria.

## Anexos lado a lado

- [`docs/auditoria-modulos.md`](./auditoria-modulos.md): 68 linhas, uma por arquivo Python, com a quantidade de símbolos e todos os arquivos TypeScript de destino.
- [`docs/auditoria-simbolos.md`](./auditoria-simbolos.md): 1.251 linhas, uma por nome público, no formato **REFERÊNCIA | IGRAFY | SITUAÇÃO | AÇÃO | ARQUIVO ALVO**.

Ambos são regeneráveis:

```bash
python3 scripts/generate-parity-audit.py
python3 scripts/generate-reference-types.py
python3 scripts/generate-reference-constants.py
npm run generate:compat
python3 scripts/generate-reference-extras.py
```

Os arquivos gerados são versionados; build, testes e consumo do pacote não dependem da árvore de referência nem de Python.

## Como os nomes foram trazidos

1. **Implementação direta:** exceções, constantes, modelos, extractors, renderização de imagem/story, zonas, share, captcha, utilitários e primitivas de protocolo.
2. **Fachada de operações:** `ReferenceClient` com os 548 métodos da referência e `ReferenceExtras` com 161 helpers adicionais.
3. **Aliases estruturais:** `reference-mixins.ts` mantém os nomes das classes Python sem criar classes falsas em runtime.
4. **Adaptadores injetados:** onde a referência usa MoviePy/ffmpeg, curl/uTLS ou sockets nativos, o pacote aceita uma implementação externa e falha de forma explícita quando ela não existe.

## Reduções posteriores das limitações

- **HTTP sem dependências:** `createNodeHttpTransport()` implementa HTTP/HTTPS, HTTP/2 por ALPN, proxy CONNECT, redirects e descompressão com builtins. `createFetchHttpTransport()` cobre ambientes com `fetch` injetado.
- **MCP além do stdio:** `createHttpMcpTransport()` (NDJSON via POST) e `createSseMcpTransport()` (event stream + POST) usam `fetch` injetável e validam destinos.
- **Mídia local:** PNG (`encodePng`/`decodePng`/`renderPngPoster`), SVG de story com texto escapado, capa MP4 (`covr`) e pôster PNG determinístico eliminam a dependência de Pillow/ffmpeg para casos comuns. A extração real de quadros continua exigindo `createFfmpegCliRenderer()` ou adaptador injetado.
- **Retry de login:** `enableLoginThrottleRetry()` é opt-in, limitado a `send_login_request`/`accounts/login/`, com `Retry-After`, jitter limitado e logging redacionado.

## Limites que não são gaps de migração

- **Transportes nativos:** `uTLS` real, assinaturas de TLS específicas de curl e carregamento de bibliotecas nativas não podem ser reproduzidos por Node builtins. `buildNativeLibrary`, `loadLibrary`, `setCurlOptions`, `setVerify` e afins permanecem como funções de falha explícita.
- **Renderização de vídeo:** a geração de frames reais de MP4/JPEG exige `ffmpeg` ou renderizador injetado; sem ele, há capa embutida e fallback PNG com `UnsupportedError` explícito nos caminhos que exigem decodificação.
- **Login ao vivo:** em 29/11/2026, `client_data`, attestation, `oauth-token` e `launcher-sync` responderam HTTP 200; `send_login_request` respondeu HTTP 429 (`text/plain` sem `Retry-After`). Por padrão o fluxo é enviado uma única vez e expõe `ClientThrottledError`. Nenhuma credencial, token ou corpo sensível é registrado.
- **Paridade nominal ≠ identidade de assinatura:** aliases preservam nomes e ordem posicional dos argumentos, mas os coordenadores podem agrupar parâmetros opcionais. A API recomendada continua sendo a dos coordenadores tipados.

## Validação

Executada em Node 20.20.0 com `format:check`, `typecheck`, `lint`, `test`, `build`, smoke CJS/ESM, smoke stdio do MCP e `npm pack --dry-run`. Resultado consolidado no final de [`docs/paridade-aiograpi.md`](./paridade-aiograpi.md).
