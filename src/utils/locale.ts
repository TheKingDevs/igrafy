/**
 * Derive the ISO country from a locale such as `en_US`, `pt-BR` or
 * `zh_Hans_CN`. Returns `undefined` when the locale carries no two-letter
 * region subtag (for example `es_419` or a bare language).
 */
export const countryFromLocale = (locale: string): string | undefined => {
    const parts = locale.trim().split(/[-_]/).filter(Boolean)
    for (let index = parts.length - 1; index >= 1; index -= 1) {
        const part = parts[index] ?? ''
        if (/^[A-Za-z]{2}$/.test(part)) return part.toUpperCase()
    }
    return undefined
}

/** Calling codes for the countries most commonly paired with a locale. */
const COUNTRY_CALLING_CODES: Readonly<Record<string, number>> = Object.freeze({
    US: 1,
    CA: 1,
    BR: 55,
    PT: 351,
    ES: 34,
    MX: 52,
    AR: 54,
    CL: 56,
    CO: 57,
    PE: 51,
    GB: 44,
    DE: 49,
    FR: 33,
    IT: 39,
    NL: 31,
    JP: 81,
    KR: 82,
    IN: 91,
    ID: 62,
    TR: 90,
    PL: 48,
    AU: 61
})

/** Calling code for a country, when known. */
export const countryCodeForCountry = (country: string): number | undefined =>
    COUNTRY_CALLING_CODES[country.trim().toUpperCase()]
