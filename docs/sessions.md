# Sessões

## Stores incluídos

| Classe / valor       | Persistência           | Uso típico                               |
| -------------------- | ---------------------- | ---------------------------------------- |
| `MemorySessionStore` | Memória                | Testes, exemplos, processos efêmeros     |
| `FileSessionStore`   | Arquivo JSON           | Base para stores em disco                |
| `JsonSessionStore`   | JSON                   | `sessionStore: 'json'` + `sessionPath`   |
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

`SessionData` contém cookies (com seus escopos de domínio/path/`Secure`/expiração), `authorizationData`, `uuids`, dispositivo, locale, país, `sessionid`, estado FBNS e chaves USDID/attestation. O cliente salva automaticamente após login e atualizações relevantes, em arquivo `0600` nos stores em disco.

O estado efêmero de uma tentativa de login CAA (`aac`, waterfall) não faz parte da sessão: nunca é gravado nem restaurado, e valores legados encontrados em sessões antigas são descartados na leitura. Ao invalidar a sessão guardada, trocar de username ou fazer logout, cookies, escopos, `userId` e os cabeçalhos de identidade (`IG-U-*`, região, claim) são limpos juntos; o logout também descarta a identidade USDID/attestation. Trocar o `phoneId` via `setUuids()` limpa a identidade USDID, que pertence ao aparelho anterior.

```ts
const settings = client.exportSettings()
await client.importSettings(settings)

// Equivalentes via client.auth, com arquivo:
await client.dumpSettings('./settings.json') // permissão 0600
const loaded = await client.loadSettings('./settings.json')
await client.setSettings(loaded)
```

`exportSettings()`/`getSettings()` devolvem um objeto serializável com a
sessão e os campos de contexto (`country`, `countryCode`, `locale`,
`timezoneOffset`, `timezoneName`, `pushDisabled`, `publicUserAgent`,
`publicGraphqlUserAgent`, `requestTimeout`, `retries`); trate-o como
segredo. `importSettings()`/`setSettings()` aceitam objeto ou JSON em
string e restauram todos esses campos, persistindo-os com a sessão. Os
setters de runtime (`setApp`, `setUserAgent`, `setTimezoneName`,
`setPushDisabled`, `setCountryCode`, `setIgURur`, `setIgWwwClaim`,
`setRetryConfig`) também persistem, então uma sessão recarregada do store
volta com os mesmos valores.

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
