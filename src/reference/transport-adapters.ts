import { createHash } from 'node:crypto'
import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
    NativeHttpTransport,
    NativeLibraryAsset,
    Session
} from '../compatibility/reference-mixins.js'
import { UnsupportedError } from '../domain/errors.js'
import {
    createNodeHttpTransport,
    normalizeCurlOptions,
    type NodeHttpTransportOptions
} from '../infrastructure/http/node-transport.js'

/** Native-only adapters fail loudly; Node-backed equivalents are explicit factories. */
const unsupported = (name: string): never => {
    throw new UnsupportedError(`${name} requires a native transport adapter`)
}

export interface NativeDescriptor {
    readonly filename: string
    readonly sha256: string
    readonly selfSha256: string
    readonly transport?: NodeHttpTransportOptions
}

export interface BuildNativeLibraryOptions {
    readonly sourcePath?: string
    readonly rebuild?: boolean
    readonly kind?: 'node' | 'c-shared'
}

/** Write a deterministic transport descriptor; never build or load native code. */
export const buildNativeLibrary = async (
    directory: string,
    options: BuildNativeLibraryOptions = {}
): Promise<string> => {
    if (options.kind === 'c-shared') {
        throw new UnsupportedError(
            'Building native shared libraries requires an external toolchain'
        )
    }
    const info = await stat(directory)
    if (!info.isDirectory()) throw new UnsupportedError(`Not a directory: ${directory}`)
    const source = options.sourcePath ?? join(directory, 'transport.json')
    const bytes = await readFile(source)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const filename = `${sha256}.transport.json`
    const target = join(directory, filename)
    const unsigned = { filename, sha256, transport: { verify: true } }
    const selfSha256 = createHash('sha256').update(JSON.stringify(unsigned)).digest('hex')
    const descriptor: NativeDescriptor = { ...unsigned, selfSha256 }
    const temporary = join(directory, `.${filename}.${process.pid}.tmp`)
    await writeFile(temporary, JSON.stringify(descriptor, null, 2), { mode: 0o600 })
    await rename(temporary, target)
    await writeFile(
        join(directory, 'build.json'),
        JSON.stringify({ path: target, sha256, selfSha256 }),
        { mode: 0o600 }
    )
    return target
}

/** Read and verify the descriptor receipt produced by `buildNativeLibrary`. */
export const nativeLibraryAsset = async (directory = '.'): Promise<NativeLibraryAsset> => {
    const receiptPath = join(directory, 'build.json')
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8')) as {
        path?: string
        sha256?: string
        selfSha256?: string
    }
    if (!receipt.path || !receipt.sha256 || !receipt.selfSha256) {
        throw new UnsupportedError('Invalid native library receipt')
    }
    const descriptor = JSON.parse(await readFile(receipt.path, 'utf8')) as NativeDescriptor
    if (
        descriptor.sha256 !== receipt.sha256 ||
        descriptor.selfSha256 !== receipt.selfSha256 ||
        descriptor.filename !== descriptor.sha256 + '.transport.json'
    ) {
        throw new UnsupportedError('Native library descriptor digest mismatch')
    }
    return {
        filename: descriptor.filename,
        sha256: descriptor.sha256,
        url: new URL(`file://${receipt.path}`).toString()
    }
}

/** Load a verified JSON descriptor as a Node HTTP transport; never dlopen native code. */
export const loadLibrary = async (
    path: string,
    options: NodeHttpTransportOptions = {}
): Promise<NativeHttpTransport> => {
    const bytes = await readFile(path)
    const magic = bytes.subarray(0, 4).toString('latin1')
    if (magic.startsWith('\x7fELF') || magic.startsWith('MZ')) {
        unsupported('loadLibrary')
    }
    const descriptor = JSON.parse(bytes.toString('utf8')) as NativeDescriptor
    const unsigned = {
        filename: descriptor.filename,
        sha256: descriptor.sha256,
        transport: descriptor.transport
    }
    const sha256 = createHash('sha256').update(JSON.stringify(unsigned)).digest('hex')
    if (descriptor.selfSha256 !== sha256) {
        throw new UnsupportedError('Native library descriptor digest mismatch')
    }
    return createNodeHttpTransport({ ...(descriptor.transport ?? {}), ...options })
}

export interface CurlOptionsTarget {
    curlOptions?: Record<string, unknown>
    transport?: NativeHttpTransport
}

/** Apply curl-style options to a target, mapping supported ones to Node transport options. */
export const setCurlOptions = (
    target: CurlOptionsTarget,
    options: Readonly<Record<string, unknown>>,
    settings: { readonly strict?: boolean } = {}
): Record<string, unknown> => {
    const normalized = normalizeCurlOptions(options)
    if (settings.strict && normalized.unsupported.length) {
        throw new UnsupportedError(`Unsupported curl options: ${normalized.unsupported.join(', ')}`)
    }
    target.curlOptions = { ...(target.curlOptions ?? {}), ...normalized.known }
    if (!target.transport) target.transport = createNodeHttpTransport(normalized.transport)
    return target.curlOptions
}

/** Update TLS verification on a session and any transport that exposes the setter. */
export const setVerify = (
    session: Session & { verify?: boolean | string; transport?: NativeHttpTransport },
    verify: boolean | string
): boolean => {
    session.verify = verify
    const transport = session.transport as
        { setVerify?: (value: boolean | string) => void } | undefined
    transport?.setVerify?.(verify)
    return true
}

export const aclose = async (resource: {
    close?: () => void | Promise<void>
    aclose?: () => void | Promise<void>
}): Promise<void> => {
    if (resource.aclose) await resource.aclose()
    else if (resource.close) await resource.close()
}

export const flush = async (writer: { flush?: () => void | Promise<void> }): Promise<void> => {
    if (writer.flush) await writer.flush()
}

export const statusCode = (response: { status: number }): number => response.status

export const raiseForStatus = (response: { status: number; ok: boolean }): void => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
}

export const finish = async <T>(source: AsyncIterable<T>): Promise<T[]> => {
    const items: T[] = []
    for await (const item of source) items.push(item)
    return items
}

export const handleAsyncRequest = async (
    transport: { handleAsyncRequest?: (request: unknown) => Promise<unknown> },
    request: unknown
): Promise<unknown> => {
    if (!transport.handleAsyncRequest) return unsupported('handleAsyncRequest')
    return transport.handleAsyncRequest(request)
}

export const dispatchRealtimeSub = async (
    client: { subscribe?: (topics: string | Iterable<string>) => Promise<unknown> },
    topics: string | Iterable<string>
): Promise<unknown> => {
    if (!client.subscribe) return unsupported('dispatchRealtimeSub')
    return client.subscribe(topics)
}

export const dispatchDirectRealtimeEvent = async (
    client: { emit?: (event: string, ...args: unknown[]) => boolean },
    event: string,
    ...args: unknown[]
): Promise<boolean> => {
    if (!client.emit) return unsupported('dispatchDirectRealtimeEvent')
    return client.emit(event, ...args)
}

export const dispatchDirectRealtimePayload = dispatchDirectRealtimeEvent
export const dispatchMessageSync = dispatchDirectRealtimeEvent
