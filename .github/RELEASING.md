# Release e publicação no npm

## Pré-requisitos

- Secret `NPM_TOKEN` no repositório: npm **Automation token** com permissão de publish no pacote `igrafy`.
- `main` com CI verde.
- Tag no formato SemVer: `vX.Y.Z` (ex.: `v0.1.0`).

## Fluxo recomendado

1. Atualize a `main` local:
    ```bash
    git switch main
    git pull --ff-only
    ```
2. Gere o commit e a tag da versão:
    ```bash
    npm run release:patch   # ou release:minor / release:major
    ```
3. Envie o commit e a tag:
    ```bash
    git push --follow-tags
    ```
4. O workflow `Release` valida o código, publica no npm com provenance e cria a GitHub Release.

## Release manual

Em **Actions → Release → Run workflow**:

- informe `vX.Y.Z` no campo `tag`; ou
- deixe vazio para usar a versão atual do `package.json`.

Se a tag ainda não existir, ela é criada no commit selecionado. Se a versão já estiver publicada, o publish é ignorado e a GitHub Release é criada/atualizada.

## Verificação

```bash
npm view igrafy version
npm view igrafy dist-tags
```

- https://www.npmjs.com/package/igrafy
- https://github.com/TheKingDevs/igrafy/releases

## Segurança

- Nunca comite `.npmrc` com token.
- Use um token restrito ao pacote e com expiração curta.
- O publish usa OIDC/provenance (`id-token: write`), vinculando o pacote ao workflow e ao commit.
- Proteja o environment `npm` no GitHub, se configurado, com required reviewers.
