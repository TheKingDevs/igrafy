import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { asRecord } from '../../shared/utils.js'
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

    public async enablePostsNotifications(
        userId: string | number,
        revert = false
    ): Promise<boolean> {
        const action = revert ? 'unfavorite' : 'favorite'
        return boolFromStatus(
            await postWithDefaults(
                this.deps,
                `friendships/${action}_for_posts/${String(userId)}/`,
                {
                    user_id: String(userId)
                }
            )
        )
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

    public async suggested(userId: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'discover/chaining/', {
            target_id: String(userId)
        })
        return Array.isArray(response.users) ? response.users.map((item) => asRecord(item)) : []
    }

    public async relatedProfiles(userId: string | number): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, `fbsearch/profile_link_search/`, {
            profile_id: String(userId)
        })
        return Array.isArray(response.users) ? response.users.map((item) => asRecord(item)) : []
    }
}
