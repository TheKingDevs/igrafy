import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionPath: './sessao.json',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const threadId = process.env.IG_THREAD_ID
    const caminho = process.env.IG_DOCUMENT_PATH ?? './contrato.pdf'
    if (!sessionId || !threadId) {
        throw new Error('Defina IG_SESSION_ID e IG_THREAD_ID antes de executar')
    }

    await client.loginBySessionId(sessionId)

    // O nome exibido e a extensão vêm de `fileName`/MIME; o arquivo pode ser PDF, DOCX, ZIP etc.
    const enviado = await client.sendDocumentFromFile({ threadId }, caminho, {
        fileName: 'contrato.pdf',
        mimetype: 'application/pdf'
    })
    console.log('Documento enviado:', enviado.id, enviado.status)

    // Alternativas: `sendDocument(threadId, bytes, { fileName, mimetype })`
    // e `sendDocumentFromURL(threadId, urlDaMidia)`.
}

void main()
