# Conta e perfil

`client.account` lê e altera o perfil autenticado. Operações de escrita devem
ser testadas apenas em contas próprias ou autorizadas.

## Perfil

```ts
const conta = await client.account.info()
const perfil = conta.user ?? conta

await client.account.setBiography('Nova bio pelo igrafy')
await client.account.setExternalUrl('https://example.com')
await client.account.changePicture('./avatar.jpg')
```

| Método                             | Retorno      | Descrição                        |
| ---------------------------------- | ------------ | -------------------------------- |
| `info()`                           | `JsonRecord` | `accounts/current_user/`         |
| `accountInfo()`                    | `JsonRecord` | Somente o objeto `user`          |
| `edit(data)` / `accountEdit(data)` | `JsonRecord` | Edição genérica do perfil        |
| `setBiography(text)`               | `boolean`    | Atualiza a bio                   |
| `setExternalUrl(url)`              | `JsonRecord` | Adiciona link externo            |
| `removeBioLinks(ids)`              | `JsonRecord` | Remove links da bio              |
| `changePicture(path)`              | `JsonRecord` | Upload e troca da foto de perfil |
| `accountSetAiInfo(enabled)`        | `JsonRecord` | Rótulo de conteúdo gerado por IA |

## Privacidade e segurança

```ts
await client.account.setPrivate()
await client.account.setPublic()
await client.account.changePassword('senha-atual', 'nova-senha')

const seguranca = await client.account.securityInfo()
```

Também existem aliases com nomes da implementação de referência:
`accountSetPrivate`, `accountSetPublic`, `accountSecurityInfo`,
`accountSetBiography`, `accountChangePicture`, `change_password` e outros.

## E-mail e telefone

```ts
await client.account.sendConfirmEmail('email@example.com')
await client.account.confirmEmail('email@example.com', '123456')

await client.account.sendConfirmPhone('+5511999999999')
await client.account.confirmPhone('+5511999999999', '123456')
```

## Conversão profissional

```ts
await client.account.accountConvertToBusiness({ categoryId: '2347428775505624' })
await client.account.accountConvertToCreator({ categoryId: '2347428775505624' })
await client.misc.convertToProfessional({ toAccountType: 3 })
```

`accountConvertToBusiness`, `accountConvertToCreator` e
`accountConvertToProfessional` mudam o tipo da conta. Não há desfazer
automático. `client.misc` expõe os mesmos fluxos como `convertToBusiness`,
`convertToCreator` e `convertToProfessional`.

## Novidades e recuperação de senha

```ts
const novidades = await client.account.newsInbox(false)
await client.account.sendPasswordReset('usuario')
await client.account.resetPassword('usuario')
```

## Exemplo completo

Veja [`examples/conta/exemplos/perfil-e-privacidade.ts`](../examples/conta/exemplos/perfil-e-privacidade.ts).

`account.edit()` parte do perfil atual completo, preservando campos como
e-mail e telefone quando eles não são alterados, e grava a biografia uma
única vez. `changePassword()` envia a requisição assinada com o token CSRF
da sessão.
