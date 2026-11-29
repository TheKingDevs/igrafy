# Sessões

## Stores incluídos

| Classe / valor | Persistência | Uso típico |
|---|---|---|
| `MemorySessionStore` | Memória | Testes, exemplos, processos efêmeros |
| `FileSessionStore` | Arquivo JSON | Base para stores em disco |
| `JsonSessionStore` | JSON | `sessionStore: 'json'` + `sessionPath` |
| `SqliteSessionStore` | SQLite (`node:sqlite`) | `sessionStore: 'sqlite'` + `sessionPath` |

```ts
import { createSessionStore, JsonSessionStore, MemorySessionStore } from 'igrafy'

const store = createSessionStore('memory')
const jsonStore = new JsonSessionStore('./sessao.json')
const client = new IGClient({ sessionStore: store })
```

## Contrato `SessionStore`

```ts
interface SessionStore {
    load(): Promise<SessionData | null>
    save(data: SessionData): Promise<void>
    clear(): Promise<void>
}
```

Um store customizado pode ser qualquer objeto com esses três métodos. Isso permite integrar cofres, bancos próprios ou armazenamento remoto sem alterar o cliente.

## Dados persistidos

`SessionData` contém cookies, `authorizationData`, `uuids`, dispositivo, locale, país, `sessionid`, estado FBNS e chaves USDID/attestation. O cliente salva automaticamente após login e atualizações relevantes.

```ts
const settings = client.exportSettings()
await client.importSettings(settings)
```

`exportSettings()` devolve um objeto serializável; trate-o como segredo. `importSettings()` aceita objeto ou JSON em string.

## Configuração do dispositivo

```ts
client.setDevice({ model: 'SM-S918B', manufacturer: 'samsung' })
client.setLocale('pt_BR')
client.setCountry('Brasil', 55)
client.setTimezoneOffset(-10800)
client.setUuids({ uuid: '...', phoneId: '...', androidDeviceId: '...' })
```

`IG_DEFAULT_DEVICE` contém o perfil padrão; `buildUserAgent()` e `buildSoftware()` derivam os cabeçalhos correspondentes.

## FBNS

```ts
const auth = client.getFbnsAuth()
client.setFbnsAuth(auth)
```

Ative `realtime.fbns: true` para registrar o dispositivo de push. O estado FBNS (`ck`, `cs`, `di`, `ds`, `sr`, `rc`) é persistido junto com a sessão quando há store em disco.

## Segurança

- Adicione `sessao.json`, `sessao.db` e `*.db` ao `.gitignore` — o repositório já faz isso.
- Restrinja permissões do arquivo de sessão no sistema operacional (`chmod 600`).
- Nunca envie o conteúdo da sessão para logs, MCP ou terceiros.
- Para descartar a sessão, use `await client.logout()` (limpa o store) ou `store.clear()`.
