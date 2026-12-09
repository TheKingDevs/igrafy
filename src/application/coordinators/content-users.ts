import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import {
    boolFromStatus,
    get,
    paginate,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface UsersCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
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
            await postWithDefaults(this.deps, `friendships/create/${String(userId)}/`, {
                user_id: String(userId),
                radio_type: 'wifi-none',
                device_id: this.deps.session.uuids.androidDeviceId
            })
        )
    }

    public async unfollow(userId: string | number): Promise<boolean> {
        return boolFromStatus(
            await postWithDefaults(this.deps, `friendships/destroy/${String(userId)}/`, {
                user_id: String(userId),
                radio_type: 'wifi-none'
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
