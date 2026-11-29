import { UnsupportedError } from '../domain/errors.js'

/**
 * Explicit adapters for transport internals that require the native curl/uTLS
 * binaries. The names stay available so callers can discover the boundary;
 * they fail loudly instead of silently pretending to work.
 */
const unsupported = (name: string): never => {
    throw new UnsupportedError(`${name} requires a native transport adapter`)
}

export const buildNativeLibrary = (): never => unsupported('buildNativeLibrary')
export const loadLibrary = (): never => unsupported('loadLibrary')
export const nativeLibraryAsset = (): never => unsupported('nativeLibraryAsset')
export const setCurlOptions = (): never => unsupported('setCurlOptions')
export const setVerify = (): never => unsupported('setVerify')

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
