import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { IG_DEFAULT_DEVICE } from '@infra/config/constants.js'
import type { SessionData } from '@domain/types/session.js'
import { GeneralCoordinator } from '@application/coordinators/general-coordinator.js'
import { makeRequestContext } from '../../../__tests__/factories.js'

describe('GeneralCoordinator', () => {
    it('posts the expose experiment with default device data', async () => {
        let endpoint = ''
        let data: Record<string, unknown> = {}
        const coordinator = new GeneralCoordinator({
            api: {
                headers: () => ({}),
                request: async (target: string, body: Record<string, unknown>) => {
                    endpoint = target
                    data = body
                    return { status: 'ok' }
                }
            },
            context: makeRequestContext(),
            session: {
                version: 1,
                cookies: {},
                deviceSettings: IG_DEFAULT_DEVICE,
                uuids: {
                    phoneId: 'phone-1',
                    uuid: 'uuid-1',
                    clientSessionId: 'session-1',
                    advertisingId: 'adid-1',
                    androidDeviceId: 'android-1',
                    requestId: 'request-1',
                    traySessionId: 'tray-1'
                }
            } as SessionData
        })

        assert.deepEqual(await coordinator.expose(), { status: 'ok' })
        assert.equal(endpoint, 'qe/expose/')
        assert.equal(data.id, 'uuid-1')
        assert.equal(data.experiment, 'ig_android_profile_contextual_feed')
        assert.equal(data._uuid, 'uuid-1')
        assert.equal(data.device_id, 'android-1')
    })
})
