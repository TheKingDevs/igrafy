import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import type { IGClient } from '../client/IGClient.js'
import type { ThrottleRetryOptions } from '../core/retry.js'
import { InstagramError } from '../domain/errors.js'
import type { DeviceSettings } from '../domain/types/device.js'
import {
    IG_APP_SETTINGS,
    IG_DEFAULT_APP_VERSION,
    isCurrentOrNewerAppVersion,
    resolveAppSettings
} from '../infrastructure/config/constants.js'
import { buildUserAgent } from '../infrastructure/config/constants.js'
import { asRecord } from '../utils/json.js'
import { timezoneOffsetForName } from './zones.js'

/** Session configuration that the transport layer stores without exposing an HTTP adapter. */
export interface RetryConfig {
    readonly requestTimeout?: number
    readonly publicRequestRetriesCount?: number
    readonly publicRequestRetriesTimeout?: number
    readonly sessionRetryTotal?: number
    readonly sessionRetryBackoffFactor?: number
    readonly sessionRetryStatuses?: ReadonlyArray<number>
    readonly publicTransport?: string
    readonly publicTransportImpersonate?: string
    readonly privateTransport?: string
    readonly tlsVerify?: boolean | string
    readonly pushDisabled?: boolean
    readonly overrideAppVersion?: boolean
    readonly loginRetry?: ThrottleRetryOptions
}

const configs = new WeakMap<IGClient, RetryConfig>()

const DEFAULT_RETRY_CONFIG: RetryConfig = {
    publicRequestRetriesCount: 3,
    publicRequestRetriesTimeout: 2,
    sessionRetryTotal: 3,
    sessionRetryBackoffFactor: 2,
    sessionRetryStatuses: [429, 500, 502, 503, 504],
    publicTransport: 'requests',
    publicTransportImpersonate: 'chrome136',
    privateTransport: 'curl',
    tlsVerify: true,
    pushDisabled: false
}

export const getRetryConfig = (client: IGClient): RetryConfig =>
    configs.get(client) ?? DEFAULT_RETRY_CONFIG

/** Conservative default: two credential sends at most, with bounded backoff. */
export const enableLoginThrottleRetry = (
    client: IGClient,
    options: Partial<ThrottleRetryOptions> = {}
): ThrottleRetryOptions => {
    const policy: ThrottleRetryOptions = {
        maxAttempts: 2,
        baseDelayMs: 1500,
        maxDelayMs: 15000,
        factor: 2,
        jitter: 0.25,
        respectRetryAfter: true,
        ...options
    }
    client.setLoginThrottleRetry(policy)
    configs.set(client, { ...getRetryConfig(client), loginRetry: policy })
    return policy
}

export const disableLoginThrottleRetry = (client: IGClient): boolean => {
    client.setLoginThrottleRetry(undefined)
    configs.set(client, { ...getRetryConfig(client), loginRetry: undefined })
    return true
}

export const getLoginThrottleRetry = (client: IGClient): ThrottleRetryOptions | undefined =>
    client.getLoginThrottleRetry()

/** Port of the reference implementation's `set_retry_config`, stored for introspection at call sites. */
export const setRetryConfig = (client: IGClient, config: RetryConfig): RetryConfig => {
    const merged: RetryConfig = { ...getRetryConfig(client), ...config }
    configs.set(client, merged)
    if (config.requestTimeout !== undefined) {
        client.exportSettings()
        void client.importSettings({ requestTimeout: config.requestTimeout })
    }
    return merged
}

export const setTlsVerify = (client: IGClient, value: boolean | string): boolean => {
    configs.set(client, { ...getRetryConfig(client), tlsVerify: value })
    return true
}

export const setPushDisabled = (client: IGClient, value = true): boolean => {
    configs.set(client, { ...getRetryConfig(client), pushDisabled: value })
    return true
}

/** Reference-style settings object reconstructed from the typed session. */
export const getSettings = (client: IGClient): Record<string, unknown> => {
    const session = asRecord(client.exportSettings())
    const retry = getRetryConfig(client)
    return {
        ...session,
        uuids: session.uuids ?? {},
        cookies: session.cookies ?? {},
        deviceSettings: session.deviceSettings ?? {},
        country: client.locale ? (session.country ?? 'US') : 'US',
        locale: client.locale,
        proxy: client.proxy,
        appVersion: client.appVersion,
        requestTimeout: retry.requestTimeout ?? 0,
        publicRequestRetriesCount: retry.publicRequestRetriesCount,
        publicRequestRetriesTimeout: retry.publicRequestRetriesTimeout,
        sessionRetryTotal: retry.sessionRetryTotal,
        sessionRetryBackoffFactor: retry.sessionRetryBackoffFactor,
        sessionRetryStatuses: retry.sessionRetryStatuses,
        publicTransport: retry.publicTransport,
        publicTransportImpersonate: retry.publicTransportImpersonate,
        privateTransport: retry.privateTransport,
        tlsVerify: retry.tlsVerify,
        pushDisabled: retry.pushDisabled,
        loginRetry: retry.loginRetry ?? null
    }
}

/** Restore a session from a settings object, preserving retry configuration. */
export const setSettings = async (
    client: IGClient,
    settings: string | Record<string, unknown>
): Promise<boolean> => {
    await client.importSettings(settings)
    const retry = getRetryConfig(client)
    const data = typeof settings === 'string' ? ({} as Record<string, unknown>) : settings
    for (const key of [
        'publicRequestRetriesCount',
        'publicRequestRetriesTimeout',
        'sessionRetryTotal',
        'sessionRetryBackoffFactor',
        'sessionRetryStatuses',
        'publicTransport',
        'publicTransportImpersonate',
        'privateTransport',
        'tlsVerify',
        'pushDisabled'
    ] as const) {
        if (data[key] !== undefined) {
            configs.set(client, { ...retry, [key]: data[key] } as RetryConfig)
        }
    }
    return true
}

export const loadSettings = async (
    client: IGClient,
    path: string,
    overrideAppVersion = false
): Promise<Record<string, unknown>> => {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    const settings = asRecord(parsed)
    configs.set(client, { ...getRetryConfig(client), overrideAppVersion })
    if (overrideAppVersion) {
        const device = asRecord(settings.deviceSettings)
        const appVersion = String(device.appVersion ?? IG_DEFAULT_APP_VERSION)
        settings.deviceSettings = { ...device, ...resolveAppSettings(appVersion) }
    }
    await setSettings(client, settings)
    return getSettings(client)
}

export const dumpSettings = async (client: IGClient, path: string): Promise<boolean> => {
    await writeFile(path, `${JSON.stringify(getSettings(client), null, 4)}\n`, { mode: 0o600 })
    return true
}

/** Known app profile for the reference default version. */
export const defaultSettings = (): Record<string, unknown> =>
    asRecord(IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION])

/** Deterministically choose an app profile from a seed. */
export const pickBySeed = (seed: string): Record<string, unknown> => {
    const entries = Object.values(IG_APP_SETTINGS)
    const digest = createHash('sha256').update(seed).digest('hex')
    return asRecord(entries[Number.parseInt(digest, 16) % entries.length])
}

/** Apply app fields to a device settings object. */
export const applySettings = (
    device: Record<string, unknown>,
    app: Record<string, unknown>
): Record<string, unknown> => {
    const result = { ...device }
    for (const key of ['appVersion', 'versionCode', 'bloksVersioningId'] as const) {
        const value = app[key] ?? app[key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`)]
        if (value) result[key] = value
    }
    return result
}

/** Set or hydrate an app profile, matching the reference implementation's `set_app` rules. */
export const setApp = (
    client: IGClient,
    app?: string | Partial<DeviceSettings> | Record<string, unknown>,
    seed?: string,
    hydrateIncompleteProfile = false
): boolean => {
    const keys = ['appVersion', 'versionCode', 'bloksVersioningId'] as const
    const current = asRecord(client.exportSettings().deviceSettings) as Record<string, unknown>
    let profile: Record<string, unknown> | undefined

    if (typeof app === 'string') {
        profile = asRecord(IG_APP_SETTINGS[app as keyof typeof IG_APP_SETTINGS])
        if (Object.keys(profile).length === 0) {
            throw new InstagramError(`Unknown app_version: ${app}`)
        }
    } else if (app) {
        profile = app
    } else {
        const version = String(current.appVersion ?? '')
        const matched = asRecord(IG_APP_SETTINGS[version as keyof typeof IG_APP_SETTINGS])
        const complete = keys.every((key) => Boolean(current[key]))
        const shouldHydrate =
            hydrateIncompleteProfile && !complete && isCurrentOrNewerAppVersion(version)
        const override = getRetryConfig(client).overrideAppVersion === true
        if (Object.keys(matched).length > 0 && !override) {
            profile = matched
        } else if (override || !version || shouldHydrate) {
            if (seed) {
                let hash = 0
                for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0
                const entries = Object.values(IG_APP_SETTINGS)
                profile = asRecord(entries[Math.abs(hash) % entries.length])
            } else {
                profile = asRecord(IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION])
            }
        }
    }

    const device: Record<string, unknown> = { ...current }
    if (profile) {
        for (const key of keys) {
            const value =
                profile[key] ?? profile[key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)]
            if (value) device[key] = value
        }
    }
    device.userAgent = buildUserAgent(device as unknown as DeviceSettings, client.locale)
    client.setDevice(device as unknown as Partial<DeviceSettings>)
    return true
}

export const setUserAgent = (client: IGClient, userAgent = ''): boolean => {
    const settings = getSettings(client)
    const device = asRecord(settings.deviceSettings)
    void client.importSettings({
        ...settings,
        userAgent: userAgent || buildUserAgent(device as unknown as DeviceSettings, client.locale)
    })
    return true
}

export const setTimezoneName = (client: IGClient, name: string): boolean => {
    const offset = timezoneOffsetForName(name)
    if (offset === undefined) throw new InstagramError(`Unknown timezone: ${name}`)
    client.setTimezoneOffset(offset)
    return true
}

export const setIgURur = (client: IGClient, value: string): boolean => {
    void client.importSettings({ ...getSettings(client), igURur: value })
    return true
}

export const setIgWwwClaim = (client: IGClient, value: string): boolean => {
    void client.importSettings({ ...getSettings(client), igWwwClaim: value })
    return true
}
