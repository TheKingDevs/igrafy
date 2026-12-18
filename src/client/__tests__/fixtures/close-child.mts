/**
 * Child-process fixture for client-close tests: performs one local
 * request through the client's built-in transport, closes the client
 * twice and then simply ends. No process.exit: if a pooled socket, an
 * HTTP/2 session or a proxy tunnel still holds the event loop, this
 * process hangs and the parent test times out.
 *
 * Modes: `h2` (native-http2, body consumed), `pinned-proxy` (pinned
 * fetch through a CONNECT proxy, body deliberately left unread so only
 * close() can release the tunnel socket).
 */
import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttp2Server } from 'node:http2'
import { connect } from 'node:net'
import { IGClient } from '../../IGClient.js'
import { createIGClientDependencies } from '../../IGClientFactory.js'

const mode = process.argv[2]

if (mode === 'h2') {
    const server = createHttp2Server()
    server.on('stream', (stream) => {
        stream.respond({ ':status': 200, 'content-type': 'text/plain' })
        stream.end('ok')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const dependencies = createIGClientDependencies({
        httpTransport: 'native-http2',
        allowPrivateHosts: true,
        realtime: { autoConnect: false }
    })
    const client = new IGClient(dependencies)
    const response = await dependencies.env.context.fetchImpl(`http://127.0.0.1:${port}/`)
    console.log('h2', response.status, await response.text())
    server.close()
    await client.close()
    await client.close()
    console.log('closed')
} else if (mode === 'pinned-proxy') {
    const origin = createHttpServer((_request, response) => {
        response.writeHead(200, { 'content-type': 'text/plain' })
        response.end('ok')
    })
    await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve))
    const originPort = (origin.address() as { port: number }).port
    const proxy = createHttpServer()
    proxy.on('connect', (request, clientSocket) => {
        const [host, port] = (request.url ?? '').split(':')
        const upstream = connect(Number(port), host, () => {
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
            upstream.pipe(clientSocket)
            clientSocket.pipe(upstream)
        })
        upstream.on('error', () => clientSocket.destroy())
    })
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    const proxyPort = (proxy.address() as { port: number }).port
    const dependencies = createIGClientDependencies({
        allowPrivateHosts: true,
        proxy: `http://127.0.0.1:${proxyPort}`,
        realtime: { autoConnect: false }
    })
    const client = new IGClient(dependencies)
    const response = await dependencies.env.context.fetchImpl(`http://127.0.0.1:${originPort}/`)
    console.log('pinned-proxy', response.status)
    // Body intentionally unread: the tunnel socket stays open until
    // close() destroys it.
    origin.close()
    proxy.close()
    await client.close()
    await client.close()
    console.log('closed')
} else {
    throw new Error(`unknown mode: ${mode}`)
}
