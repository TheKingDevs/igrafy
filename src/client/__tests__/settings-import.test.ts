import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IGClient } from '@client/IGClient.js'
import { IG_APP_SETTINGS } from '@infra/config/constants.js'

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
