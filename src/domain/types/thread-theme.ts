/** Summary of an alternative Direct thread theme. */
export interface IGThreadThemeOption {
    /** Theme id. */
    readonly id: string
    /** Display name, when the payload provides one. */
    readonly name: string | null
    /** Numeric theme type used by Instagram. */
    readonly themeType: number | null
    /** Whether Instagram marks the theme as deprecated. */
    readonly isDeprecated: boolean
}

/** Theme offered by the `direct_v2/selectable_themes/` picker. */
export interface IGSelectableThreadTheme {
    /** Theme id used by `setThreadTheme`. */
    readonly id: string
    /** Display name, when the payload provides one. */
    readonly name: string | null
    /** Short description shown under the name. */
    readonly subtitle: string | null
    /** Numeric theme type used by Instagram. */
    readonly themeType: number | null
    /** Whether Instagram marks the theme as deprecated. */
    readonly isDeprecated: boolean
    /** Gradient colors used to render the theme preview. */
    readonly gradientColors: readonly string[]
    /** Preview image URL, when available. */
    readonly backgroundPreviewUrl: string | null
    /** Icon URL, when available. */
    readonly iconUrl: string | null
    /** Variation group nested under the theme. */
    readonly alternatives: readonly IGSelectableThreadTheme[]
    /** Original private payload. */
    readonly raw: Readonly<Record<string, unknown>>
}

/** Result of applying a theme to a Direct thread. */
export interface IGThreadThemeChangeResult {
    /** Whether Instagram accepted the write. */
    readonly ok: boolean
    /** Raw `status` field, when present. */
    readonly status: string | null
    /** Raw `status_code` field, when present. */
    readonly statusCode: number | null
}

/** Current theme of a Direct thread, extracted from the private response. */
export interface IGThreadTheme {
    /** Theme id. */
    readonly id: string
    /** Display name, when the payload provides one. */
    readonly name: string | null
    /** Numeric theme type used by Instagram. */
    readonly themeType: number | null
    /** Gradient colors used to render the theme. */
    readonly gradientColors: readonly string[]
    /** Variation group nested under the theme. */
    readonly alternatives: readonly IGThreadThemeOption[]
    /** Original private payload. */
    readonly raw: Readonly<Record<string, unknown>>
}
