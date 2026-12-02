/** Informações resumidas de um tema alternativo de thread. */
export interface IGThreadThemeOption {
    readonly id: string
    readonly name: string | null
    readonly themeType: number | null
    readonly isDeprecated: boolean
}

/** Tema oferecido pelo seletor `direct_v2/selectable_themes/`. */
export interface IGSelectableThreadTheme {
    readonly id: string
    readonly name: string | null
    readonly subtitle: string | null
    readonly themeType: number | null
    readonly isDeprecated: boolean
    readonly gradientColors: readonly string[]
    readonly backgroundPreviewUrl: string | null
    readonly iconUrl: string | null
    readonly alternatives: readonly IGSelectableThreadTheme[]
    readonly raw: Readonly<Record<string, unknown>>
}

/** Resultado da aplicação de um tema a uma thread do Direct. */
export interface IGThreadThemeChangeResult {
    readonly ok: boolean
    readonly status: string | null
    readonly statusCode: number | null
}

/** Tema atual de uma thread do Direct, extraído da resposta privada. */
export interface IGThreadTheme {
    readonly id: string
    readonly name: string | null
    readonly themeType: number | null
    readonly gradientColors: readonly string[]
    readonly alternatives: readonly IGThreadThemeOption[]
    readonly raw: Readonly<Record<string, unknown>>
}
