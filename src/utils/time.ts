export const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms)
    })

export const randomDelay = async (
    range: readonly [number, number] = [0.75, 3.75]
): Promise<void> => {
    const [min, max] = range
    await sleep(Math.round((min + Math.random() * (max - min)) * 1000))
}

/** Instagram timestamps arrive as microseconds since the Unix epoch. */
export const fromMicroseconds = (value: unknown): Date | null => {
    if (value === undefined || value === null || value === '') return null
    return new Date(Math.floor(Number(value) / 1000))
}

/** Delay bounds expressed in seconds, matching reference implementation `delay_range`. */
export const normalizeDelayRange = (
    range: readonly [number, number] | undefined
): readonly [number, number] | undefined => {
    if (!range) return undefined
    const [min, max] = range
    return [Math.min(min, max), Math.max(min, max)]
}
