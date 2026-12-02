import { IGMessage } from './message.js'
import { IGUser } from './user.js'
import type {
    IGSelectableThreadTheme,
    IGThreadTheme,
    IGThreadThemeOption
} from '../types/thread-theme.js'
import { asArray, asRecord, fromMicroseconds } from '../../shared/utils.js'

/** Domain entity for a Direct conversation. */
export class IGThread {
    public readonly pk: string
    public readonly id: string
    public readonly title: string
    public readonly isGroup: boolean
    public readonly isMuted: boolean
    public readonly isPending: boolean
    public readonly lastActivityAt: Date | null
    public readonly users: readonly IGUser[]
    public readonly messages: readonly IGMessage[]
    public readonly oldestCursor: string | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.pk = String(data.pk ?? data.thread_v2_id ?? '')
        this.id = String(data.id ?? data.thread_id ?? data.pk ?? '')
        this.title = String(data.thread_title ?? '')
        this.isGroup = Boolean(data.is_group ?? false)
        this.isMuted = Boolean(data.muted ?? false)
        this.isPending = Boolean(data.pending ?? false)
        this.lastActivityAt = fromMicroseconds(data.last_activity_at)
        this.users = asArray(data.users).map((user) => IGUser.from(user))
        this.messages = asArray(data.items ?? data.messages).map(
            (item) => new IGMessage(asRecord(item))
        )
        this.oldestCursor = (data.oldest_cursor as string | undefined) ?? null
    }

    public get lastMessage(): IGMessage | null {
        return this.messages[0] ?? null
    }

    /** Tema atual da thread; `null` quando o payload não traz tema. */
    public get theme(): IGThreadTheme | null {
        return parseThreadTheme(this.raw)
    }
}

/** Converte o bloco `theme`/`theme_data` da thread em um tipo público estável. */
export const parseThreadTheme = (data: Readonly<Record<string, unknown>>): IGThreadTheme | null => {
    const theme = asRecord(data.theme)
    const themeData = asRecord(data.theme_data)
    const rawId = theme.id ?? themeData.theme_id ?? theme.theme_id
    if (rawId === undefined || rawId === null || rawId === '') return null
    const id = String(rawId)
    const alternatives: IGThreadThemeOption[] = asArray(themeData.alternative_themes)
        .map((item) => {
            const option = asRecord(item)
            const rawOptionId = option.theme_id ?? option.id
            if (rawOptionId === undefined || rawOptionId === null || rawOptionId === '') {
                return null
            }
            return {
                id: String(rawOptionId),
                name: nullableString(option.name),
                themeType: nullableNumber(option.theme_type),
                isDeprecated: Boolean(option.is_deprecated ?? false)
            }
        })
        .filter((item): item is IGThreadThemeOption => item !== null)
    return {
        id,
        name: nullableString(themeData.name ?? theme.name),
        themeType: nullableNumber(themeData.theme_type ?? theme.theme_type),
        gradientColors: asArray(themeData.gradient_colors)
            .map((color) => (typeof color === 'string' ? color : null))
            .filter((color): color is string => color !== null),
        alternatives,
        raw: themeData
    }
}

/**
 * Ids de tema são dígitos: o valor é usado como um segmento do path `set_theme`.
 * Qualquer outro formato é recusado para não alterar a URL da requisição.
 */
export const normalizeThemeId = (value: string | number): string => {
    const id = typeof value === 'number' ? String(value) : value.trim()
    if (!/^\d+$/.test(id)) {
        throw new TypeError('themeId deve conter apenas dígitos')
    }
    return id
}

/** Converte a resposta de `direct_v2/selectable_themes/` em temas públicos. */
export const parseSelectableThreadThemes = (
    data: Readonly<Record<string, unknown>>
): IGSelectableThreadTheme[] =>
    asArray(data.themes)
        .map((item) => toSelectableTheme(asRecord(item)))
        .filter((item): item is IGSelectableThreadTheme => item !== null)

const toSelectableTheme = (
    theme: Readonly<Record<string, unknown>>
): IGSelectableThreadTheme | null => {
    const rawId = theme.theme_id ?? theme.id
    if (rawId === undefined || rawId === null || rawId === '') return null
    return {
        id: String(rawId),
        name: nullableString(theme.name),
        subtitle: nullableString(theme.subtitle),
        themeType: nullableNumber(theme.theme_type),
        isDeprecated: Boolean(theme.is_deprecated ?? false),
        gradientColors: asArray(theme.gradient_colors)
            .map((color) => (typeof color === 'string' ? color : null))
            .filter((color): color is string => color !== null),
        backgroundPreviewUrl: nullableString(theme.background_preview_url),
        iconUrl: nullableString(theme.icon_url),
        alternatives: asArray(theme.alternative_themes)
            .map((item) => toSelectableTheme(asRecord(item)))
            .filter((item): item is IGSelectableThreadTheme => item !== null),
        raw: theme
    }
}

const nullableString = (value: unknown): string | null =>
    typeof value === 'string' && value.length > 0
        ? value
        : typeof value === 'number' && Number.isFinite(value)
          ? String(value)
          : null

const nullableNumber = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value)
        ? value
        : typeof value === 'string' && /^\d+$/.test(value)
          ? Number(value)
          : null
