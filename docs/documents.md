# Documentos e arquivos no Direct

O Direct aceita arquivos arbitrários como anexo de documento. O `igrafy` expõe esse fluxo em três
atalhos, todos delegando para `send()` com `type: 'document'`:

```ts
await client.sendDocumentFromFile(threadId, './contrato.pdf')
await client.sendDocument(threadId, bytes, {
    fileName: 'planilha.xlsx',
    mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
})
await client.sendDocumentFromURL(threadId, 'https://exemplo.com/relatorio.pdf')
```

O exemplo executável fica em `examples/mensagens/exemplos/envio-de-documento.ts`.

## Como funciona

1. O arquivo é enviado para `https://rupload.facebook.com/messenger_file/<nome>` com
   `file_type: FILE_ATTACHMENT`, `x-entity-type` igual ao MIME e `offset: 0`.
2. O broadcast usa `direct_v2/threads/broadcast/file_attachment/` com `attachment_fbid` e
   `allow_full_aspect_ratio`.
3. O item recebido na thread aparece como `item_type: "media"` com `media.media_type: 26`.
   Os metadados do arquivo ficam em `media.file_versions[0]`: `title_text` (nome exibido),
   `file_size`, `file_extension` e `playable_url`.

## Nome e MIME

O nome exibido vem de `fileName` quando informado; caso contrário, usa o nome local do arquivo.
A extensão é preservada do nome ou inferida do MIME (`application/pdf` → `.pdf`,
`text/plain` → `.txt`, e assim por diante). Formatos sem extensão conhecida continuam aceitos;
informe `fileName` e `mimetype` para obter um anexo previsível.

A resolução local reconhece PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, CSV e ZIP. URLs com
`content-type` de documento também são aceitas por `sendDocumentFromURL`.

## Limitações

- **Experimental:** o fluxo de documento/`sendFile` está implementado e testado offline
  (payload, upload e broadcast), mas ainda não foi confirmado de ponta a ponta ao vivo
  nesta versão; trate-o como experimental até essa confirmação.

- Modos efêmeros (`viewOnce`/`viewMode`) valem apenas para imagem e vídeo; documentos geram
  `TypeError` se combinados com esses modos.
- Efeitos de voz e `nativeVoiceEffect` continuam restritos a áudio.
- O Instagram pode limitar envios repetidos de arquivos na mesma thread. O upload e o broadcast
  ainda retornam ACK; se uma sequência de documentos não aparecer no histórico, aguarde antes de
  repetir para não intensificar o throttling.

## Estado do contrato

O contrato acima descreve o formato implementado e coberto por testes offline
(payload, upload e broadcast com respostas simuladas). Ele ainda **não** foi
confirmado de ponta a ponta contra uma conta ao vivo: não há registro
rastreável de um envio real aceito e exibido na thread. Até essa confirmação,
trate o recurso como experimental.

> Estado: experimental. O envio usa o `upload_id` real do anexo e rejeita id
> ausente ou zero, mas o contrato completo de documento ainda deve ser
> tratado como sujeito a confirmação ao vivo; mantenha tratamento de erro e
> evite repetir envios em sequência sem verificar a thread.
