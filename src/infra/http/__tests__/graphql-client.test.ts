import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { GraphQlClient, PRIVATE_GRAPHQL_URL } from '@infra/http/graphql-client.js'

interface ApiCall {
    readonly endpoint: string
    readonly options: Record<string, unknown>
}

const makeClient = () => {
    const calls: ApiCall[] = []
    const api = {
        headers: () => ({}),
        request: async (endpoint: string, options: Record<string, unknown> = {}) => {
            calls.push({ endpoint, options })
            return { status: 'ok' }
        }
    } as unknown as PrivateApiPort
    return { client: new GraphQlClient(api), calls }
}

const dataOf = (call: ApiCall): Record<string, unknown> =>
    (call.options.data ?? {}) as Record<string, unknown>

const headersOf = (call: ApiCall): Record<string, string> =>
    (call.options.headers ?? {}) as Record<string, string>

describe('GraphQlClient', () => {
    it('posts a doc-id query with canonical fields and root-field header', async () => {
        const { client, calls } = makeClient()

        const result = await client.docQuery({
            friendlyName: 'MemoriesPogQuery',
            rootField: 'xdt_get_story_memories_pog',
            variables: { request: { user_id: 0 } },
            docId: '4160563056814166588457451196',
            priority: 'u=3, i'
        })

        assert.deepEqual(result, { status: 'ok' })
        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'graphql/query')
        assert.equal(calls[0]?.options.url, PRIVATE_GRAPHQL_URL)
        assert.equal(calls[0]?.options.method, 'POST')
        assert.equal(calls[0]?.options.signed, false)
        const data = dataOf(calls[0]!)
        assert.equal(data.fb_api_req_friendly_name, 'MemoriesPogQuery')
        assert.equal(data.client_doc_id, '4160563056814166588457451196')
        assert.deepEqual(JSON.parse(String(data.variables)), { request: { user_id: 0 } })
        const headers = headersOf(calls[0]!)
        assert.equal(headers['X-Root-Field-Name'], 'xdt_get_story_memories_pog')
        assert.equal(headers['X-Client-Doc-Id'], '4160563056814166588457451196')
        assert.equal(headers['X-FB-Friendly-Name'], 'MemoriesPogQuery')
        assert.equal(headers.Priority, 'u=3, i')
    })

    it('posts a mutation without a root-field header', async () => {
        const { client, calls } = makeClient()

        await client.mutation(
            'AIGMUpdateAccountLabelVisibilityMutation',
            { is_enabled: true },
            '85502578717429613610069073956'
        )

        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(headersOf(calls[0]!)['X-Root-Field-Name'], undefined)
        assert.equal(headersOf(calls[0]!)['X-Client-Doc-Id'], '85502578717429613610069073956')
        assert.deepEqual(JSON.parse(String(dataOf(calls[0]!).variables)), {
            is_enabled: true
        })
    })
})
