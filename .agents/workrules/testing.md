# Testes

## Stack

- Runner nativo do Node: `node --import tsx --test`.
- Arquivos de teste: `src/**/__tests__/*.test.ts`, **colocados ao lado** do módulo testado.
- Sem dependência de framework externo (o projeto não tem dependências de runtime).

## Comandos

```bash
npm test          # roda toda a suíte
npm run test:watch # modo watch
npm run typecheck # garante que os testes também tipam
```

## O que testar, por camada

| Camada            | Foco do teste                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `domain/`         | Entidades e regras puras: normalização de ids, timestamps, reações, flags.               |
| `application/`    | Casos de uso e coordenadores com **portas fake** (interfaces implementadas em memória).  |
| `infrastructure/` | Adaptadores com `fetch`/socket mockados: assinatura, headers, parse de resposta e erros. |
| `client/`         | Helpers e raiz de composição; fluxo `send`/upload com dependências trocadas.             |
| `mcp/`            | `tools/list`, `tools/call`, validação de schema, `resources`, `prompts`, transporte.     |

## Regras

- Cada bug corrigido (`fix`) deve vir com um teste que o reproduza.
- Cada recurso novo (`feat`) deve vir com testes do caminho feliz e dos erros relevantes.
- Testes determinísticos: sem rede real, sem relógio real quando puder injetar o tempo.
- Nomeie o teste pelo comportamento: `serializes Direct recipient ids as JSON numbers`.
- Um `test` por comportamento; agrupe cenários com `describe`/`test`.
- Não deixe `console.log` nem `.only` na suíte.
- Não baixe cobertura de forma artificial: prefira testar comportamento observável.
- Testes também precisam passar em `npm run typecheck` e `npm run lint`.

## Definição de pronto

- `npm run typecheck` verde.
- `npm run lint` verde.
- `npm test` verde (0 falhas).
- `npm run format:check` verde.
