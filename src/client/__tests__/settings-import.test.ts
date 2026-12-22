import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IGClient } from '@client/IGClient.js'
import {
    IG_APP_SETTINGS,
    IG_DEFAULT_APP_VERSION,
    IG_DEFAULT_DEVICE
} from '@infra/config/constants.js'
import { MemorySessionStore } from '@infra/session/session-store.js'

describe('settings import', () => {
    it('recognizes snake-case identity fields', async () => {
        const client = new IGClient()
        await client.importSettings({
            username: 'ana',
            user_id: '9007199254740993',
            cookies: { sessionid: 'cookie-session', csrftoken: 'csrf' },
            device_settings: {
                app_version: '448.0.0.0.20',
                version_code: '1065560286',
                bloks_versioning_id: 'bloks-448',
                android_version: 35,
                android_release: '15'
            },
            uuids: {
                phone_id: 'phone-snake',
                uuid: 'uuid-snake',
                android_device_id: 'android-snake'
            },
            country_code: 55,
            timezone_offset: -10800
        })
        const settings = client.getSettings()
        assert.equal(settings.userId, '9007199254740993')
        assert.equal(client.appVersion, '448.0.0.0.20')
        const device = settings.deviceSettings as Record<string, unknown>
        assert.equal(device.versionCode, '1065560286')
        assert.equal(device.bloksVersioningId, 'bloks-448')
        const uuids = settings.uuids as Record<string, unknown>
        assert.equal(uuids.phoneId, 'phone-snake')
        assert.equal(uuids.androidDeviceId, 'android-snake')
        assert.equal(settings.countryCode, 55)
        assert.equal(settings.timezoneOffset, -10800)
    })

    it('applies override_app_version with its coherent pair', async () => {
        const client = new IGClient()
        await client.importSettings({ override_app_version: '446.0.0.49.77' })
        const device = client.getSettings().deviceSettings as Record<string, unknown>
        assert.equal(device.appVersion, '446.0.0.49.77')
        assert.equal(device.versionCode, IG_APP_SETTINGS['446.0.0.49.77'].versionCode)
        assert.equal(device.bloksVersioningId, IG_APP_SETTINGS['446.0.0.49.77'].bloksVersioningId)
    })

    it('clears versionCode/bloks for an unknown app version', async () => {
        const client = new IGClient()
        const before = client.getSettings().deviceSettings as Record<string, unknown>
        assert.ok(before.versionCode)
        client.setApp({ appVersion: '999.0.0.0.1' })
        const device = client.getSettings().deviceSettings as Record<string, unknown>
        assert.equal(device.appVersion, '999.0.0.0.1')
        assert.equal(device.versionCode, '')
        assert.equal(device.bloksVersioningId, '')
    })

    it('upgrades a known older app profile when restoring a session', async () => {
        const store = new MemorySessionStore()
        const older = IG_APP_SETTINGS['449.0.0.52.84']
        await store.save({
            version: 1,
            cookies: {},
            deviceSettings: { ...IG_DEFAULT_DEVICE, ...older },
            uuids: {
                phoneId: 'phone-old',
                uuid: 'uuid-old',
                clientSessionId: 'client-old',
                advertisingId: 'ad-old',
                androidDeviceId: 'android-old',
                requestId: 'request-old',
                traySessionId: 'tray-old'
            },
            userAgent: `Instagram ${older.appVersion} Android (34/14; 480dpi; 1344x2992; Google/google; Pixel 8 Pro; husky; husky; en_US; ${older.versionCode})`
        })
        const client = new IGClient({ sessionStore: store, realtime: { autoConnect: false } })
        await client.init()
        const device = client.getSettings().deviceSettings as Record<string, unknown>
        const current = IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION]
        assert.equal(device.appVersion, current.appVersion)
        assert.equal(device.versionCode, current.versionCode)
        assert.equal(device.bloksVersioningId, current.bloksVersioningId)
        const uuids = client.getSettings().uuids as Record<string, unknown>
        assert.equal(uuids.phoneId, 'phone-old')
        assert.ok(client.userAgent.includes(current.appVersion))
        assert.ok(!client.userAgent.includes(older.appVersion))
        await client.close()
    })

    it('repairs a package build number stored as the version code', async () => {
        // Regression: the current profile once shipped the split-package
        // build number (386514807) instead of the long code the app
        // announces in its user agent, and sessions persisted with it read
        // as an old client. Restoring must repair the code (and the user
        // agent carrying it) while preserving device identity and a
        // caller-supplied Bloks id.
        const store = new MemorySessionStore()
        const current = IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION]
        await store.save({
            version: 1,
            cookies: {},
            deviceSettings: {
                ...IG_DEFAULT_DEVICE,
                versionCode: '386514807',
                bloksVersioningId: 'custom-bloks'
            },
            uuids: {
                phoneId: 'phone-repair',
                uuid: 'uuid-repair',
                clientSessionId: 'client-repair',
                advertisingId: 'ad-repair',
                androidDeviceId: 'android-repair',
                requestId: 'request-repair',
                traySessionId: 'tray-repair'
            },
            userAgent: `Instagram ${current.appVersion} Android (34/14; 480dpi; 1344x2992; Google/google; Pixel 8 Pro; husky; husky; en_US; 386514807)`
        })
        const client = new IGClient({ sessionStore: store, realtime: { autoConnect: false } })
        await client.init()
        const device = client.getSettings().deviceSettings as Record<string, unknown>
        assert.equal(device.appVersion, current.appVersion)
        assert.equal(device.versionCode, current.versionCode)
        assert.equal(device.bloksVersioningId, 'custom-bloks')
        const uuids = client.getSettings().uuids as Record<string, unknown>
        assert.equal(uuids.phoneId, 'phone-repair')
        assert.ok(client.userAgent.includes(current.versionCode))
        assert.ok(!client.userAgent.includes('386514807'))
        await client.close()
    })

    it('repairs a Bloks id from another known profile', async () => {
        // Regression: the current profile once shipped the previous
        // version's Bloks id, and sessions persisted with that pairing
        // never received a session from the login flow. Restoring must
        // repair the id to the restored version's own, preserving device
        // identity.
        const store = new MemorySessionStore()
        const current = IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION]
        const previous = IG_APP_SETTINGS['449.0.0.52.84']
        await store.save({
            version: 1,
            cookies: {},
            deviceSettings: {
                ...IG_DEFAULT_DEVICE,
                bloksVersioningId: previous.bloksVersioningId
            },
            uuids: {
                phoneId: 'phone-bloks',
                uuid: 'uuid-bloks',
                clientSessionId: 'client-bloks',
                advertisingId: 'ad-bloks',
                androidDeviceId: 'android-bloks',
                requestId: 'request-bloks',
                traySessionId: 'tray-bloks'
            }
        })
        const client = new IGClient({ sessionStore: store, realtime: { autoConnect: false } })
        await client.init()
        const device = client.getSettings().deviceSettings as Record<string, unknown>
        assert.equal(device.appVersion, current.appVersion)
        assert.equal(device.versionCode, current.versionCode)
        assert.equal(device.bloksVersioningId, current.bloksVersioningId)
        const uuids = client.getSettings().uuids as Record<string, unknown>
        assert.equal(uuids.phoneId, 'phone-bloks')
        await client.close()
    })

    it('announces a version code newer than the previous known profile', () => {
        // The announced code grows with the app version; a default profile
        // whose code falls below the previous known profile is a package
        // build number mistaken for the announced code.
        const current = IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION]
        const previous = IG_APP_SETTINGS['449.0.0.52.84']
        assert.ok(Number(current.versionCode) > Number(previous.versionCode))
        assert.ok(IG_DEFAULT_DEVICE.versionCode === current.versionCode)
    })

    it('keeps a custom app profile when restoring a session', async () => {
        const store = new MemorySessionStore()
        await store.save({
            version: 1,
            cookies: {},
            deviceSettings: {
                ...IG_DEFAULT_DEVICE,
                appVersion: '999.0.0.0.1',
                versionCode: 'custom-code',
                bloksVersioningId: 'custom-bloks'
            },
            uuids: {
                phoneId: 'phone-custom',
                uuid: 'uuid-custom',
                clientSessionId: 'client-custom',
                advertisingId: 'ad-custom',
                androidDeviceId: 'android-custom',
                requestId: 'request-custom',
                traySessionId: 'tray-custom'
            }
        })
        const client = new IGClient({ sessionStore: store, realtime: { autoConnect: false } })
        await client.init()
        const device = client.getSettings().deviceSettings as Record<string, unknown>
        assert.equal(device.appVersion, '999.0.0.0.1')
        assert.equal(device.versionCode, 'custom-code')
        assert.equal(device.bloksVersioningId, 'custom-bloks')
        await client.close()
    })

    it('keeps public and private retry budgets separate', async () => {
        const client = new IGClient()
        client.setRetryConfig({
            publicRequestRetriesCount: 5,
            privateRequestRetriesCount: 1,
            sessionRetryTotal: 2,
            sessionRetryStatuses: [503],
            sessionRetryBackoffFactor: 2
        })
        const settings = client.getSettings()
        assert.equal(settings.publicRetries, 5)
        assert.equal(settings.retries, 1)
        assert.equal(settings.sessionRetryTotal, 2)
        assert.deepEqual(settings.sessionRetryStatuses, [503])
        assert.throws(
            () => client.setRetryConfig({ sessionRetryStatuses: [99] }),
            /sessionRetryStatuses/
        )
    })
})
