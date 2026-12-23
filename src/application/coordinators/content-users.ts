import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import type { PublicApiPort } from '@application/ports/public-api.js'
import { INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL, INSTAGRAM_WWW_URL } from '@shared/instagram-links.js'
import { asArray, asRecord, compactJson } from '@shared/utils.js'
import {
    boolFromStatus,
    get,
    paginate,
    post,
    postWithAction,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'
import {
    collectChunks,
    cursorString,
    edgeNodes,
    hasPrivateAuth,
    nestedRecord,
    pageInfoCursor,
    publicGraphqlQueryHash,
    requirePublicApi,
    sliceAmount,
    type ChunkPage
} from './content-chunk.js'

export interface UsersCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
    /** Saved-session web helper used by the doc-id GraphQL variants. */
    readonly publicApi?: PublicApiPort
}

const USER_WEB_PROFILE_DOC_ID = '28036671149327607'
const USER_INFO_BY_USERNAME_DOC_ID = '26347858941511777'
const FOLLOWERS_GQL_QUERY_HASH = '37479f2b8209594dde7facb0d904896a'
const FOLLOWING_GQL_QUERY_HASH = '58712303d941c6855d4e888c5f0cd22f'
const RELATED_PROFILES_GQL_QUERY_HASH = 'ad99dd9d3646cc3c0dda65debcd266a7'
const MAX_USER_COUNT = 200
const INFO_FROM_MODULES = [
    'self_profile',
    'feed_timeline',
    'profile',
    'discover_people',
    'direct_thread',
    'search'
] as const

const normalizeUsername = (username: string): string => {
    const normalized = username.trim().replace(/^@+/, '').trim().toLowerCase()
    if (!normalized) throw new TypeError('username is required')
    return normalized
}

const userRecord = (response: JsonRecord, label: string): JsonRecord => {
    const user = asRecord(response.user)
    if (Object.keys(user).length === 0) throw new Error(`User not found: ${label}`)
    return user
}

export class UsersCoordinator {
    public constructor(private readonly deps: UsersCoordinatorDependencies) {}

    public info(userId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `users/${String(userId)}/info/`)
    }

    public infoByUsername(username: string): Promise<JsonRecord> {
        return get(this.deps.api, `users/${encodeURIComponent(username)}/usernameinfo/`)
    }

    /** Read the relationship state for one user (`friendships/show/`). */
    public friendship(userId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `friendships/show/${String(userId)}/`, {
            is_external_deeplink_profile_view: 'false'
        })
    }

    /** Read relationship state for multiple users in one request. */
    public async friendships(userIds: ReadonlyArray<string | number>): Promise<JsonRecord[]> {
        const ids = userIds.map(String)
        if (!ids.length) return []
        const response = await postWithDefaults(this.deps, 'friendships/show_many/', {
            user_ids: ids.join(',')
        })
        const statuses = asRecord(response.friendship_statuses)
        return Object.keys(statuses).map((userId) => ({
            user_id: String(userId),
            ...asRecord(statuses[String(userId)])
        }))
    }

    /**
     * User info from the private `users/{id}/info/` route with the profile
     * entry-point parameters; returns the inner `user` record.
     */
    public async infoV1(
        userId: string | number,
        fromModule: (typeof INFO_FROM_MODULES)[number] = 'self_profile',
        isAppStart = false
    ): Promise<JsonRecord> {
        if (!INFO_FROM_MODULES.includes(fromModule)) {
            throw new Error(`Unsupported fromModule: ${fromModule}`)
        }
        const response = await get(this.deps.api, `users/${String(userId)}/info/`, {
            is_prefetch: 'false',
            entry_point: fromModule === 'self_profile' ? 'self_profile' : 'profile',
            from_module: fromModule,
            is_app_start: isAppStart
        })
        return userRecord(response, String(userId))
    }

    /** User info from the private `users/{username}/usernameinfo/` route. */
    public async infoByUsernameV1(username: string): Promise<JsonRecord> {
        const normalized = normalizeUsername(username)
        const response = await get(
            this.deps.api,
            `users/${encodeURIComponent(normalized)}/usernameinfo/`
        )
        return userRecord(response, normalized)
    }

    /**
     * Raw `users/web_profile_info/` response. The route only exists on
     * the www surface and answers `not-logged-in` to the mobile
     * presentation (Android agent, private authorization, no web
     * cookies), so it goes through the web transport after the web
     * session bootstrap mints the www cookies. Without an injected web
     * port it falls back to the private transport with a www URL.
     */
    private async webProfileInfoResponse(normalized: string): Promise<JsonRecord> {
        const url = `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(normalized)}`
        const publicApi = this.deps.publicApi
        if (publicApi?.request) {
            await publicApi.ensureWebSession?.()
            return publicApi.request(url, {
                headers: {
                    Accept: '*/*',
                    Referer: INSTAGRAM_WWW_URL,
                    'X-IG-App-ID': '936619743392459',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-Asbd-Id': '129477'
                }
            })
        }
        return get(
            this.deps.api,
            'users/web_profile_info/',
            { username: normalized },
            {
                url,
                signed: false,
                headers: {
                    Accept: '*/*',
                    Referer: INSTAGRAM_WWW_URL,
                    'X-IG-App-ID': '936619743392459',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-Asbd-Id': '129477'
                }
            }
        )
    }

    /** Web profile payload (`data`) from the www `users/web_profile_info/` route. */
    public async webProfileInfoV1(username: string): Promise<JsonRecord> {
        const normalized = normalizeUsername(username)
        const response = await this.webProfileInfoResponse(normalized)
        const data = asRecord(response.data)
        if (Object.keys(data).length === 0) throw new Error(`User not found: ${normalized}`)
        return data
    }

    /**
     * User info from the public web profile endpoint
     * (`api/v1/users/web_profile_info/`); returns the inner `user` record.
     */
    public async infoByUsernameGql(username: string): Promise<JsonRecord> {
        const normalized = normalizeUsername(username)
        const response = await this.webProfileInfoResponse(normalized)
        const user = nestedRecord(response, 'data', 'user')
        if (Object.keys(user).length === 0) throw new Error(`User not found: ${normalized}`)
        return user
    }

    private webProfileVariables(userId: string | number): JsonRecord {
        return {
            enable_integrity_filters: true,
            id: String(userId),
            render_surface: 'PROFILE',
            __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
            __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
            __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
            __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: false,
            __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: false
        }
    }

    /**
     * Raw web profile `user` record from the doc-id GraphQL route. Requires
     * a saved web session (injected public API port).
     */
    public async webProfileInfoGql(userId: string | number): Promise<JsonRecord> {
        const publicApi = requirePublicApi(this.deps.publicApi, 'webProfileInfoGql')
        const data = await publicApi.docIdGraphqlRequest(
            USER_WEB_PROFILE_DOC_ID,
            this.webProfileVariables(userId),
            {
                referer: `https://www.instagram.com/${encodeURIComponent(String(userId))}/`,
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const user = asRecord(data.user)
        if (Object.keys(user).length === 0) throw new Error(`User not found: ${String(userId)}`)
        return user
    }

    /** User info from the doc-id web profile GraphQL route (v2 shape). */
    public infoV2Gql(userId: string | number): Promise<JsonRecord> {
        return this.webProfileInfoGql(userId)
    }

    /** Alias of {@link infoV2Gql}; the GraphQL user-info route. */
    public infoGql(userId: string | number): Promise<JsonRecord> {
        return this.infoV2Gql(userId)
    }

    /**
     * Resolve a username through the search doc-id query, then load the
     * exact-match profile through {@link infoV2Gql}.
     */
    public async infoByUsernameV2Gql(username: string): Promise<JsonRecord> {
        const normalized = normalizeUsername(username)
        const publicApi = requirePublicApi(this.deps.publicApi, 'infoByUsernameV2Gql')
        const data = await publicApi.docIdGraphqlRequest(
            USER_INFO_BY_USERNAME_DOC_ID,
            { hasQuery: true, query: normalized },
            {
                referer: INSTAGRAM_WWW_URL,
                url: INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL,
                includeLsd: true,
                includeFbDtsg: true
            }
        )
        const users = asArray(nestedRecord(data, 'xdt_api__v1__fbsearch__non_profiled_serp').users)
        for (const entry of users) {
            const user = asRecord(entry)
            if (String(user.username ?? '').toLowerCase() === normalized) {
                return this.infoV2Gql(String(user.pk ?? user.id))
            }
        }
        throw new Error(`User not found: ${normalized}`)
    }

    /** Resolve a username to its numeric user id. */
    public async idFromUsername(username: string): Promise<string> {
        const user = await this.infoByUsernameV1(username).catch(() =>
            this.infoByUsername(username).then((response) => userRecord(response, username))
        )
        const pk = user.pk ?? user.id
        if (pk === undefined || pk === null || pk === '') {
            throw new Error(`User not found: ${username}`)
        }
        return String(pk)
    }

    /** Username for a user id, preferring the private route when signed in. */
    public async usernameFromUserId(userId: string | number): Promise<string> {
        const viaV1 = async (): Promise<string> => {
            const user = await this.infoV1(userId)
            if (typeof user.username !== 'string' || !user.username) {
                throw new Error(`User not found: ${String(userId)}`)
            }
            return user.username
        }
        if (hasPrivateAuth(this.deps.session)) {
            return viaV1().catch(() => this.usernameFromUserIdGql(userId))
        }
        return this.usernameFromUserIdGql(userId).catch(() => viaV1())
    }

    /** Username for a user id from the web profile GraphQL route. */
    public async usernameFromUserIdGql(userId: string | number): Promise<string> {
        const user = await this.webProfileInfoGql(userId)
        if (typeof user.username !== 'string' || !user.username) {
            throw new Error(`User not found: ${String(userId)}`)
        }
        return user.username
    }

    /** "About this account" payload from the profile Bloks action. */
    public async aboutV1(userId: string | number): Promise<JsonRecord> {
        const version = this.deps.session.deviceSettings.bloksVersioningId
        return post(
            this.deps.api,
            'bloks/apps/com.instagram.interactions.about_this_account/',
            {
                referer_type: 'ProfileMore',
                target_user_id: String(userId),
                bk_client_context: compactJson({ bloks_version: version, styles_id: 'instagram' }),
                bloks_versioning_id: version
            },
            { signed: false }
        )
    }

    /** Relationship state from `friendships/show/`, with `user_id` attached. */
    public async friendshipV1(userId: string | number): Promise<JsonRecord> {
        const response = await this.friendship(userId)
        return { user_id: String(userId), ...response }
    }

    /**
     * Bulk relationship states from `friendships/show_many/` (unsigned, as
     * the mobile client sends it), one record per user.
     */
    public async friendshipsV1(userIds: ReadonlyArray<string | number>): Promise<JsonRecord[]> {
        const ids = userIds.map(String)
        if (!ids.length) return []
        const response = await post(
            this.deps.api,
            'friendships/show_many/',
            { user_ids: ids.join(','), _uuid: this.deps.session.uuids.uuid },
            { signed: false }
        )
        const statuses = asRecord(response.friendship_statuses)
        return Object.entries(statuses).map(([userId, status]) => ({
            user_id: userId,
            ...asRecord(status)
        }))
    }

    /** Guides for a user from `guides/user/{id}/` (same route as {@link guides}). */
    public guidesV1(userId: string | number): Promise<JsonRecord[]> {
        return this.guides(userId)
    }

    /**
     * Suggested profiles envelope for a user; with `expandSuggestion` the
     * chained ids are expanded through the suggestion-details route.
     */
    public async suggestedProfiles(
        userId: string | number,
        expandSuggestion = false
    ): Promise<JsonRecord> {
        const chained = await this.chaining(userId)
        if (!expandSuggestion) return chained
        const ids = asArray(chained.users)
            .map((user) => asRecord(user).pk)
            .filter((pk) => pk !== undefined && pk !== null && pk !== '')
            .map(String)
        if (!ids.length) return chained
        return this.suggestionDetails(userId, ids)
    }

    /** Related profiles from the web GraphQL chaining connection. */
    public async relatedProfilesGql(userId: string | number): Promise<JsonRecord[]> {
        const data = await publicGraphqlQueryHash(
            this.deps.api,
            this.deps.session,
            RELATED_PROFILES_GQL_QUERY_HASH,
            { user_id: String(userId), include_chaining: true }
        )
        const user = asRecord(data.user)
        if (Object.keys(user).length === 0) throw new Error(`User not found: ${String(userId)}`)
        return edgeNodes(asRecord(user.edge_chaining))
    }

    /** Streamed profile envelope by user id (`users/{id}/info_stream/`). */
    public streamByIdV1(userId: string | number): Promise<JsonRecord> {
        return postWithDefaults(this.deps, `users/${String(userId)}/info_stream/`, {
            is_prefetch: false,
            entry_point: 'profile',
            from_module: 'feed_timeline'
        })
    }

    /** Streamed profile envelope by username (same route as {@link streamByUsername}). */
    public streamByUsernameV1(username: string): Promise<JsonRecord> {
        return this.streamByUsername(username)
    }

    private static flattenStream(response: JsonRecord): JsonRecord {
        const flat: JsonRecord = { ...asRecord(response.user) }
        for (const row of asArray(response.stream_rows)) {
            Object.assign(flat, asRecord(asRecord(row).user))
        }
        if (Object.keys(flat).length > 0 && flat.pk === undefined && flat.pk_id !== undefined) {
            flat.pk = flat.pk_id
        }
        return flat
    }

    /** Flat user record merged from the streamed profile rows, by user id. */
    public async streamByIdFlat(userId: string | number): Promise<JsonRecord> {
        const flat = UsersCoordinator.flattenStream(await this.streamByIdV1(userId))
        if (Object.keys(flat).length > 0) return flat
        return UsersCoordinator.flattenStream(await this.streamByIdV1(userId))
    }

    /** Flat user record merged from the streamed profile rows, by username. */
    public async streamByUsernameFlat(username: string): Promise<JsonRecord> {
        const flat = UsersCoordinator.flattenStream(await this.streamByUsernameV1(username))
        if (Object.keys(flat).length > 0) return flat
        return UsersCoordinator.flattenStream(await this.streamByUsernameV1(username))
    }

    /** User search on `users/search/` with the `query` parameter. */
    public async searchV1(query: string, count = 30): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'users/search/', { query, count })
        return asArray(response.users).map((item) => asRecord(item))
    }

    /**
     * Approves pending follow requests one by one.
     *
     * @param userIds - Users whose requests should be approved.
     * @returns Whether each request was approved, keyed by user id.
     */
    public async approveRequests(
        userIds: ReadonlyArray<string | number>
    ): Promise<Record<string, boolean>> {
        const result: Record<string, boolean> = {}
        for (const userId of userIds) result[String(userId)] = await this.approveRequest(userId)
        return result
    }

    /**
     * Declines pending follow requests one by one.
     *
     * @param userIds - Users whose requests should be declined.
     * @returns Whether each request was declined, keyed by user id.
     */
    public async declineRequests(
        userIds: ReadonlyArray<string | number>
    ): Promise<Record<string, boolean>> {
        const result: Record<string, boolean> = {}
        for (const userId of userIds) result[String(userId)] = await this.declineRequest(userId)
        return result
    }

    /** Read the streamed username profile envelope used by the app. */
    public async streamByUsername(username: string): Promise<JsonRecord> {
        const normalized = username.trim().replace(/^@+/, '').trim()
        if (!normalized) throw new Error('username is required')
        return postWithDefaults(
            this.deps,
            `users/${encodeURIComponent(normalized)}/usernameinfo_stream/`,
            {
                is_prefetch: false,
                entry_point: 'profile',
                from_module: 'feed_timeline'
            }
        )
    }

    public async short(userId: string | number): Promise<JsonRecord> {
        const response = await this.info(userId)
        return asRecord(response.user)
    }

    public async search(query: string, count = 30): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'users/search/', { q: query, count })
        return Array.isArray(response.users) ? response.users.map((item) => asRecord(item)) : []
    }

    public following(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `friendships/${String(userId)}/following/`, {
                    rank_token: this.deps.session.uuids.uuid,
                    max_id: maxId
                }),
            amount,
            ['users']
        )
    }

    public followers(userId: string | number, amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) =>
                get(this.deps.api, `friendships/${String(userId)}/followers/`, {
                    rank_token: this.deps.session.uuids.uuid,
                    max_id: maxId,
                    search_surface: 'follow_list_page'
                }),
            amount,
            ['users']
        )
    }

    public followRequests(amount?: number): Promise<JsonRecord[]> {
        return paginate(
            async (maxId) => get(this.deps.api, 'friendships/pending/', { max_id: maxId }),
            amount,
            ['users']
        )
    }

    private async friendshipListV1Chunk(
        userId: string | number,
        kind: 'followers' | 'following',
        maxAmount = 0,
        maxId?: string,
        order?: string
    ): Promise<ChunkPage> {
        // A chunk is exactly one server page; draining is the caller's
        // job (the non-chunk variants do it through collectChunks).
        const count = maxAmount > 0 ? Math.min(maxAmount, MAX_USER_COUNT) : MAX_USER_COUNT
        const params: Record<string, string | number | undefined> = {
            count,
            rank_token: this.deps.session.uuids.uuid,
            search_surface: 'follow_list_page',
            query: '',
            enable_groups: 'true',
            max_id: maxId
        }
        if (order) params.order = order
        const response = await get(this.deps.api, `friendships/${String(userId)}/${kind}/`, params)
        const seen = new Set<string>()
        const items: JsonRecord[] = []
        for (const entry of asArray(response.users)) {
            const user = asRecord(entry)
            const pk = String(user.pk ?? user.id ?? '')
            if (pk && seen.has(pk)) continue
            if (pk) seen.add(pk)
            items.push(user)
        }
        return {
            items: sliceAmount(items, maxAmount || undefined),
            nextMaxId: cursorString(response.next_max_id)
        }
    }

    /**
     * One page of followers from the private route (deduplicated within
     * the page, up to `maxAmount` when given) plus the cursor for the
     * next page. Pass `nextMaxId` back as `maxId` to continue.
     */
    public followersV1Chunk(
        userId: string | number,
        maxAmount = 0,
        maxId?: string,
        order?: string
    ): Promise<ChunkPage> {
        return this.friendshipListV1Chunk(userId, 'followers', maxAmount, maxId, order)
    }

    /** Followers from the private route, drained through {@link followersV1Chunk}. */
    public followersV1(userId: string | number, amount = 0, order?: string): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.followersV1Chunk(userId, 0, cursor, order),
            amount || undefined
        )
    }

    /** One chunk of following from the private route, with cursor. */
    public followingV1Chunk(
        userId: string | number,
        maxAmount = 0,
        maxId?: string
    ): Promise<ChunkPage> {
        return this.friendshipListV1Chunk(userId, 'following', maxAmount, maxId)
    }

    /** Following from the private route, drained through {@link followingV1Chunk}. */
    public followingV1(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.followingV1Chunk(userId, 0, cursor),
            amount || undefined
        )
    }

    private async friendshipListGqlChunk(
        userId: string | number,
        kind: 'followers' | 'following',
        maxAmount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        const variables: JsonRecord = {
            id: String(userId),
            include_reel: true,
            fetch_mutual: false,
            first: kind === 'followers' ? 12 : 24
        }
        if (endCursor) variables.after = endCursor
        const data = await publicGraphqlQueryHash(
            this.deps.api,
            this.deps.session,
            kind === 'followers' ? FOLLOWERS_GQL_QUERY_HASH : FOLLOWING_GQL_QUERY_HASH,
            variables
        )
        const user = asRecord(data.user)
        if (Object.keys(user).length === 0) {
            throw new Error(`User not found: ${String(userId)}`)
        }
        const connection = asRecord(kind === 'followers' ? user.edge_followed_by : user.edge_follow)
        return {
            items: sliceAmount(edgeNodes(connection), maxAmount || undefined),
            nextMaxId: pageInfoCursor(connection)
        }
    }

    /** One chunk of followers from the web GraphQL route, with cursor. */
    public followersGqlChunk(
        userId: string | number,
        maxAmount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        return this.friendshipListGqlChunk(userId, 'followers', maxAmount, endCursor)
    }

    /** Followers from the web GraphQL route. */
    public followersGql(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.followersGqlChunk(userId, 0, cursor),
            amount || undefined
        )
    }

    /** One chunk of following from the web GraphQL route, with cursor. */
    public followingGqlChunk(
        userId: string | number,
        maxAmount = 0,
        endCursor?: string
    ): Promise<ChunkPage> {
        return this.friendshipListGqlChunk(userId, 'following', maxAmount, endCursor)
    }

    /** Following from the web GraphQL route. */
    public followingGql(userId: string | number, amount = 0): Promise<JsonRecord[]> {
        return collectChunks(
            (cursor) => this.followingGqlChunk(userId, 0, cursor),
            amount || undefined
        )
    }

    /**
     * One chunk of pending follow requests (deduplicated) plus its cursor.
     * Requires a signed-in session.
     */
    public async followRequestsChunk(maxAmount = 0, maxId?: string): Promise<ChunkPage> {
        if (!this.deps.session.userId && !this.deps.session.cookies.sessionid) {
            throw new Error('followRequestsChunk requires login')
        }
        const response = await get(this.deps.api, 'friendships/pending/', {
            count: maxAmount > 0 ? Math.min(maxAmount, MAX_USER_COUNT) : MAX_USER_COUNT,
            max_id: maxId
        })
        const seen = new Set<string>()
        const items: JsonRecord[] = []
        for (const entry of asArray(response.users)) {
            const user = asRecord(entry)
            const pk = String(user.pk ?? user.id ?? '')
            if (pk && seen.has(pk)) continue
            if (pk) seen.add(pk)
            items.push(user)
        }
        return {
            items: sliceAmount(items, maxAmount || undefined),
            nextMaxId: cursorString(response.next_max_id)
        }
    }

    public async approveRequest(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/approve/${String(userId)}/`, {
                user_id: String(userId)
            })
        )
    }

    public async declineRequest(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/ignore/${String(userId)}/`, {
                user_id: String(userId)
            })
        )
    }

    public async follow(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithAction(this.deps, `friendships/create/${String(userId)}/`, {
                user_id: String(userId),
                container_module: 'profile'
            })
        )
    }

    public async unfollow(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithAction(this.deps, `friendships/destroy/${String(userId)}/`, {
                user_id: String(userId),
                container_module: 'profile'
            })
        )
    }

    public async block(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/block/${String(userId)}/`, {
                user_id: String(userId),
                surface: 'profile',
                is_auto_block_enabled: 'false'
            })
        )
    }

    public async unblock(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/unblock/${String(userId)}/`, {
                user_id: String(userId),
                container_module: 'profile'
            })
        )
    }

    public async removeFollower(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/remove_follower/${String(userId)}/`, {
                user_id: String(userId)
            })
        )
    }

    public async mutePosts(userId: string | number, revert = false): Promise<boolean> {
        const endpoint = revert
            ? 'friendships/unmute_posts_or_story_from_follow/'
            : 'friendships/mute_posts_or_story_from_follow/'
        return boolFromStatus(
            await postWithDefaults(this.deps, endpoint, {
                target_reel_author_id: String(userId),
                target_posts_author_id: String(userId)
            })
        )
    }

    public async muteStories(userId: string | number, revert = false): Promise<boolean> {
        const endpoint = revert
            ? 'friendships/unmute_posts_or_story_from_follow/'
            : 'friendships/mute_posts_or_story_from_follow/'
        return boolFromStatus(
            await postWithDefaults(this.deps, endpoint, {
                target_reel_author_id: String(userId)
            })
        )
    }

    private async favoriteUser(
        userId: string | number,
        surface: 'posts' | 'videos' | 'reels' | 'stories',
        revert = false
    ): Promise<boolean> {
        const action = revert ? 'unfavorite' : 'favorite'
        const suffix =
            surface === 'videos'
                ? '_for_igtv'
                : surface === 'reels'
                  ? '_for_clips'
                  : surface === 'stories'
                    ? '_for_stories'
                    : ''
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/${action}${suffix}/${String(userId)}/`, {
                user_id: String(userId)
            })
        )
    }

    public enablePostsNotifications(userId: string | number, revert = false): Promise<boolean> {
        return this.favoriteUser(userId, 'posts', revert)
    }

    public disablePostsNotifications(userId: string | number): Promise<boolean> {
        return this.enablePostsNotifications(userId, true)
    }

    public enableVideosNotifications(userId: string | number, revert = false): Promise<boolean> {
        return this.favoriteUser(userId, 'videos', revert)
    }

    public disableVideosNotifications(userId: string | number): Promise<boolean> {
        return this.enableVideosNotifications(userId, true)
    }

    public enableReelsNotifications(userId: string | number, revert = false): Promise<boolean> {
        return this.favoriteUser(userId, 'reels', revert)
    }

    public disableReelsNotifications(userId: string | number): Promise<boolean> {
        return this.enableReelsNotifications(userId, true)
    }

    public enableStoriesNotifications(userId: string | number, revert = false): Promise<boolean> {
        return this.favoriteUser(userId, 'stories', revert)
    }

    public disableStoriesNotifications(userId: string | number): Promise<boolean> {
        return this.enableStoriesNotifications(userId, true)
    }

    public async closeFriend(userId: string | number, add: boolean): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, 'friendships/set_besties/', {
                add: add ? [String(userId)] : [],
                remove: add ? [] : [String(userId)],
                module: 'profile',
                source: 'audience_manager',
                block_on_empty_thread_creation: 'false'
            })
        )
    }

    public creatorInfo(userId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, 'creator/creator_info/', {
            user_id: String(userId),
            entry_point: 'direct_thread',
            surface_type: 'android'
        })
    }

    public async guides(userId: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `guides/user/${String(userId)}/`)
        return Array.isArray(response.guides) ? response.guides.map((item) => asRecord(item)) : []
    }

    public chaining(userId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, 'discover/chaining/', {
            module: 'profile',
            target_id: String(userId),
            profile_chaining_check: 'false',
            eligible_for_threads_cta: 'false'
        })
    }

    public async suggested(userId: string | number): Promise<JsonRecord[]> {
        const response = await this.chaining(userId)
        return asArray(response.users).map((item) => asRecord(item))
    }

    public suggestionDetails(
        userId: string | number,
        chainedIds: ReadonlyArray<string | number> | string
    ): Promise<JsonRecord> {
        const ids = typeof chainedIds === 'string' ? chainedIds : chainedIds.map(String).join(',')
        return get(this.deps.api, 'discover/fetch_suggestion_details/', {
            target_id: String(userId),
            chained_ids: ids,
            include_social_context: '1'
        })
    }

    public async relatedProfiles(userId: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `fbsearch/profile_link_search/`, {
            profile_id: String(userId)
        })
        return Array.isArray(response.users) ? response.users.map((item) => asRecord(item)) : []
    }
}
