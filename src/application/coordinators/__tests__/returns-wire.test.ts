import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { describe, it } from 'node:test'
import { makeApi, makeSession } from '../../../__tests__/factories.js'
import { ChallengeRequired, CollectionNotFound } from '@domain/errors.js'
import { extractUserShort } from '@domain/extractors/extractors.js'
import { CollectionsCoordinator } from '../content-collections.js'
import { CommentsCoordinator, userBreadcrumb } from '../content-comments.js'
import { generateUuidLike } from '../message-preparer.js'

describe('wire format', () => {
    it('builds a signed typing breadcrumb', () => {
        const breadcrumb = userBreadcrumb(12)
        const [signature, encoded, trailing] = breadcrumb.split('\n')
        assert.equal(trailing, '')
        const data = Buffer.from(encoded, 'base64').toString('utf8')
        assert.match(data, /^12 \d+ \d+ \d+$/)
        assert.equal(
            signature,
            createHmac('sha256', 'iN4$aGr0m').update(data).digest('base64')
        )
    })

    it('generates uuids with version and variant bits', () => {
        for (let index = 0; index < 50; index += 1) {
            assert.match(
                generateUuidLike(),
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
            )
        }
    })

    it('parses boolean and date extractor fields', () => {
        const user = extractUserShort({
            pk: '1',
            username: 'ana',
            is_private: 'True',
            is_verified: 'yes',
            is_business: 'false'
        }) as unknown as Record<string, unknown>
        assert.equal(user.isPrivate, true)
        assert.equal(user.isVerified, true)
    })
})

describe('truthful returns', () => {
    it('throws a specific error for a missing collection by name', async () => {
        const { api } = makeApi(() => ({ items: [{ name: 'other', collection_id: '1' }] }))
        const collections = new CollectionsCoordinator({ api, session: makeSession() })
        await assert.rejects(collections.mediasByName('missing'), CollectionNotFound)
    })

    it('does not swallow a challenge in listAll into another route', async () => {
        let calls = 0
        const { api } = makeApi(() => {
            calls += 1
            throw new ChallengeRequired('challenge_required')
        })
        const comments = new CommentsCoordinator({
            api,
            session: makeSession(),
            publicApi: {
                docIdGraphqlRequest: async () => {
                    throw new ChallengeRequired('challenge_required')
                }
            } as never
        })
        await assert.rejects(comments.listAll(55, 1), ChallengeRequired)
        assert.equal(calls, 0)
    })
})
