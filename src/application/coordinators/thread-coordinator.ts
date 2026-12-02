import type { Logger } from '../ports/logger.js'
import type { PrivateApi } from '../../infrastructure/http/private-api.js'
import type { SessionData } from '../../domain/types/session.js'
import type { IGSendAttribute } from '../../domain/types/message.js'
import type {
    IGSelectableThreadTheme,
    IGThreadThemeChangeResult
} from '../../domain/types/thread-theme.js'
import {
    IGThread,
    normalizeThemeId,
    parseSelectableThreadThemes
} from '../../domain/entities/thread.js'
import { IGMessage } from '../../domain/entities/message.js'
import { IGUser } from '../../domain/entities/user.js'
import { DirectThreadNotFound, InstagramError } from '../../domain/errors.js'
import { asArray, asRecord, generateUuid, idList } from '../../shared/utils.js'
import { get, ok, postWithDefaults } from './content-shared.js'

export interface ThreadCoordinatorDependencies {
    readonly api: PrivateApi
    readonly session: SessionData
    readonly logger: Logger
}

export interface ThreadChunkOptions {
    readonly selectedFilter?: 'flagged' | 'unread'
    readonly box?: 'general' | 'request'
    readonly threadMessageLimit?: number
    readonly cursor?: string
}

export interface MessageSearchResult {
    readonly message: IGMessage
    readonly thread: IGThread | null
}

const statusCodeFrom = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value)
        ? value
        : typeof value === 'string' && /^\d+$/.test(value)
          ? Number(value)
          : null

/** Application service for Direct inbox, threads, requests and search. */
export class ThreadCoordinator {
    public constructor(private readonly deps: ThreadCoordinatorDependencies) {}

    public async threads(
        amount = 20,
        options: Omit<ThreadChunkOptions, 'cursor'> = {}
    ): Promise<IGThread[]> {
        const result: IGThread[] = []
        let cursor: string | undefined
        while (result.length < amount) {
            const [threads, nextCursor] = await this.threadsChunk({ ...options, cursor })
            result.push(...threads.slice(0, amount - result.length))
            if (!nextCursor || nextCursor === cursor) break
            cursor = nextCursor
        }
        return result
    }

    public async threadsChunk(
        options: ThreadChunkOptions = {}
    ): Promise<[IGThread[], string | null]> {
        const params: Record<string, string | number> = {
            tracking: JSON.stringify({
                eb_device_id: '0',
                igd_request_log_tracking_id: generateUuid()
            }),
            visual_message_return_type: 'unseen',
            thread_message_limit: '10',
            persistentBadging: 'true',
            limit: '20',
            is_prefetching: 'false',
            fetch_reason: 'initial_snapshot',
            include_old_mrs: 'false',
            no_pending_badge: 'true',
            push_disabled: 'false'
        }
        if (options.selectedFilter) params.selected_filter = options.selectedFilter
        if (options.box) params.folder = options.box === 'general' ? '1' : '0'
        if (options.threadMessageLimit !== undefined) {
            params.thread_message_limit = String(options.threadMessageLimit)
        }
        if (options.cursor) {
            params.cursor = options.cursor
            params.direction = 'older'
            params.fetch_reason = 'page_scroll'
        }

        const json = await this.deps.api.request('direct_v2/inbox/', { params })
        const inbox = asRecord(json.inbox)
        return [
            asArray(inbox.threads).map((value) => this.toThread(value)),
            (inbox.oldest_cursor as string) ?? null
        ]
    }

    public async pendingInbox(amount = 20): Promise<IGThread[]> {
        const result: IGThread[] = []
        let cursor: string | undefined
        while (result.length < amount) {
            const [threads, nextCursor] = await this.pendingChunk(cursor)
            result.push(...threads.slice(0, amount - result.length))
            if (!nextCursor || nextCursor === cursor) break
            cursor = nextCursor
        }
        return result
    }

    public requests(amount = 20): Promise<IGThread[]> {
        return this.pendingInbox(amount)
    }

    public async pendingRequestsPreview(filters: string[] = []): Promise<Record<string, unknown>> {
        return this.deps.api.request('direct_v2/async_get_pending_requests_preview/', {
            params: { pending_inbox_filters: JSON.stringify(filters) }
        })
    }

    public async pendingChunk(cursor?: string): Promise<[IGThread[], string | null]> {
        const params: Record<string, string | number> = {
            visual_message_return_type: 'unseen',
            persistentBadging: 'true',
            is_prefetching: 'false',
            request_session_id: this.deps.session.uuids.requestId
        }
        if (cursor) params.cursor = cursor
        const json = await this.deps.api.request('direct_v2/pending_inbox/', { params })
        const inbox = asRecord(json.inbox ?? json.pending_inbox)
        return [
            asArray(inbox.threads).map((value) => this.toThread(value)),
            (inbox.oldest_cursor as string) ?? null
        ]
    }

    public async pendingApprove(threadId: string | number): Promise<boolean> {
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/approve/`,
            {
                filter: 'DEFAULT',
                _uuid: this.deps.session.uuids.uuid
            },
            { signed: false }
        )
        return true
    }

    public requestApprove(threadId: string | number): Promise<boolean> {
        return this.pendingApprove(threadId)
    }

    public async spamInbox(amount = 20): Promise<IGThread[]> {
        const result: IGThread[] = []
        let cursor: string | undefined
        while (result.length < amount) {
            const [threads, nextCursor] = await this.spamChunk(cursor)
            result.push(...threads.slice(0, amount - result.length))
            if (!nextCursor || nextCursor === cursor) break
            cursor = nextCursor
        }
        return result
    }

    public async spamChunk(cursor?: string): Promise<[IGThread[], string | null]> {
        const params: Record<string, string> = {
            visual_message_return_type: 'unseen',
            persistentBadging: 'true',
            is_prefetching: 'false'
        }
        if (cursor) params.cursor = cursor
        const json = await this.deps.api.request('direct_v2/spam_inbox/', { params })
        const inbox = asRecord(json.inbox ?? json.spam_inbox)
        return [
            asArray(inbox.threads).map((value) => this.toThread(value)),
            (inbox.oldest_cursor as string) ?? null
        ]
    }

    public async threadChunk(
        threadId: string | number,
        amount = 20,
        cursor?: string
    ): Promise<[IGThread, string | null]> {
        const params: Record<string, string | number> = {
            visual_message_return_type: 'unseen',
            direction: 'older',
            seq_id: '40065',
            limit: String(amount || 20)
        }
        if (cursor) params.cursor = cursor
        try {
            const json = await this.deps.api.request(`direct_v2/threads/${threadId}/`, { params })
            const raw = asRecord(json.thread)
            const thread = this.toThread(raw)
            return [thread, thread.oldestCursor]
        } catch (error) {
            if (error instanceof InstagramError && error.status === 404) {
                throw new DirectThreadNotFound(String(error.message), error.data, error.status)
            }
            throw error
        }
    }

    public async thread(threadId: string | number, amount = 20): Promise<IGThread> {
        let accumulated: unknown[] = []
        let cursor: string | undefined
        let lastRaw: Record<string, unknown> = {}
        while (accumulated.length < amount) {
            const [thread, nextCursor] = await this.threadChunk(
                threadId,
                Math.min(amount - accumulated.length, 20),
                cursor
            )
            lastRaw = thread.raw
            accumulated = [...accumulated, ...asArray(thread.raw.items ?? thread.raw.messages)]
            if (!nextCursor || nextCursor === cursor) break
            cursor = nextCursor
        }
        return this.toThread({ ...lastRaw, items: accumulated.slice(0, amount) })
    }

    public async messages(threadId: string | number, amount = 20): Promise<IGMessage[]> {
        const thread = await this.thread(threadId, amount)
        return [...thread.messages]
    }

    public async messagesChunk(
        threadId: string | number,
        amount = 20,
        cursor?: string
    ): Promise<[IGMessage[], string | null]> {
        const [thread, nextCursor] = await this.threadChunk(threadId, amount, cursor)
        return [[...thread.messages], nextCursor]
    }

    public async message(
        threadId: string | number,
        messageId: string | number,
        amount = 20
    ): Promise<IGMessage> {
        const messages = await this.messages(threadId, amount)
        const found = messages.find((item) => item.id === String(messageId))
        if (!found)
            throw new InstagramError('Direct message not found', { message: 'message_not_found' })
        return found
    }

    public async threadByParticipants(
        userIds: ReadonlyArray<string | number>
    ): Promise<Record<string, unknown>> {
        const ids = idList([...userIds])
        if (!ids.length) throw new InstagramError('user_ids cannot be empty')
        return this.deps.api.request('direct_v2/threads/get_by_participants/', {
            params: {
                recipient_users: JSON.stringify(ids.map((id) => Number(id) || id)),
                seq_id: 2580572,
                limit: 20
            }
        })
    }

    public async search(query: string, mode = 'universal'): Promise<IGUser[]> {
        const json = await this.deps.api.request('direct_v2/ranked_recipients/', {
            params: {
                max_ai_bot_results: '0',
                max_ig_bus_results: '10',
                mode,
                show_threads: 'true',
                query: String(query),
                max_ig_results: '10',
                max_ibc_results: '20',
                max_fb_results: '0'
            }
        })
        return asArray(json.user_search_results)
            .map((value) => IGUser.from(value))
            .filter((user) => user.id && user.username)
    }

    public async messageSearch(query: string): Promise<MessageSearchResult[]> {
        const json = await this.deps.api.request('direct_v2/search_secondary/', {
            params: {
                hide_locked_threads: '{"message_content":"false"}',
                offsets: '{"message_content":"0","reshared_content":""}',
                query: String(query),
                result_types: '["message_content","reshared_content"]'
            }
        })
        return asArray(json.results).map((value) => {
            const record = asRecord(value)
            const payload = asRecord(record.payload)
            const thread = asRecord(record.thread)
            return {
                message: new IGMessage(asRecord(payload.message ?? payload)),
                thread: Object.keys(thread).length ? this.toThread(thread) : null
            }
        })
    }

    public async activePresence(): Promise<Record<string, unknown>> {
        const json = await this.deps.api.request('direct_v2/get_presence_active_now/', {
            params: { recent_thread_limit: 0, suggested_followers_limit: 100 }
        })
        return asRecord(json.user_presence)
    }

    public async presence(
        userIds: ReadonlyArray<string | number>
    ): Promise<Record<string, unknown>> {
        return this.deps.api.request(
            'direct_v2/fetch_and_subscribe_presence/',
            {
                _uuid: this.deps.session.uuids.uuid,
                subscriptions_off: 'false',
                request_data: JSON.stringify(idList([...userIds]))
            },
            { signed: false }
        )
    }

    public async hide(threadId: string | number, moveToSpam = false): Promise<boolean> {
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/hide/`,
            {
                should_move_future_requests_to_spam: moveToSpam,
                _uuid: this.deps.session.uuids.uuid
            },
            { signed: false }
        )
        return true
    }

    public async updateTitle(threadId: string | number, title: string): Promise<boolean> {
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/update_title/`,
            {
                _uuid: this.deps.session.uuids.uuid,
                title
            },
            { signed: false }
        )
        return true
    }

    public async addUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        const ids = idList([...userIds])
        if (!ids.length) throw new InstagramError('user_ids cannot be empty')
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/add_user/`,
            {
                _uuid: this.deps.session.uuids.uuid,
                user_ids: JSON.stringify(ids)
            },
            { signed: false }
        )
        return true
    }

    public async removeUsers(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        const ids = idList([...userIds])
        if (!ids.length) throw new InstagramError('user_ids cannot be empty')
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/remove_users/`,
            {
                _uuid: this.deps.session.uuids.uuid,
                user_ids: JSON.stringify(ids)
            },
            { signed: false }
        )
        return true
    }

    public async addAdmins(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        const ids = idList([...userIds])
        if (!ids.length) throw new InstagramError('user_ids cannot be empty')
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/add_admins/`,
            {
                _uuid: this.deps.session.uuids.uuid,
                user_ids: JSON.stringify(ids)
            },
            { signed: false }
        )
        return true
    }

    public async removeAdmins(
        threadId: string | number,
        userIds: ReadonlyArray<string | number>
    ): Promise<boolean> {
        const ids = idList([...userIds])
        if (!ids.length) throw new InstagramError('user_ids cannot be empty')
        await this.deps.api.request(
            `direct_v2/threads/${threadId}/remove_admins/`,
            {
                _uuid: this.deps.session.uuids.uuid,
                user_ids: JSON.stringify(ids)
            },
            { signed: false }
        )
        return true
    }

    public async leaveThread(threadId: string | number): Promise<boolean> {
        await this.deps.api.request(`direct_v2/threads/${threadId}/leave/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    public async createGroup(userIds: ReadonlyArray<string | number>, title = ''): Promise<string> {
        const ids = idList([...userIds])
        if (ids.length < 2)
            throw new InstagramError('At least two users are required to create a group')
        const json = await this.deps.api.request('direct_v2/create_group_thread/', {
            _uuid: this.deps.session.uuids.uuid,
            _uid: this.deps.session.userId ?? '0',
            client_context: generateUuid(),
            is_partnership_folder: 'false',
            recipient_users: JSON.stringify(ids.map((id) => Number(id) || id)),
            thread_title: title
        })
        return String(json.thread_id ?? asRecord(json.thread).thread_id ?? '')
    }

    public async mute(threadId: string | number, revert = false): Promise<boolean> {
        const endpoint = revert ? 'unmute' : 'mute'
        await this.deps.api.request(`direct_v2/threads/${threadId}/${endpoint}/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    public unmute(threadId: string | number): Promise<boolean> {
        return this.mute(threadId, true)
    }

    public async muteVideoCall(threadId: string | number, revert = false): Promise<boolean> {
        const endpoint = revert ? 'unmute_video_call' : 'mute_video_call'
        await this.deps.api.request(`direct_v2/threads/${threadId}/${endpoint}/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    public unmuteVideoCall(threadId: string | number): Promise<boolean> {
        return this.muteVideoCall(threadId, true)
    }

    public async muteMentions(threadId: string | number, revert = false): Promise<boolean> {
        const endpoint = revert ? 'unmute_mentions' : 'mute_mentions'
        await this.deps.api.request(`direct_v2/threads/${threadId}/${endpoint}/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    public unmuteMentions(threadId: string | number): Promise<boolean> {
        return this.muteMentions(threadId, true)
    }

    public async pin(threadId: string | number, revert = false): Promise<boolean> {
        const endpoint = revert ? 'unpin' : 'pin'
        await this.deps.api.request(`direct_v2/threads/${threadId}/${endpoint}/`, {
            _uuid: this.deps.session.uuids.uuid
        })
        return true
    }

    public unpin(threadId: string | number): Promise<boolean> {
        return this.pin(threadId, true)
    }

    public async setE2eeEligibility(eligibility = 4): Promise<boolean> {
        await this.deps.api.request(
            'direct_v2/set_e2ee_eligibility/',
            {
                _uuid: this.deps.session.uuids.uuid,
                e2ee_eligibility: String(eligibility)
            },
            { signed: false }
        )
        return true
    }

    public async media(threadId: string | number, amount = 20): Promise<Record<string, unknown>[]> {
        let maxTimestamp: number | undefined
        const result: Record<string, unknown>[] = []
        while (result.length < amount) {
            const params: Record<string, string | number> = {
                tracking: JSON.stringify({
                    eb_device_id: '0',
                    igd_request_log_tracking_id: generateUuid()
                }),
                limit: 20,
                media_type: 'media_shares'
            }
            if (maxTimestamp !== undefined) params.max_timestamp = maxTimestamp
            const json = await this.deps.api.request(`direct_v2/threads/${threadId}/media/`, {
                params
            })
            const items = asArray(json.items)
            result.push(...items.slice(0, amount - result.length).map((item) => asRecord(item)))
            const last = asRecord(items[items.length - 1])
            const timestamp = Number(last.timestamp ?? 0)
            if (!json.more_available || !items.length || !timestamp || timestamp === maxTimestamp)
                break
            maxTimestamp = timestamp
        }
        return result
    }

    public async channels(
        userId?: string | number,
        threadSubtypes: ReadonlyArray<number> = [29]
    ): Promise<Record<string, unknown>[]> {
        const json = await this.deps.api.request('direct_v2/get_all_channels/', {
            params: {
                user_id: String(userId ?? this.deps.session.userId ?? '0'),
                thread_subtypes: JSON.stringify([...threadSubtypes])
            }
        })
        return asArray(json.all_channels_list).map((value) => asRecord(value))
    }

    public async searchGenAiBots(amount = 20): Promise<IGUser[]> {
        const json = await this.deps.api.request('direct_v2/search_gen_ai_bots/', {
            params: { num_ai_bots: String(amount) }
        })
        return asArray(json.user_search_results)
            .map((value) => IGUser.from(value))
            .filter((user) => Boolean(user.username))
    }

    public async hasInteropUpgraded(): Promise<boolean> {
        const json = await this.deps.api.request('direct_v2/has_interop_upgraded/')
        return Boolean(json.has_interop_upgraded)
    }

    /** Lista os temas oferecidos pelo seletor "Customize chat → Theme". */
    public async selectableThemes(): Promise<IGSelectableThreadTheme[]> {
        const json = await get(this.deps.api, 'direct_v2/selectable_themes/')
        return parseSelectableThreadThemes(json)
    }

    /**
     * Aplica um tema do seletor a uma thread. O id do tema é validado como dígitos
     * porque ele é usado como segmento do path `set_theme`.
     */
    public async setTheme(
        threadId: string | number,
        themeId: string | number
    ): Promise<IGThreadThemeChangeResult> {
        const threadKey = String(threadId)
        if (!/^\d+$/.test(threadKey)) {
            throw new TypeError('threadId deve conter apenas dígitos')
        }
        const themeKey = normalizeThemeId(themeId)
        const json = await postWithDefaults(
            this.deps,
            `direct_v2/threads/${threadKey}/set_theme/${themeKey}/`,
            { theme_id: themeKey, thread_v2_id: threadKey },
            { signed: false }
        )
        return {
            ok: ok(json),
            status: typeof json.status === 'string' ? json.status : null,
            statusCode: statusCodeFrom(json.status_code)
        }
    }

    private toThread(value: unknown): IGThread {
        const raw = asRecord(value)
        const items = asArray(raw.items ?? raw.messages).map((item) => {
            const message = asRecord(item)
            return { ...message, thread_id: message.thread_id ?? raw.thread_id ?? raw.id }
        })
        return new IGThread({ ...raw, items })
    }
}

export type { IGSendAttribute }
