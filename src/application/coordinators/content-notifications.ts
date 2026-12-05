import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import {
    boolFromStatus,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface NotificationsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export type NotificationSettingValue = 'off' | 'following_only' | 'everyone'
export type NotificationMuteValue =
    'cancel' | '15_minutes' | '1_hour' | '2_hour' | '4_hour' | '8_hour'

export type NotificationSettingKind =
    | 'likes'
    | 'like_and_comment_on_photo_user_tagged'
    | 'user_tagged'
    | 'comments'
    | 'comment_likes'
    | 'first_post'
    | 'new_follower'
    | 'follow_request_accepted'
    | 'connection_notification'
    | 'tagged_in_bio'
    | 'pending_direct_share'
    | 'direct_share_activity'
    | 'direct_group_requests'
    | 'video_call'
    | 'rooms'
    | 'live_broadcast'
    | 'felix_upload_result'
    | 'view_count'
    | 'fundraiser_creator'
    | 'fundraiser_supporter'
    | 'notification_reminders'
    | 'announcements'
    | 'report_updated'
    | 'login_notification'

const ALL_KINDS: readonly NotificationSettingKind[] = [
    'likes',
    'like_and_comment_on_photo_user_tagged',
    'user_tagged',
    'comments',
    'comment_likes',
    'first_post',
    'new_follower',
    'follow_request_accepted',
    'connection_notification',
    'tagged_in_bio',
    'pending_direct_share',
    'direct_share_activity',
    'direct_group_requests',
    'video_call',
    'rooms',
    'live_broadcast',
    'felix_upload_result',
    'view_count',
    'fundraiser_creator',
    'fundraiser_supporter',
    'notification_reminders',
    'announcements',
    'report_updated',
    'login_notification'
]

export class NotificationsCoordinator {
    public constructor(private readonly deps: NotificationsCoordinatorDependencies) {}

    public settings(
        contentType: NotificationSettingKind | 'mute_all',
        value: NotificationSettingValue | NotificationMuteValue
    ): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'notifications/change_notification_settings/', {
            content_type: contentType,
            setting_value: value
        })
    }

    public async disableAll(): Promise<boolean> {
        let success = true
        for (const kind of ALL_KINDS) {
            const response = await this.settings(kind, 'off')
            success = boolFromStatus(response) && success
        }
        return success
    }

    public async muteAll(value: NotificationMuteValue = '8_hour'): Promise<boolean> {
        return boolFromStatus(await this.settings('mute_all', value))
    }

    public async set(
        kind: NotificationSettingKind,
        value: NotificationSettingValue = 'off'
    ): Promise<boolean> {
        return boolFromStatus(await this.settings(kind, value))
    }
}
