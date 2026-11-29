import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { IGClient } from '../../client/IGClient.js'
import { createIgrafyMcpTools } from '../tools.js'

describe('MCP tools', () => {
    it('redacts session credentials from the restore result', async () => {
        const sessionId = `1234567890:${'s'.repeat(40)}`
        const client = {
            loginBySessionId: async () => ({
                ok: true,
                sessionId,
                userId: '1234567890',
                username: 'exemplo'
            })
        } as unknown as IGClient
        const tool = createIgrafyMcpTools(client).find(
            (item) => item.definition.name === 'igrafy_entrar_com_sessao'
        )
        assert.ok(tool)
        const result = (await tool.execute({ sessionId })) as Record<string, unknown>
        assert.equal(result.ok, true)
        assert.equal(result.userId, '1234567890')
        assert.equal(result.sessionId, undefined)
        assert.equal(JSON.stringify(result).includes(sessionId), false)
    })
})
