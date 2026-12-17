import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord, compactJson, generateUuid } from '@shared/utils.js'
import {
    INSTAGRAM_PRIVATE_GRAPHQL_URL,
    INSTAGRAM_WEB_GRAPHQL_URL,
    INSTAGRAM_WEB_HOST
} from '@shared/instagram-links.js'
import { get, paginate, post, postWithDefaults, type JsonRecord } from './content-shared.js'
import { collectChunks, sliceAmount, type ChunkPage } from './content-chunk.js'

export interface RelationshipsCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export interface AddressBookPhone {
    readonly phone_number: string
}

export interface AddressBookEmail {
    readonly email_address: string
}

export interface AddressBookContact {
    readonly first_name?: string
    readonly last_name?: string
    readonly phone_numbers?: readonly AddressBookPhone[]
    readonly email_addresses?: readonly AddressBookEmail[]
    readonly [key: string]: unknown
}

export type ReportReason = 'spam'

export interface SecondaryAccountResult {
    readonly user: JsonRecord
    readonly settings: JsonRecord
}

const PRIVATE_GRAPHQL_URL = INSTAGRAM_PRIVATE_GRAPHQL_URL
const GRAPHQL_WWW_URL = INSTAGRAM_WEB_GRAPHQL_URL
const GRAPHQL_WWW_HOST = INSTAGRAM_WEB_HOST

const FOLLOWERS_DOC_ID = '284797047911918316998205836755'
const FOLLOWING_DOC_ID = '16104639286363954576550227636'
const CLIPS_DOC_ID = '209049231614685382737238866578'
const INBOX_TRAY_DOC_ID = '2035639076042015234490020607'

const REPORT_TAGS: Readonly<Record<ReportReason, readonly string[]>> = {
    spam: ['ig_report_account', 'ig_its_inappropriate', 'ig_spam_v3']
}

const SPC_DOC_ID = '356548512611906258864738750706'
const SPC_APPS = {
    entry: 'com.bloks.www.bloks.caa.reg.spc_create_profile.async',
    username: 'com.bloks.www.bloks.caa.reg.username.async',
    optin: 'com.bloks.www.bloks.caa.reg.ac_optin.async',
    create: 'com.bloks.www.bloks.caa.reg.create.account.async'
} as const
type SpcStage = keyof typeof SPC_APPS
const SPC_FLOW = {
    flow_type: 'spc',
    flow_name: 'secondary_profile_creation_ig_default'
}
const DEFAULT_BLOKS_VERSION_ID = '799db3e387d7a21a19c72918b8698b6cd28a1516ade363792c100ed45a0f9f0b'

const MAX_WALK_DEPTH = 12
const MAX_WALK_NODES = 2000

/** Parse embedded JSON strings without assuming that every string is JSON. */
const parseJsonValue = (value: unknown): unknown => {
    if (typeof value !== 'string') return value
    const trimmed = value.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value
    try {
        return JSON.parse(trimmed) as unknown
    } catch {
        return value
    }
}

/** Bounded walk over nested records, arrays and JSON-encoded payloads. */
const walkRecords = (
    value: unknown,
    visit: (record: JsonRecord) => void,
    budget: { nodes: number },
    depth = 0
): void => {
    if (depth > MAX_WALK_DEPTH || budget.nodes >= MAX_WALK_NODES) return
    budget.nodes += 1
    const parsed = parseJsonValue(value)
    if (Array.isArray(parsed)) {
        for (const child of parsed) walkRecords(child, visit, budget, depth + 1)
        return
    }
    const record = asRecord(parsed)
    if (Object.keys(record).length === 0) return
    visit(record)
    for (const child of Object.values(record)) walkRecords(child, visit, budget, depth + 1)
}

const headerValue = (headers: JsonRecord, name: string): string | undefined => {
    const target = name.toLowerCase()
    for (const [key, value] of Object.entries(headers)) {
        if (key.toLowerCase() === target && typeof value === 'string' && value.length > 0)
            return value
    }
    return undefined
}

/** GraphQL responses may be canonical (`data` wrapper) or streamed envelopes. */
const graphqlRoot = (response: JsonRecord, field: string): JsonRecord => {
    const data = asRecord(response.data)
    const payload = Object.keys(data).length > 0 ? data : response
    const direct = asRecord(payload[field])
    if (Object.keys(direct).length > 0) return direct
    for (const [key, value] of Object.entries(payload)) {
        if (!key.includes(field)) continue
        const candidate = asRecord(value)
        if (Object.keys(candidate).length > 0) return candidate
    }
    return {}
}

const limitUsers = (record: JsonRecord, amount?: number): JsonRecord =>
    amount === undefined || amount === 0
        ? record
        : { ...record, users: asArray(record.users).slice(0, Math.max(0, amount)) }

const isFlowMatch = (flowInfo: unknown): boolean => {
    if (flowInfo === undefined || flowInfo === null) return true
    const flow = asRecord(parseJsonValue(flowInfo))
    const name = flow.flow_name
    return name === undefined || name === SPC_FLOW.flow_name
}

/** Read one unique Bloks button transition for the requested stage. */
const findContinuation = (response: JsonRecord, stage: SpcStage): JsonRecord => {
    const candidates = new Map<string, JsonRecord>()
    walkRecords(
        response,
        (record) => {
            const context = record.reg_context
            if (typeof context !== 'string' || context.length === 0) return
            if (!isFlowMatch(record.flow_info)) return
            if (stage === 'username' && record.action !== 1) return
            if (
                stage === 'optin' &&
                (record.is_tds_reg_flow !== 0 || 'user_opted_out_of_ntp' in record)
            )
                return
            if (
                stage === 'create' &&
                (record.should_ignore_suma_check !== 0 || record.app_id !== 0)
            )
                return
            if (!candidates.has(context)) candidates.set(context, record)
        },
        { nodes: 0 }
    )
    const [chosen] = [...candidates.values()]
    if (!chosen) throw new Error(`Unable to continue account creation at stage "${stage}"`)
    return chosen
}

/** Extract and validate the confirmed account, discarding raw flow bodies on failure. */
const extractRegistration = (
    response: JsonRecord,
    username: string,
    parentId: string,
    session: SessionData
): SecondaryAccountResult => {
    const matches: Array<{ user: JsonRecord; authorization: string }> = []
    walkRecords(
        response,
        (record) => {
            if (!('registration_response' in record)) return
            const result = asRecord(parseJsonValue(record.registration_response))
            if (result.account_created !== true || result.status !== 'ok') return
            const user = asRecord(result.created_user)
            const pk = String(user.pk ?? user.id ?? '')
            if (!/^\d+$/.test(pk) || Number(pk) <= 0 || pk === parentId) return
            if (String(user.username ?? '').toLowerCase() !== username.toLowerCase()) return
            const headers = asRecord(parseJsonValue(record.headers ?? record.response_headers))
            const authorization = headerValue(headers, 'ig-set-authorization')
            if (!authorization) return
            matches.push({ user, authorization })
        },
        { nodes: 0 }
    )
    const match = matches[0]
    if (!match) throw new Error('Unable to confirm secondary account creation')
    return {
        user: match.user,
        settings: {
            version: 1,
            cookies: {},
            userId: String(match.user.pk ?? match.user.id),
            username: match.user.username ?? username,
            authorization: match.authorization,
            uuids: { ...session.uuids },
            deviceSettings: { ...session.deviceSettings }
        }
    }
}

/** User, relationship and account-family endpoints over the private API. */
export class RelationshipsCoordinator {
    public constructor(private readonly deps: RelationshipsCoordinatorDependencies) {}

    /** Raw friendship status for one user. */
    public friendship(userId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `friendships/show/${String(userId)}/`, {
            is_external_deeplink_profile_view: 'false'
        })
    }

    /** Bulk friendship statuses, returned as records keyed by user id. */
    public async friendships(
        userIds: string | number | ReadonlyArray<string | number>,
        amount?: number
    ): Promise<JsonRecord[]> {
        const ids = (Array.isArray(userIds) ? userIds : [userIds]).map((id) => String(id))
        const selected = amount === undefined ? ids : ids.slice(0, Math.max(0, amount))
        const response = await post(
            this.deps.api,
            'friendships/show_many/',
            { user_ids: selected.join(','), _uuid: this.deps.session.uuids.uuid },
            { signed: false }
        )
        return Object.entries(asRecord(response.friendship_statuses)).map(([userId, status]) => ({
            user_id: userId,
            ...asRecord(status)
        }))
    }

    public searchFollowers(
        userId: string | number,
        query: string,
        amount?: number
    ): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `friendships/${String(userId)}/followers/`, {
                    search_surface: 'follow_list_page',
                    query,
                    enable_groups: 'true',
                    rank_token: this.deps.session.uuids.uuid,
                    max_id: maxId
                }),
            amount,
            ['users']
        )
    }

    public searchFollowing(
        userId: string | number,
        query: string,
        amount?: number
    ): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `friendships/${String(userId)}/following/`, {
                    includes_hashtags: 'false',
                    search_surface: 'follow_list_page',
                    query,
                    enable_groups: 'true',
                    rank_token: this.deps.session.uuids.uuid,
                    max_id: maxId
                }),
            amount,
            ['users']
        )
    }

    /**
     * First page of follower search results from the private route
     * (`friendships/{id}/followers/` with `query`), without draining.
     */
    public async searchFollowersV1(userId: string | number, query: string): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `friendships/${String(userId)}/followers/`, {
            search_surface: 'follow_list_page',
            query,
            enable_groups: 'true'
        })
        return asArray(response.users).map((user) => asRecord(user))
    }

    /** First page of following search results from the private route. */
    public async searchFollowingV1(userId: string | number, query: string): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `friendships/${String(userId)}/following/`, {
            includes_hashtags: 'false',
            search_surface: 'follow_list_page',
            query,
            enable_groups: 'true'
        })
        return asArray(response.users).map((user) => asRecord(user))
    }

    /**
     * One item of the per-user feed stream (`feed/user_stream/{itemId}/`),
     * optionally flagged as a pull-to-refresh request.
     */
    public feedUserStreamItem(
        itemId: string | number,
        isPullToRefresh = false
    ): Promise<JsonRecord> {
        const data: JsonRecord = { _uuid: this.deps.session.uuids.uuid }
        if (isPullToRefresh) data.is_pull_to_refresh = 'true'
        return post(this.deps.api, `feed/user_stream/${String(itemId)}/`, data)
    }

    /** Raw private GraphQL followers page, including its root field and cursor. */
    public followersList(userId: string | number, amount?: number): Promise<JsonRecord> {
        return this.graphqlFollowers(userId).then((response) => limitUsers(response, amount))
    }

    /** Raw private GraphQL following page, including its root field and cursor. */
    public followingList(userId: string | number, amount?: number): Promise<JsonRecord> {
        return this.graphqlFollowing(userId).then((response) => limitUsers(response, amount))
    }

    /** Followers extracted from the private GraphQL list with cursor pagination. */
    public privateFollowers(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(async (maxId) => this.graphqlFollowers(userId, maxId), amount, ['users'])
    }

    /** Following extracted from the private GraphQL list with cursor pagination. */
    public privateFollowing(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(async (maxId) => this.graphqlFollowing(userId, maxId), amount, ['users'])
    }

    private async privateListChunk(
        userId: string | number,
        kind: 'followers' | 'following',
        maxAmount: number,
        maxId?: string
    ): Promise<ChunkPage> {
        const root =
            kind === 'followers'
                ? await this.graphqlFollowers(userId, maxId)
                : await this.graphqlFollowing(userId, maxId)
        if (Object.keys(root).length === 0) {
            throw new Error(`Missing private GraphQL ${kind} payload`)
        }
        const users = asArray(root.users).map((user) => asRecord(user))
        const next = root.next_max_id
        return {
            items: sliceAmount(users, maxAmount || undefined),
            nextMaxId:
                typeof next === 'string' || typeof next === 'number' ? String(next) : undefined
        }
    }

    /**
     * One chunk of followers from the private GraphQL list, with its
     * `next_max_id` cursor exposed.
     */
    public followersPrivateGqlChunk(
        userId: string | number,
        maxAmount = 0,
        maxId?: string
    ): Promise<ChunkPage> {
        return this.privateListChunk(userId, 'followers', maxAmount, maxId)
    }

    /** Followers from the private GraphQL list, drained by chunk. */
    public followersPrivateGql(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.followersPrivateGqlChunk(userId, amount > 0 ? amount : 0, cursor),
            amount || undefined
        )
    }

    /** One chunk of following from the private GraphQL list, with cursor. */
    public followingPrivateGqlChunk(
        userId: string | number,
        maxAmount = 0,
        maxId?: string
    ): Promise<ChunkPage> {
        return this.privateListChunk(userId, 'following', maxAmount, maxId)
    }

    /** Following from the private GraphQL list, drained by chunk. */
    public followingPrivateGql(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.followingPrivateGqlChunk(userId, amount, cursor),
            amount || undefined
        )
    }

    /** Profile info stream; `amount` limits the streamed rows when provided. */
    public async profileStream(userId: string | number, amount?: number): Promise<JsonRecord> {
        const response = await post(this.deps.api, `users/${String(userId)}/info_stream/`, {
            is_prefetch: false,
            entry_point: 'profile',
            from_module: 'feed_timeline'
        })
        if (amount === undefined) return response
        return {
            ...response,
            stream_rows: asArray(response.stream_rows).slice(0, Math.max(0, amount))
        }
    }

    /** Per-user feed stream; `amount` limits returned items when provided. */
    public async userFeed(userId: string | number, amount?: number): Promise<JsonRecord> {
        const response = await postWithDefaults(this.deps, `feed/user_stream/${String(userId)}/`)
        if (amount === undefined) return response
        return { ...response, items: asArray(response.items).slice(0, Math.max(0, amount)) }
    }

    /** Raw Reels profile GraphQL response for a user. */
    public clipsProfile(userId: string | number, amount?: number): Promise<JsonRecord> {
        const pageSize = amount === undefined ? 12 : Math.max(0, amount)
        const streamCount = Math.min(pageSize, 6)
        const innerData: JsonRecord = {
            target_user_id: String(userId),
            should_stream_response: false,
            sort_by_views: false,
            max_id: null,
            include_feed_video: true,
            audience: null,
            page_size: pageSize,
            no_of_medias_in_each_chunk: streamCount
        }
        const variables: JsonRecord = {
            use_stream: false,
            use_defer: false,
            enable_video_versions_in_light_media: true,
            exclude_caption_user_field: false,
            enable_thumbnails_in_light_media: false,
            enable_audience_in_light_media: false,
            enable_clips_metadata_in_light_media: false,
            exclude_main_user_field: false,
            enable_likers_in_full_media: false,
            data: innerData,
            stream_use_customized_batch: false,
            initial_stream_count: streamCount
        }
        return this.privateGraphql(
            'ClipsProfileQuery',
            'xdt_user_clips_graphql',
            variables,
            CLIPS_DOC_ID
        )
    }

    /** Raw per-user direct inbox tray digest. */
    public inboxTrayForUser(userId: string | number): Promise<JsonRecord> {
        return this.privateGraphql(
            'InboxTrayRequestForUserQuery',
            'xdt_get_inbox_tray_items',
            {
                user_id: String(userId),
                should_fetch_content_note_stack_video_info: false
            },
            INBOX_TRAY_DOC_ID
        )
    }

    /** Walk Instagram's report prompt flow and return its confirmation state. */
    public async report(userId: string | number, reason: ReportReason = 'spam'): Promise<boolean> {
        const tags = Object.hasOwn(REPORT_TAGS, reason) ? REPORT_TAGS[reason] : undefined
        if (!tags) throw new Error(`Unsupported user report reason: ${String(reason)}`)
        const first = await post(
            this.deps.api,
            'reports/get_frx_prompt/',
            {
                _uuid: this.deps.session.uuids.uuid,
                container_module: 'profile',
                entry_point: '1',
                frx_prompt_request_type: '1',
                is_dark_mode: 'false',
                location: '2',
                nua_action: '',
                object_id: String(userId),
                object_type: '5'
            },
            { signed: false }
        )
        let response = asRecord(first.response ?? first)
        let context = response.context
        if (typeof context !== 'string' || context.length === 0) {
            throw new Error('Report flow did not return an initial context')
        }
        for (const tag of tags) {
            const result = await post(
                this.deps.api,
                'reports/get_frx_prompt/',
                {
                    _uuid: this.deps.session.uuids.uuid,
                    context,
                    frx_prompt_request_type: '2',
                    is_dark_mode: 'false',
                    nua_action: '',
                    selected_tag_types: compactJson([tag])
                },
                { signed: false }
            )
            response = asRecord(result.response ?? result)
            context = response.context
            if (typeof context !== 'string' || context.length === 0) {
                throw new Error(`Report flow did not return context after tag "${tag}"`)
            }
        }
        return Boolean(response.follow_up_actions)
    }

    public addressBookLink(contacts: readonly AddressBookContact[]): Promise<JsonRecord> {
        const data: JsonRecord = { contacts: compactJson(contacts) }
        if (this.deps.session.userId) data._uid = String(this.deps.session.userId)
        return postWithDefaults(this.deps, 'address_book/link/', data, {
            params: { include: 'extra_display_name,thumbnails' }
        })
    }

    public addressBookUnlink(): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'address_book/unlink/')
    }

    /** Similar-business accounts for a category; `amount` limits returned users. */
    public async recommendedForCategory(
        categoryId: string | number,
        amount?: number
    ): Promise<JsonRecord> {
        const response = await get(this.deps.api, 'discover/recommended_accounts_for_category/', {
            target_id: this.deps.session.userId ?? '',
            category_id: String(categoryId)
        })
        return limitUsers(response, amount)
    }

    /** Expanded suggestions for a user, resolved through the chaining endpoint. */
    public async suggestionDetails(userId: string | number): Promise<JsonRecord> {
        const targetId = String(userId)
        const chained = await get(this.deps.api, 'discover/chaining/', {
            module: 'profile',
            target_id: targetId,
            profile_chaining_check: 'false',
            eligible_for_threads_cta: 'false'
        })
        const ids = asArray(chained.users)
            .map((user) => asRecord(user).pk)
            .filter((pk) => pk !== undefined && pk !== null && pk !== '')
            .map((pk) => String(pk))
        if (ids.length === 0) return chained
        return get(this.deps.api, 'discover/fetch_suggestion_details/', {
            target_id: targetId,
            chained_ids: ids.join(','),
            include_social_context: '1'
        })
    }

    /** Featured accounts for the authenticated profile. */
    public featuredAccounts(): Promise<JsonRecord> {
        return this.featuredAccountsV1(this.deps.session.userId ?? '')
    }

    /** Featured accounts for an explicit target user (private v1 route). */
    public featuredAccountsV1(targetUserId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, 'multiple_accounts/get_featured_accounts/', {
            target_user_id: String(targetUserId)
        })
    }

    /** Accounts linked to the authenticated profile. */
    public accountFamily(): Promise<JsonRecord> {
        return get(this.deps.api, 'multiple_accounts/get_account_family/')
    }

    /**
     * Create a linked additional profile through the Accounts Center flow.
     * The response is validated before any credentials are returned.
     */
    public async createSecondaryAccount(username: string): Promise<SecondaryAccountResult> {
        if (!/^[A-Za-z0-9_.]{1,30}$/.test(username)) {
            throw new Error(
                'username must contain 1-30 ASCII letters, digits, underscores or periods'
            )
        }
        const { session } = this.deps
        const parentId = String(session.userId ?? '')
        const authToken = session.authorization ?? ''
        if (!parentId || !authToken) throw new Error('An authenticated main account is required')

        const waterfallId = generateUuid()
        const entry: JsonRecord = {
            logged_out_user: '',
            qpl_join_id: String(Date.now()),
            family_device_id: session.uuids.phoneId,
            reg_info: compactJson({
                device_id: session.uuids.androidDeviceId,
                soap_creation_source: 'profile_switcher'
            }),
            device_id: session.uuids.androidDeviceId,
            offline_experiment_group: 'caa_iteration_v3_perf_ig_4',
            waterfall_id: waterfallId,
            logout_source: '',
            auth_token: authToken,
            flow_info: compactJson(SPC_FLOW),
            qe_device_id: session.uuids.uuid
        }

        let response = await this.spcRequest('entry', entry, true)
        for (const stage of ['username', 'optin', 'create'] as const) {
            const servers = findContinuation(response, stage)
            const inputs: JsonRecord = {
                aac: compactJson({
                    aac_init_timestamp: Math.floor(Date.now() / 1000),
                    aacjid: generateUuid(),
                    aaccs: ''
                }),
                lois_settings: { lois_token: '' },
                cloud_trust_token: null,
                network_bssid: null,
                zero_balance_state: ''
            }
            if (stage === 'username') {
                inputs.device_id = session.uuids.androidDeviceId
                inputs.family_device_id = session.uuids.phoneId
                inputs.qe_device_id = session.uuids.uuid
                inputs.validation_text = username
                inputs.zero_balance_state = ''
            } else if (stage === 'optin') {
                inputs.spc_disco_allow_suggestions = 1
            } else {
                inputs.passkey_eligible_device = 0
                inputs.ck_error = ''
                inputs.device_id = session.uuids.androidDeviceId
                inputs.waterfall_id = servers.waterfall_id ?? waterfallId
                inputs.zero_balance_state = ''
                inputs.failed_birthday_year_count = ''
                inputs.headers_last_infra_flow_id = ''
                inputs.ig_partially_created_account_nonce_expiry = 0
                inputs.machine_id = session.mid ?? ''
                inputs.should_ignore_existing_login = 0
                inputs.reached_from_tos_screen = 1
                inputs.ig_partially_created_account_nonce = ''
                inputs.has_dismissed_suma_pre_conf = 0
                inputs.ck_nonce = ''
                inputs.force_sessionless_nux_experience = 0
                inputs.ig_partially_created_account_user_id = 0
                inputs.ck_id = ''
                inputs.no_contact_perm_email_oauth_token = ''
                inputs.encrypted_msisdn = ''
                servers.INTERNAL__latency_qpl_instance_id = Date.now() * 1000
                servers.INTERNAL__latency_qpl_marker_id = 36707139
            }
            response = await this.spcRequest(
                stage,
                { client_input_params: inputs, server_params: servers },
                false
            )
        }
        return extractRegistration(response, username, parentId, session)
    }

    private graphqlFollowers(userId: string | number, maxId?: string): Promise<JsonRecord> {
        const variables: JsonRecord = {
            user_id: String(userId),
            skip_suggested_users: true,
            skip_more_groups_available: true,
            skip_friendship_followers_fields: true,
            request_data: {
                rank_token: this.deps.session.uuids.uuid,
                enableGroups: true
            },
            skip_page_size: true,
            skip_pending_admins: true,
            skip_has_more: true,
            search_surface: 'follow_list_page',
            query: '',
            skip_big_list: true,
            include_unseen_count: true
        }
        if (maxId !== undefined) variables.max_id = maxId
        return this.privateGraphql(
            'FollowersList',
            'xdt_api__v1__friendships__followers',
            variables,
            FOLLOWERS_DOC_ID,
            { 'X-FB-RMD': 'state=URL_ELIGIBLE' }
        ).then((response) => graphqlRoot(response, 'xdt_api__v1__friendships__followers'))
    }

    private graphqlFollowing(userId: string | number, maxId?: string): Promise<JsonRecord> {
        const variables: JsonRecord = {
            user_id: String(userId),
            skip_use_clickable_see_more: true,
            skip_preview_hashtags: true,
            skip_should_limit_list_of_followers: true,
            skip_pending_admins: true,
            skip_more_groups_available: true,
            skip_friendship_followers_fields: false,
            request_data: {
                search_surface: 'follow_list_page',
                rank_token: this.deps.session.uuids.uuid,
                includes_hashtags: true
            },
            skip_page_size: true,
            skip_friend_requests: true,
            skip_big_list: true,
            query: '',
            include_profile_update_info: true,
            skip_suggested_users: true,
            include_unseen_count: true,
            skip_has_more: true,
            enable_groups: true,
            skip_hashtag_count: true
        }
        if (maxId !== undefined) variables.max_id = maxId
        return this.privateGraphql(
            'FollowingList',
            'xdt_api__v1__friendships__following',
            variables,
            FOLLOWING_DOC_ID,
            { 'X-FB-RMD': 'state=URL_ELIGIBLE' }
        ).then((response) => graphqlRoot(response, 'xdt_api__v1__friendships__following'))
    }

    private privateGraphql(
        friendlyName: string,
        rootField: string,
        variables: JsonRecord,
        clientDocId: string,
        extraHeaders: Record<string, string> = {}
    ): Promise<JsonRecord> {
        return post(
            this.deps.api,
            'graphql/query',
            {
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: friendlyName,
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                variables: compactJson(variables),
                client_doc_id: clientDocId
            },
            {
                url: PRIVATE_GRAPHQL_URL,
                signed: false,
                headers: {
                    'X-FB-Friendly-Name': friendlyName,
                    'X-Root-Field-Name': rootField,
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'X-Client-Doc-Id': clientDocId,
                    Priority: 'u=3, i',
                    ...extraHeaders
                }
            }
        )
    }

    private spcRequest(
        stage: SpcStage,
        params: JsonRecord,
        entryRequest: boolean
    ): Promise<JsonRecord> {
        const { session } = this.deps
        const appId = SPC_APPS[stage]
        const friendlyName = `IGBloksAppRootQuery-${appId}`
        const variables: JsonRecord = {
            params: {
                params: compactJson(entryRequest ? params : { params: compactJson(params) }),
                bloks_versioning_id:
                    session.deviceSettings.bloksVersioningId || DEFAULT_BLOKS_VERSION_ID,
                infra_params: { device_id: session.uuids.uuid },
                app_id: appId
            },
            bk_context: {
                is_flipper_enabled: false,
                theme_params: [],
                debug_tooling_metadata_token: null
            }
        }
        return post(
            this.deps.api,
            'graphql_www',
            {
                method: 'post',
                pretty: 'false',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: friendlyName,
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                variables: compactJson(variables),
                purpose: 'fetch',
                client_doc_id: SPC_DOC_ID
            },
            {
                url: GRAPHQL_WWW_URL,
                signed: false,
                headers: {
                    'X-FB-Friendly-Name': friendlyName,
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    Host: GRAPHQL_WWW_HOST,
                    'X-Client-Doc-Id': SPC_DOC_ID,
                    Authorization: session.authorization ?? ''
                }
            }
        )
    }
}
