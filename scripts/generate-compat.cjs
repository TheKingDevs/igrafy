/*
 * Regenerates the reference-style compatibility facade from the migration
 * source tree. The generated file is committed so consumers never need the
 * source tree at build time.
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const mixinsDir = process.env.AIOGRAPI_MIXINS
    ? path.resolve(process.env.AIOGRAPI_MIXINS)
    : path.resolve(root, '../aiograpi/aiograpi/mixins')
const aliases = require('./compat-aliases.json')

const getterByFile = {
    'content-account': 'account',
    'content-users': 'users',
    'content-posts': 'posts',
    'content-comments': 'comments',
    'content-collections': 'collections',
    'content-notes': 'notes',
    'content-stories': 'stories',
    'content-highlights': 'highlights',
    'content-discovery': 'discovery',
    'content-notifications': 'notifications',
    'content-insights': 'insights',
    'auth-coordinator': 'auth',
    'auth-extra-coordinator': 'authExtra',
    'auth-flow-coordinator': 'authFlow',
    'relationships-coordinator': 'relationships',
    'media-upload-coordinator': 'mediaUpload',
    'media-extras-coordinator': 'mediaExtras',
    'music-upload-coordinator': 'musicUpload',
    'misc-extras-coordinator': 'misc',
    'signup-flow-coordinator': 'signupFlow',
    'thread-coordinator': 'threads',
    'message-coordinator': 'message',
    'direct-extra-coordinator': 'directExtra',
    'presence-coordinator': 'presence',
    'realtime-coordinator': 'realtime',
    'public-api': 'publicApi',
    'graphql-api': 'graphql',
    IGClient: 'client'
}

const prefixes = [
    'user_',
    'media_',
    'story_',
    'direct_',
    'comment_',
    'hashtag_',
    'location_',
    'collection_',
    'note_',
    'notification_',
    'photo_',
    'video_',
    'album_',
    'igtv_',
    'clip_',
    'challenge_',
    'signup_',
    'graphql_',
    'public_',
    'private_',
    'track_',
    'explore_',
    'insights_',
    'share_',
    'timeline_',
    'fundraiser_',
    'crossposting_',
    'multiple_accounts_',
    'account_',
    'auth_',
    'bloks_',
    'password_',
    'totp_',
    'attestation_'
]

const camel = (value) => value.replace(/_([a-z0-9])/g, (_, char) => char.toUpperCase())
const pascal = (value) => camel(value).replace(/^./, (char) => char.toUpperCase())

const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        return entry.isDirectory() ? walk(full) : [full]
    })

const preferredGetterByMixin = {
    account: 'account',
    album: 'posts',
    attestation: 'authFlow',
    auth: 'auth',
    bloks: 'authFlow',
    challenge: 'authExtra',
    clip: 'mediaExtras',
    collection: 'collections',
    comment: 'comments',
    crossposting: 'mediaExtras',
    direct: 'message',
    explore: 'discovery',
    fbsearch: 'discovery',
    fundraiser: 'misc',
    graphql: 'graphql',
    hashtag: 'discovery',
    highlight: 'highlights',
    igtv: 'posts',
    insights: 'insights',
    location: 'discovery',
    media: 'posts',
    multiple_accounts: 'relationships',
    note: 'notes',
    notification: 'notifications',
    password: 'authFlow',
    photo: 'mediaUpload',
    private: 'misc',
    public: 'publicApi',
    realtime: 'realtime',
    share: 'mediaExtras',
    signup: 'signupFlow',
    story: 'stories',
    timeline: 'posts',
    totp: 'authFlow',
    track: 'musicUpload',
    user: 'users',
    video: 'mediaUpload'
}

const forcedGetterByAiName = {
    album_download: 'mediaExtras',
    clip_download: 'mediaExtras',
    clip_download_by_url: 'mediaExtras',
    igtv_download: 'mediaExtras',
    igtv_download_by_url: 'mediaExtras',
    direct_media: 'threads',
    direct_search: 'threads',
    hashtag_info_v1: 'discovery',
    hashtag_unfollow: 'discovery',
    location_info_v1: 'discovery'
}

const suffixArgsByAiName = {
    close_friend_add: [true],
    close_friend_remove: [false],
    disable_posts_notifications: [true],
    disable_reels_notifications: [true],
    disable_stories_notifications: [true],
    disable_videos_notifications: [true],
    enable_posts_notifications: [false],
    enable_reels_notifications: [false],
    enable_stories_notifications: [false],
    enable_videos_notifications: [false],
    hashtag_unfollow: [true],
    mute_posts_from_follow: [false],
    mute_stories_from_follow: [false],
    unmute_posts_from_follow: [true],
    unmute_stories_from_follow: [true]
}

const getterOrder = [...new Set(Object.values(getterByFile))]
const methodsByGetter = new Map(getterOrder.map((getter) => [getter, new Set()]))
for (const file of walk(path.join(root, 'src'))) {
    const base = path.basename(file, '.ts')
    const getter = getterByFile[base]
    if (!file.endsWith('.ts') || file.includes('__tests__') || !getter) continue
    const source = fs.readFileSync(file, 'utf8')
    for (const match of source.matchAll(/^    public (?:async )?([a-zA-Z][a-zA-Z0-9_]*)\(/gm)) {
        methodsByGetter.get(getter)?.add(match[1])
    }
}

const hasMethod = (name) => getterOrder.some((getter) => methodsByGetter.get(getter)?.has(name))
const resolveGetter = (target, mixinName, forcedGetter = '') => {
    for (const getter of [forcedGetter, preferredGetterByMixin[mixinName], ...getterOrder]) {
        if (getter && methodsByGetter.get(getter)?.has(target)) return getter
    }
    return undefined
}

const parseSignature = (lines, start) => {
    const parts = []
    let depth = 0
    let opened = false
    for (let index = start; index < lines.length; index += 1) {
        const line = lines[index]
        parts.push(line.trim())
        for (const char of line) {
            if (char === '(') {
                depth += 1
                opened = true
            }
            if (char === ')') depth -= 1
        }
        if (opened && depth === 0) break
    }
    const signature = parts.join(' ')
    const inside = signature.slice(signature.indexOf('(') + 1, signature.lastIndexOf(')'))
    const params = []
    let current = ''
    let nested = 0
    for (const char of inside) {
        if ('[{('.includes(char)) nested += 1
        if (']})'.includes(char)) nested -= 1
        if (char === ',' && nested === 0) {
            params.push(current.trim())
            current = ''
        } else current += char
    }
    params.push(current.trim())
    return params
        .map((param) => param.split('=')[0]?.trim() ?? '')
        .filter((name) => name && name !== 'self' && !name.startsWith('*'))
}

const parseSummary = (lines, start) => {
    const tail = lines.slice(start, start + 12).join('\n')
    const doc = tail.match(/"""(['\s\S]*?)"""/)
    if (!doc) return ''
    const line = doc[1]
        .split('\n')
        .map((value) => value.trim())
        .find((value) => value.length > 0)
    return (line ?? '').replace(/[`*]/g, '').replace(/\s+/g, ' ').slice(0, 180)
}

const byMethod = new Map()
for (const file of fs
    .readdirSync(mixinsDir)
    .filter((name) => name.endsWith('.py'))
    .sort()) {
    const lines = fs.readFileSync(path.join(mixinsDir, file), 'utf8').split('\n')
    for (let index = 0; index < lines.length; index += 1) {
        const match = lines[index].match(/^    async def ([a-zA-Z][a-zA-Z0-9_]*)\(/)
        if (!match || match[1].startsWith('_')) continue
        const name = match[1]
        const params = parseSignature(lines, index)
        const summary =
            parseSummary(lines, index + 1) ||
            `${pascal(name.replace(/_/g, ' '))} through the igrafy coordinator layer.`
        const stripped = prefixes.reduce(
            (value, prefix) => (value.startsWith(prefix) ? value.slice(prefix.length) : value),
            name
        )
        const normalized = stripped.replace(/_(chunk|v1|v2|paginated_v1)$/, '')
        const notificationKind =
            name.startsWith('notification_') && name !== 'notification_disable'
                ? name.slice('notification_'.length)
                : ''
        const candidates = [
            aliases[name] ?? '',
            name,
            camel(name),
            stripped,
            camel(stripped),
            normalized,
            camel(normalized),
            notificationKind ? 'set' : ''
        ]
        const target = candidates.find((candidate) => candidate && hasMethod(candidate))
        if (!target) throw new Error(`No igrafy target for ${name}`)
        const mixinName = file.replace('.py', '')
        const getter = resolveGetter(
            target,
            mixinName,
            forcedGetterByAiName[name] ?? (notificationKind ? 'notifications' : '')
        )
        if (!getter) throw new Error(`No receiver for ${name} (${target})`)
        const method = camel(name)
        if (!byMethod.has(method)) {
            byMethod.set(method, {
                name,
                method,
                params,
                summary,
                getter,
                target,
                prefixArgs: notificationKind ? [notificationKind] : [],
                suffixArgs: suffixArgsByAiName[name] ?? []
            })
        }
    }
}

const entries = [...byMethod.values()].sort((left, right) =>
    left.method.localeCompare(right.method)
)

const getters = [...new Set(entries.map((entry) => entry.getter))].sort()
const doc = (entry) => {
    const params = entry.params.length
        ? ` Arguments follow the reference signature: ${entry.params
              .map((param) => `\`${param}\``)
              .join(', ')}.`
        : ''
    return [
        '    /**',
        `     * ${entry.summary}`,
        '     *',
        `     * Compatibility alias for \`${entry.name}\`, delegating to \`${entry.getter}.${entry.target}\`.${params}${entry.prefixArgs.length || entry.suffixArgs.length ? ' Mode flags are supplied automatically.' : ''}`,
        '     *',
        '     * @param args Positional arguments in the reference order.',
        `     * @returns The raw result produced by \`${entry.target}\`.`,
        '     */'
    ].join('\n')
}

const receiverCase = (getter) => `            case '${getter}':
                return ${getter === 'client' ? 'client' : `client.${getter}`} as unknown as Record<string, unknown>`

const body = entries
    .map((entry) => {
        const prefix = entry.prefixArgs.map((value) => JSON.stringify(value)).join(', ')
        const suffix = entry.suffixArgs.map((value) => JSON.stringify(value)).join(', ')
        const forwarded =
            prefix || suffix
                ? `[${[prefix, '...args', suffix].filter(Boolean).join(', ')}]`
                : 'args'
        return `${doc(entry)}
    public ${entry.method}(...args: unknown[]): Promise<unknown> {
        return this.invoke('${entry.getter}', '${entry.target}', ${forwarded})
    }`
    })
    .join('\n\n')

const output = `/* Generated by scripts/generate-compat.cjs. Do not edit manually. */
import type { IGClient } from '../client/IGClient.js'

type CompatGetter = ${getters.map((getter) => `'${getter}'`).join(' | ')}

/** Exposes every reference-style method name over the typed igrafy client. */
export const COMPAT_METHOD_COUNT = ${entries.length}

/** Resolve a receiver without exposing internal coordinator details. */
const receiverFor = (client: IGClient, getter: CompatGetter): Record<string, unknown> => {
    switch (getter) {
${getters.map(receiverCase).join('\n')}
    }
}

/**
 * Compatibility facade for code written against the reference client.
 *
 * Each method keeps the reference camelCase name, documents the original
 * signature and delegates to the modern coordinator that owns the operation.
 * The modern, strongly typed coordinators remain the recommended API.
 */
export class ReferenceClient {
    private readonly receivers: Record<CompatGetter, Record<string, unknown>>

    public constructor(client: IGClient) {
        this.receivers = Object.fromEntries(
            [...new Set<CompatGetter>([
${getters.map((getter) => `                '${getter}',`).join('\n')}
            ])].map((getter) => [getter, receiverFor(client, getter)])
        ) as Record<CompatGetter, Record<string, unknown>>
    }

    private invoke(
        getter: CompatGetter,
        method: string,
        args: readonly unknown[]
    ): Promise<unknown> {
        const receiver = this.receivers[getter]
        const candidate = receiver[method]
        if (typeof candidate !== 'function') {
            return Promise.reject(new Error(\`Compatibility target \${getter}.\${method} is unavailable\`))
        }
        try {
            return Promise.resolve(
                (candidate as (...values: unknown[]) => unknown).apply(receiver, args as unknown[])
            )
        } catch (error) {
            return Promise.reject(error)
        }
    }

${body}
}
`

const target = path.join(root, 'src/compatibility/reference-client.ts')
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, output)
console.log(`Generated ${entries.length} compatibility methods in ${path.relative(root, target)}`)
