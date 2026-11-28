export const toStreamBuffer = async (value: unknown): Promise<Buffer> => {
    if (value instanceof Uint8Array) return Buffer.from(value)
    if (value instanceof ArrayBuffer) return Buffer.from(value)
    if (value && typeof value === 'object' && 'pipe' in value) {
        const chunks: Buffer[] = []
        for await (const chunk of value as unknown as AsyncIterable<Uint8Array>)
            chunks.push(Buffer.from(chunk))
        return Buffer.concat(chunks)
    }
    throw new TypeError('Unsupported media input')
}
