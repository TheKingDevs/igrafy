# Política de segurança

## Reportar uma vulnerabilidade

Não abra uma issue pública. Envie o relato para `security@thekingdevs.example` com:

- descrição do impacto e do cenário de exploração;
- versão do pacote e versão do Node.js;
- passos mínimos de reprodução sem credenciais reais.

Você receberá uma confirmação em até 5 dias úteis. A correção e a divulgação são coordenadas antes de qualquer publicação.

## Credenciais e sessões

- Use variáveis de ambiente (`IG_TEST_USER`, `IG_TEST_PASS`, `IG_SESSION_ID`) em testes manuais e exemplos.
- Nunca comite `sessao.json`, cookies, tokens `authorization`, chaves USDID/attestation ou segredos TOTP.
- A biblioteca não registra corpos de requisição/resposta, cookies nem tokens. O helper `dumpInstaman` devolve apenas um resumo com credenciais removidas.
- Desligue a verificação TLS apenas em proxies de inspeção corporativos conhecidos; a configuração padrão é segura.

## Limites operacionais

O `igrafy` não distribui binários nativos curl/uTLS. Transportes são injetados e funções que exigem recursos nativos falham de forma explícita. O login depende da disponibilidade e dos limites do Instagram; uma resposta HTTP 429 é devolvida como `ClientThrottledError` sem repetir o envio de credenciais.

## Dependências

O pacote não tem dependências de runtime. Dependências de desenvolvimento são fixadas no lockfile e atualizadas deliberadamente.
