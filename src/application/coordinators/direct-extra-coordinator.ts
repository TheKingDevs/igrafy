import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord, idList, jsonIds, mutationToken, numericIds } from '@shared/utils.js'
import {
    boolFromStatus,
    get,
    mediaIdToPk,
    post,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface DirectThreadActionsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

/** @deprecated Use {@link DirectThreadActionsCoordinatorDependencies} instead. */
export type DirectExtraCoordinatorDependencies = DirectThreadActionsCoordinatorDependencies

export interface DirectShareRecipients {
    readonly userIds?: ReadonlyArray<string | number | bigint>
    readonly threadIds?: ReadonlyArray<string | number | bigint>
}

export interface DirectReactionOptions {
    readonly clientContext?: string
    readonly actionSource?: string
    readonly targetItemType?: string
}

export interface DirectMediaShareOptions {
    readonly sendAttribution?: string
    readonly mediaType?: 'photo' | 'video'
}

/**
 * Direct thread management: requests, titles, members, mute state,
 * reactions and shares that do not belong to `ThreadCoordinator` (inbox
 * listing) or `MessageCoordinator` (sending). Previously named
 * `DirectExtraCoordinator`.
 */
export class DirectThreadActionsCoordinator {
    public constructor(private readonly deps: DirectThreadActionsCoordinatorDependencies) {}

    public async approveRequest(threadId: string | number): Promise<boolean> {
        return boolFromStatus(
            await post(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/approve/`,
                { filter: 'DEFAULT', _uuid: this.deps.session.uuids.uuid },
                { signed: false }
            )
        )
    }

    public async hideThread(threadId: string | number, moveToSpam = false): Promise<boolean> {
        return boolFromStatus(
            await post(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/hide/`,
                {
                    should_move_future_requests_to_spam: moveToSpam,
                    _uuid: this.deps.session.uuids.uuid
                },
                { signed: false }
            )
        )
    }

    public async updateTitle(threadId: string | number, title: string): Promise<boolean> {
        return boolFromStatus(
            await post(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/update_title/`,
                { title, _uuid: this.deps.session.uuids.uuid },
                { signed: false }
            )
        )
    }

    public async addUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number | bigint>
    ): Promise<boolean> {
        if (!userIds.length) throw new Error('At least one user_id is required')
        return boolFromStatus(
            await post(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/add_user/`,
                {
                    user_ids: jsonIds(userIds),
                    _uuid: this.deps.session.uuids.uuid
                },
                { signed: false }
            )
        )
    }

    public async createThread(
        userIds: ReadonlyArray<string | number | bigint>,
        title = ''
    ): Promise<string> {
        if (userIds.length < 2) throw new Error('Group threads require at least two recipients')
        const response = await post(
            this.deps.api,
            'direct_v2/create_group_thread/',
            {
                _uuid: this.deps.session.uuids.uuid,
                _uid: this.deps.session.userId ?? '0',
                client_context: mutationToken(),
                is_partnership_folder: 'false',
                recipient_users: jsonIds(userIds),
                thread_title: title
            },
            { signed: false }
        )
        const thread = asRecord(response.thread ?? response)
        const threadId = thread.thread_id ?? thread.id
        if (threadId === undefined || threadId === null) {
            throw new Error('Direct group thread creation did not return a thread id')
        }
        return String(threadId)
    }

    public async markUnread(threadId: string | number): Promise<boolean> {
        return boolFromStatus(
            await post(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/mark_unread/`,
                { _uuid: this.deps.session.uuids.uuid },
                { signed: false }
            )
        )
    }

    public async muteThread(threadId: string | number, revert = false): Promise<boolean> {
        const action = revert ? 'unmute' : 'mute'
        return boolFromStatus(
            await post(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/${action}/`,
                { _uuid: this.deps.session.uuids.uuid },
                { signed: false }
            )
        )
    }

    public async unmuteThread(threadId: string | number): Promise<boolean> {
        return this.muteThread(threadId, true)
    }

    public async setE2eeEligibility(eligibility = 4): Promise<boolean> {
        return boolFromStatus(
            await post(
                this.deps.api,
                'direct_v2/set_e2ee_eligibility/',
                {
                    e2ee_eligibility: String(eligibility),
                    _uuid: this.deps.session.uuids.uuid
                },
                { signed: false }
            )
        )
    }

    public async usersPresence(
        userIds: ReadonlyArray<string | number | bigint>
    ): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'direct_v2/fetch_and_subscribe_presence/',
            {
                _uuid: this.deps.session.uuids.uuid,
                subscriptions_off: 'false',
                request_data: jsonIds(userIds)
            },
            { signed: false }
        )
    }

    public async activePresence(): Promise<JsonRecord> {
        const response = await get(this.deps.api, 'direct_v2/get_presence_active_now/', {
            recent_thread_limit: 0,
            suggested_followers_limit: 100
        })
        return asRecord(response.user_presence)
    }

    public async channels(
        userId?: string | number,
        threadSubtypes: ReadonlyArray<number> = [29]
    ): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'direct_v2/get_all_channels/', {
            user_id: String(userId ?? this.deps.session.userId ?? ''),
            thread_subtypes: jsonIds(threadSubtypes)
        })
        return asArray(response.all_channels_list).map((item) => asRecord(item))
    }

    public async searchGenAiBots(amount = 10): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'direct_v2/search_gen_ai_bots/', {
            num_ai_bots: String(amount)
        })
        return asArray(response.user_search_results).map((item) => asRecord(item))
    }

    /**
     * Media shared in a thread, paging 20 items at a time until `amount`
     * are collected (amounts above one page follow the cursor).
     */
    public async threadMedia(threadId: string | number, amount = 20): Promise<JsonRecord[]> {
        const wanted = Math.max(0, amount)
        const collected: JsonRecord[] = []
        let cursor: string | undefined
        const seenCursors = new Set<string>()
        for (let page = 0; page < 200 && collected.length < wanted; page += 1) {
            const response = await get(
                this.deps.api,
                `direct_v2/threads/${String(threadId)}/media/`,
                {
                    limit: Math.min(20, wanted - collected.length),
                    media_type: 'media_shares',
                    ...(cursor ? { cursor } : {})
                }
            )
            const items = asArray(response.items)
                .map((item) => asRecord(asRecord(item).media))
                .filter((item) => Object.keys(item).length > 0)
            if (items.length === 0) break
            collected.push(...items)
            const next = response.next_cursor ?? response.cursor ?? response.next_max_id
            cursor = typeof next === 'string' && next ? next : undefined
            if (!cursor || seenCursors.has(cursor)) break
            seenCursors.add(cursor)
        }
        return collected.slice(0, wanted)
    }

    public async shareProfile(
        userId: string | number,
        recipients: DirectShareRecipients
    ): Promise<JsonRecord> {
        const list = this.resolveRecipients(recipients)
        const response = await post(
            this.deps.api,
            'direct_v2/threads/broadcast/profile/',
            {
                action: 'send_item',
                _uuid: this.deps.session.uuids.uuid,
                user_id: String(userId),
                ...list,
                client_context: mutationToken()
            },
            { signed: false }
        )
        return asRecord(response.payload)
    }

    public async shareStory(
        storyId: string | number,
        recipients: DirectShareRecipients
    ): Promise<JsonRecord> {
        const list = this.resolveRecipients(recipients)
        const response = await post(
            this.deps.api,
            'direct_v2/threads/broadcast/story_share/',
            {
                action: 'send_item',
                _uuid: this.deps.session.uuids.uuid,
                story_id: String(storyId),
                ...list,
                client_context: mutationToken()
            },
            { signed: false }
        )
        return asRecord(response.payload)
    }

    public react(
        threadId: string | number,
        messageId: string | number,
        emoji = '❤',
        options: DirectReactionOptions = {}
    ): Promise<boolean> {
        return this.sendReaction(threadId, messageId, emoji, 'created', options)
    }

    public deleteReaction(
        threadId: string | number,
        messageId: string | number,
        emoji = '❤',
        options: DirectReactionOptions = {}
    ): Promise<boolean> {
        return this.sendReaction(threadId, messageId, emoji, 'deleted', options)
    }

    public likeMessage(
        threadId: string | number,
        messageId: string | number,
        options: DirectReactionOptions = {}
    ): Promise<boolean> {
        return this.react(threadId, messageId, '❤', options)
    }

    public unlikeMessage(
        threadId: string | number,
        messageId: string | number,
        options: DirectReactionOptions = {}
    ): Promise<boolean> {
        return this.deleteReaction(threadId, messageId, '❤', options)
    }

    public async shareMedia(
        mediaId: string | number,
        recipients: DirectShareRecipients,
        options: DirectMediaShareOptions = {}
    ): Promise<JsonRecord> {
        this.resolveRecipients(recipients)
        const users = recipients.userIds ? [...recipients.userIds] : []
        const threads = recipients.threadIds ? [...recipients.threadIds] : []
        const list = users.length
            ? { recipient_users: JSON.stringify([numericIds(users)]) }
            : { thread_ids: jsonIds(threads) }
        const token = mutationToken()
        const data: Record<string, unknown> = {
            action: 'send_item',
            is_shh_mode: '0',
            send_attribution: options.sendAttribution ?? 'feed_timeline',
            client_context: token,
            media_id: mediaIdToPk(mediaId),
            device_id: this.deps.session.uuids.androidDeviceId,
            mutation_token: token,
            _uuid: this.deps.session.uuids.uuid,
            btt_dual_send: 'false',
            nav_chain:
                '1qT:feed_timeline:1,1qT:feed_timeline:2,1qT:feed_timeline:3,7Az:direct_inbox:4,7Az:direct_inbox:5,5rG:direct_thread:7',
            is_ae_dual_send: 'false',
            offline_threading_id: token,
            ...list
        }
        if (data.send_attribution === 'feed_timeline') data.inventory_source = 'media_or_ad'
        const response = await post(
            this.deps.api,
            'direct_v2/threads/broadcast/media_share/',
            data,
            { signed: false, params: { media_type: options.mediaType ?? 'photo' } }
        )
        return asRecord(response.payload)
    }

    public async pendingRequests(amount?: number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'direct_v2/pending_inbox/', {
            limit: amount ?? 20
        })
        const inbox = asRecord(response.inbox)
        const threads = asArray(inbox.threads).map((item) => asRecord(item))
        return amount === undefined ? threads : threads.slice(0, Math.max(0, amount))
    }

    private async sendReaction(
        threadId: string | number,
        messageId: string | number,
        emoji: string,
        reactionStatus: 'created' | 'deleted',
        options: DirectReactionOptions
    ): Promise<boolean> {
        const token = mutationToken()
        const data: Record<string, unknown> = {
            action: 'send_item',
            is_x_transport_forward: 'false',
            send_silently: 'false',
            is_shh_mode: '0',
            send_attribution: 'message_reaction',
            client_context: token,
            device_id: this.deps.session.uuids.androidDeviceId,
            mutation_token: token,
            _uuid: this.deps.session.uuids.uuid,
            btt_dual_send: 'false',
            nav_chain:
                '1qT:feed_timeline:1,1qT:feed_timeline:2,1qT:feed_timeline:3,7Az:direct_inbox:4,7Az:direct_inbox:5,5rG:direct_thread:7',
            is_ae_dual_send: 'false',
            offline_threading_id: token,
            thread_ids: JSON.stringify([String(threadId)]),
            item_type: 'reaction',
            reaction_type: 'like',
            reaction_status: reactionStatus,
            node_type: 'item',
            item_id: String(messageId),
            emoji,
            reaction_action_source: options.actionSource ?? 'double_tap'
        }
        if (options.clientContext) data.original_message_client_context = options.clientContext
        if (options.targetItemType) data.target_item_type = options.targetItemType
        return boolFromStatus(
            await post(this.deps.api, 'direct_v2/threads/broadcast/reaction/', data, {
                signed: false
            })
        )
    }

    private resolveRecipients(recipients: DirectShareRecipients): Record<string, string> {
        const users = recipients.userIds ? idList([...recipients.userIds]) : []
        const threads = recipients.threadIds ? idList([...recipients.threadIds]) : []
        if ((!users.length && !threads.length) || (users.length && threads.length)) {
            throw new Error('Specify userIds or threadIds, but not both')
        }
        return users.length
            ? { recipient_users: jsonIds(users) }
            : { thread_ids: JSON.stringify(threads) }
    }
}

/**
 * @deprecated Use {@link DirectThreadActionsCoordinator} instead
 * (`client.directThreads`); kept so `client.directExtra` keeps working.
 */
export const DirectExtraCoordinator = DirectThreadActionsCoordinator
export type DirectExtraCoordinator = DirectThreadActionsCoordinator
