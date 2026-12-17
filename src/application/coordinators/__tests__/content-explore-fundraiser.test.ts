import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeApi, makeSession } from '../../../__tests__/factories.js'
import { ExploreCoordinator } from '@application/coordinators/content-explore.js'
import { FundraiserCoordinator } from '@application/coordinators/content-fundraiser.js'
import { DiscoveryCoordinator } from '@application/coordinators/content-discovery.js'
import { MiscExtrasCoordinator } from '@application/coordinators/misc-extras-coordinator.js'

describe('ExploreCoordinator', () => {
    it('fetches the topical explore feed', async () => {
        const { api, calls } = makeApi({ items: [{ pk: '1' }] })
        const coordinator = new ExploreCoordinator({ api, session: makeSession() })

        const result = await coordinator.explore()

        assert.deepEqual(result, { items: [{ pk: '1' }] })
        assert.equal(calls[0]?.endpoint, 'discover/topical_explore/')
        assert.equal((calls[0]?.options.params as Record<string, unknown>).is_prefetch, false)
    })

    it('reports explore media with a GET carrying only m_pk', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new ExploreCoordinator({ api, session: makeSession() })

        assert.equal(await coordinator.reportExploreMedia('987_42'), true)

        assert.equal(calls[0]?.endpoint, 'discover/explore_report/')
        assert.equal(calls[0]?.options.method, 'GET')
        assert.deepEqual(calls[0]?.options.params, { m_pk: '987' })
        assert.equal(calls[0]?.options.data, undefined)
    })

    it('returns media metadata for an explore item', async () => {
        const { api, calls } = makeApi({ media_or_ad: { pk: '5', caption: 'x' } })
        const coordinator = new ExploreCoordinator({ api, session: makeSession() })

        const result = await coordinator.explorePageMediaInfo('5_42')

        assert.deepEqual(result, { pk: '5', caption: 'x' })
        assert.equal(calls[0]?.endpoint, '/v1/discover/media_metadata/')
        assert.equal((calls[0]?.options.params as Record<string, unknown>).media_id, '5')
    })
})

describe('FundraiserCoordinator', () => {
    it('fetches standalone fundraiser info', async () => {
        const { api, calls } = makeApi({ fundraiser_id: '9', title: 'Ajuda' })
        const coordinator = new FundraiserCoordinator({ api, session: makeSession() })

        const result = await coordinator.standaloneFundraiserInfo(9)

        assert.equal(result.title, 'Ajuda')
        assert.equal(calls[0]?.endpoint, 'fundraiser/9/standalone_fundraiser_info/')
    })
})

describe('deprecated explore/fundraiser aliases', () => {
    it('DiscoveryCoordinator still serves explore through the new coordinator', async () => {
        const { api, calls } = makeApi({ status: 'ok' })
        const coordinator = new DiscoveryCoordinator({ api, session: makeSession() })

        await coordinator.explore()
        await coordinator.reportExploreMedia('1')

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['discover/topical_explore/', 'discover/explore_report/']
        )
    })

    it('MiscExtrasCoordinator still serves explore and fundraiser info', async () => {
        const { api, calls } = makeApi({ media_or_ad: { pk: '5' } })
        const coordinator = new MiscExtrasCoordinator({ api, session: makeSession() })

        assert.deepEqual(await coordinator.explorePageMediaInfo('5'), { pk: '5' })
        assert.deepEqual(await coordinator.standaloneFundraiserInfo('9'), {
            media_or_ad: { pk: '5' }
        })

        assert.deepEqual(
            calls.map((call) => call.endpoint),
            ['/v1/discover/media_metadata/', 'fundraiser/9/standalone_fundraiser_info/']
        )
    })
})
