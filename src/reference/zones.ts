/** Timezone helpers ported from the reference zones.py (offsets are minutes, like timedelta). */

export const CET = Object.freeze({
    name: 'CET',
    utcoffset: (): number => 60,
    dst: (): number => 120
})

export const UTC = Object.freeze({
    name: 'UTC',
    utcoffset: (): number => 0,
    dst: (): number => 0
})

/** Reference-style utcoffset helper accepting either exported timezone object. */
export const utcoffset = (zone: 'CET' | 'UTC' = 'CET'): number =>
    (zone === 'CET' ? CET : UTC).utcoffset()

/** Reference-style dst helper accepting either exported timezone object. */
export const dst = (zone: 'CET' | 'UTC' = 'CET'): number => (zone === 'CET' ? CET : UTC).dst()

/** Resolve a reference timezone name to Instagram's timezone offset in seconds. */
export const timezoneOffsetForName = (
    name: string | undefined,
    date: Date = new Date()
): number | undefined => {
    const normalized = (name ?? '').trim().toUpperCase()
    if (normalized === 'CET') return (CET.utcoffset() + CET.dst()) * 60
    if (normalized === 'UTC' || normalized === 'GMT') return UTC.utcoffset() * 60
    if (normalized === 'LOCAL') return -date.getTimezoneOffset() * 60
    return undefined
}
