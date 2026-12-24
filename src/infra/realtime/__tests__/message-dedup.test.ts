import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isNewMessagePatch, MessageEventDedup } from '@infra/realtime/realtime-client.js'

describe('realtime message dedup', () => {
    it('emits the same item only once inside the window', () => {
        const dedup = new MessageEventDedup()
        assert.equal(dedup.claim('thread:item'), true)
        assert.equal(dedup.claim('thread:item'), false)
        assert.equal(dedup.claim('thread:other'), true)
    })

    it('expires entries after the ttl', () => {
        let now = 0
        const dedup = new MessageEventDedup(10, 1_000, () => now)
        assert.equal(dedup.claim('thread:item'), true)
        now = 500
        assert.equal(dedup.claim('thread:item'), false)
        now = 1_001
        assert.equal(dedup.claim('thread:item'), true)
    })

    it('treats only add patches on thread paths as new messages', () => {
        assert.equal(isNewMessagePatch('/direct_v2/threads/1/items/2', 'add'), true)
        assert.equal(isNewMessagePatch('/direct_v2/threads/1/items/2', undefined), true)
        assert.equal(isNewMessagePatch('/direct_v2/threads/1/items/2', 'replace'), false)
        assert.equal(isNewMessagePatch('/direct_v2/threads/1/items/2', 'remove'), false)
        assert.equal(isNewMessagePatch('/direct_v2/inbox', 'add'), false)
    })
})
