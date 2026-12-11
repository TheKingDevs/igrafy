import { asArray, asRecord } from '@shared/utils.js'

/** Surfaces an insight report can describe. */
export type InsightSurface = 'account' | 'media' | 'story'

/** One named metric inside an insight report. */
export interface InsightMetric {
    readonly name: string
    readonly value: number | null
    readonly displayValue: string | null
}

/**
 * Domain entity for a generic insight report (account or media). Insight
 * payloads vary by surface and account type, so named metrics are collected
 * best-effort from the known shapes and the original payload is kept in
 * `raw` for anything this entity does not model.
 */
export class IGInsight {
    public readonly surface: InsightSurface
    public readonly mediaPk: string | null
    public readonly metrics: readonly InsightMetric[]
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>, surface: InsightSurface = 'account') {
        this.raw = data
        this.surface = surface
        this.mediaPk = asString(data.media_pk ?? data.media_id)
        this.metrics = collectMetrics(data)
    }

    /** Build from a raw insight payload. */
    public static from(value: unknown, surface: InsightSurface = 'account'): IGInsight {
        return new IGInsight(asRecord(value), surface)
    }

    /** Value of a named metric, or null when the report does not carry it. */
    public metric(name: string): number | null {
        return this.metrics.find((entry) => entry.name === name)?.value ?? null
    }
}

/** Parse a raw insight payload into an {@link IGInsight}. */
export const parseInsight = (value: unknown, surface: InsightSurface = 'account'): IGInsight =>
    IGInsight.from(value, surface)

/**
 * Domain entity for story insights: the engagement numbers Instagram reports
 * for a single story item (views, taps, exits, replies, shares and taps
 * that leave the story). Unknown fields stay reachable through `raw`.
 */
export class IGStoryInsight {
    public readonly storyPk: string
    public readonly impressions: number | null
    public readonly reach: number | null
    public readonly tapsForward: number | null
    public readonly tapsBack: number | null
    public readonly exits: number | null
    public readonly replies: number | null
    public readonly shares: number | null
    public readonly profileVisits: number | null
    public readonly follows: number | null
    public readonly linkClicks: number | null
    public readonly stickerTaps: number | null
    public readonly raw: Readonly<Record<string, unknown>>

    public constructor(data: Record<string, unknown>) {
        this.raw = data
        this.storyPk = String(data.media_pk ?? data.story_pk ?? data.pk ?? data.id ?? '')
        this.impressions = asNumber(data.impressions)
        this.reach = asNumber(data.reach)
        this.tapsForward = asNumber(data.taps_forward)
        this.tapsBack = asNumber(data.taps_back)
        this.exits = asNumber(data.exits)
        this.replies = asNumber(data.replies)
        this.shares = asNumber(data.shares)
        this.profileVisits = asNumber(data.profile_visits)
        this.follows = asNumber(data.follows)
        this.linkClicks = asNumber(data.link_clicks ?? data.website_clicks)
        this.stickerTaps = asNumber(data.sticker_taps)
    }

    /** Build from a raw story insight payload, or from an envelope holding it. */
    public static from(value: unknown): IGStoryInsight {
        const record = asRecord(value)
        const nested = asRecord(record.story_insights ?? record.insights)
        const data = Object.keys(nested).length > 0 ? nested : record
        const merged = new IGStoryInsight({ ...data, ...metricMap(data) })
        return merged
    }
}

/** Parse a raw story insight payload into an {@link IGStoryInsight}. */
export const parseStoryInsight = (value: unknown): IGStoryInsight => IGStoryInsight.from(value)

const asString = (value: unknown): string | null => {
    if (typeof value === 'string' && value.length > 0) return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return null
}

const asNumber = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim().length > 0) {
        const parsed = Number(value)
        if (Number.isFinite(parsed)) return parsed
    }
    return null
}

/**
 * Flatten the `data`/`insights` metric arrays of a GraphQL insight response
 * (`[{name, values: [{value}]}]`) into a plain name -> value record so the
 * typed fields above can read them.
 */
const metricMap = (data: Record<string, unknown>): Record<string, unknown> => {
    const result: Record<string, unknown> = {}
    for (const key of ['data', 'insights', 'metrics']) {
        for (const entry of asArray(data[key]).map((item) => asRecord(item))) {
            const name = asString(entry.name)
            if (!name) continue
            const values = asArray(entry.values)
            const first = asRecord(values[0])
            const value = first.value ?? entry.value
            if (value !== undefined) result[name] = value
        }
    }
    return result
}

/** Collect named numeric metrics from the known insight payload shapes. */
const collectMetrics = (data: Record<string, unknown>): InsightMetric[] => {
    const flat: Record<string, unknown> = { ...data, ...metricMap(data) }
    const metrics: InsightMetric[] = []
    const seen = new Set<string>()
    for (const [name, value] of Object.entries(flat)) {
        if (seen.has(name)) continue
        const numeric = asNumber(value)
        if (numeric === null && typeof value !== 'string') continue
        if (typeof value === 'object' && value !== null) continue
        seen.add(name)
        metrics.push({
            name,
            value: numeric,
            displayValue: typeof value === 'string' ? value : null
        })
    }
    return metrics
}
