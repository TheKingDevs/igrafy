import { decodeShortcode, encodeShortcode } from '../utils/id.js'
import { asArray, asRecord, isPlainObject } from '../utils/json.js'
import { fromMicroseconds } from '../utils/time.js'

/** Port of reference implementation/extractors.py. Output is a plain normalized record. */
export type NormalizedRecord = Record<string, unknown>

export const MEDIA_TYPES_GQL = Object.freeze({
    GraphImage: 1,
    GraphVideo: 2,
    GraphSidecar: 8,
    StoryVideo: 2
} as const)

export const XDT_MEDIA_TYPES_GQL = Object.freeze({
    XDTGraphImage: 'GraphImage',
    XDTGraphVideo: 'GraphVideo',
    XDTGraphSidecar: 'GraphSidecar'
} as const)

const clone = <T>(value: T): T => structuredClone(value)

const text = (value: unknown, fallback = ''): string =>
    value === undefined || value === null ? fallback : String(value)

const numberValue = (value: unknown, fallback = 0): number => {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
}

const jsonValue = (
    data: unknown,
    path: ReadonlyArray<string | number>,
    fallback: unknown = null
): unknown => {
    let current: unknown = data
    for (const key of path) {
        if (current === null || current === undefined) return fallback
        if (Array.isArray(current)) {
            current = typeof key === 'number' ? current[key] : undefined
        } else if (isPlainObject(current)) {
            current = current[String(key)]
        } else {
            return fallback
        }
    }
    return current === undefined ? fallback : current
}

const bestByArea = <T extends Record<string, unknown>>(items: readonly T[]): T | undefined =>
    [...items].sort(
        (left, right) =>
            numberValue(left.height) * numberValue(left.width) -
            numberValue(right.height) * numberValue(right.width)
    )[items.length - 1]

const bestByConfigArea = <T extends Record<string, unknown>>(items: readonly T[]): T | undefined =>
    [...items].sort(
        (left, right) =>
            numberValue(left.config_height) * numberValue(left.config_width) -
            numberValue(right.config_height) * numberValue(right.config_width)
    )[items.length - 1]

const normalizeGraphqlTypename = (data: NormalizedRecord): void => {
    const typename = text(data.__typename)
    data.__typename = XDT_MEDIA_TYPES_GQL[typename as keyof typeof XDT_MEDIA_TYPES_GQL] ?? typename
}

const directTimestamp = (value: unknown): Date | null => fromMicroseconds(value)

const preserveDirectRawXma = (data: NormalizedRecord): void => {
    const keys = ['xma_clip', 'xma_media_share', 'xma_story_share', 'xma_profile', 'generic_xma']
    const raw: NormalizedRecord = {}
    for (const key of keys) {
        if (data[key] !== undefined && data[key] !== null) raw[key] = clone(data[key])
    }
    if (Object.keys(raw).length > 0) data.raw_xma = raw
}

const convertDirectVisualMediaTimestamps = (visualMedia: unknown): void => {
    const visual = asRecord(visualMedia)
    if (Object.keys(visual).length === 0) return
    const media = asRecord(visual.media)
    if (Object.keys(media).length > 0) {
        const summary = asRecord(media.expiring_media_action_summary)
        if (Object.keys(summary).length > 0 && summary.timestamp !== undefined) {
            summary.timestamp = directTimestamp(summary.timestamp)
        }
        const imageVersions = asRecord(media.image_versions2)
        for (const candidate of asArray(imageVersions.candidates)) {
            const record = asRecord(candidate)
            if (record.url_expiration_timestamp_us !== undefined) {
                record.url_expiration_timestamp_us = directTimestamp(
                    record.url_expiration_timestamp_us
                )
            }
        }
        for (const version of asArray(media.video_versions)) {
            const record = asRecord(version)
            if (record.url_expiration_timestamp_us !== undefined) {
                record.url_expiration_timestamp_us = directTimestamp(
                    record.url_expiration_timestamp_us
                )
            }
        }
    }
    const summary = asRecord(visual.expiring_media_action_summary)
    if (Object.keys(summary).length > 0 && summary.timestamp !== undefined) {
        summary.timestamp = directTimestamp(summary.timestamp)
    }
}

export const extractUserShort = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const pk = data.id ?? data.pk ?? null
    if (pk === null) throw new Error('User without pk')
    data.pk = pk
    if (data.latest_reel_media === undefined && data['1llatest_reel_media'] !== undefined) {
        data.latest_reel_media = data['1llatest_reel_media']
    }
    const friendship = asRecord(data.friendship_status)
    if (Object.keys(friendship).length > 0) {
        friendship.user_id ??= String(pk)
        friendship.following ??= false
        friendship.incoming_request ??= false
        friendship.is_bestie ??= false
        friendship.is_feed_favorite ??= false
        friendship.is_private ??= false
        friendship.is_restricted ??= false
        friendship.outgoing_request ??= false
        data.friendship_status = friendship
    }
    return data
}

export const extractUsertag = (input: unknown): NormalizedRecord => {
    const data = asRecord(input)
    const position = Array.isArray(data.position) ? data.position : [data.x, data.y]
    return {
        user: extractUserShort(data.user),
        x: position[0] ?? null,
        y: position[1] ?? null
    }
}

export const extractViewer = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const user = clone(asRecord(data.user))
    delete data.user
    const pk = user.id ?? user.pk ?? null
    if (pk === null) throw new Error('Viewer user without pk')
    user.pk = pk
    return { ...user, ...data }
}

export const extractBroadcastChannel = (input: unknown): NormalizedRecord[] => {
    const info = asRecord(asRecord(input).pinned_channels_info)
    return asArray(info.pinned_channels_list).map((channel) => clone(asRecord(channel)))
}

export const extractLocation = (input: unknown): NormalizedRecord | null => {
    if (!input) return null
    let data = clone(asRecord(input))
    const place = asRecord(data.place)
    if (Object.keys(place).length > 0 && place.location) data = clone(asRecord(place.location))
    data.pk = data.id ?? data.pk ?? data.location_id ?? null
    const external = data.external_id ?? data.facebook_places_id
    data.external_id =
        external === undefined || external === null || external === '' || external === 'None'
            ? null
            : numberValue(external)
    data.external_id_source = data.external_id_source ?? data.external_source
    data.address = data.address ?? data.location_address
    data.city = data.city ?? data.location_city
    data.zip = data.zip ?? data.location_zip
    let addressJson: unknown = data.address_json ?? '{}'
    if (typeof addressJson === 'string') {
        try {
            addressJson = JSON.parse(addressJson) as unknown
        } catch {
            addressJson = {}
        }
    }
    const address = asRecord(addressJson)
    if (Object.keys(address).length > 0) {
        data.address = address.street_address
        data.city = address.city_name
        data.zip = address.zip_code
    }
    return data
}

export const extractResourceV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const videos = asArray(data.video_versions).filter(isPlainObject)
    if (videos.length > 0) data.video_url = bestByArea(videos)?.url ?? null
    const candidates = asArray(asRecord(data.image_versions2).candidates).filter(isPlainObject)
    data.thumbnail_url = candidates.length > 0 ? (bestByArea(candidates)?.url ?? null) : null
    const usertags = asRecord(data.usertags)
    data.usertags = asArray(usertags.in)
        .map((tag) => extractUsertag(tag))
        .sort(
            (left, right) =>
                numberValue(asRecord(left.user).pk) - numberValue(asRecord(right.user).pk)
        )
    return data
}

export const extractResourceGql = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    normalizeGraphqlTypename(data)
    data.media_type = MEDIA_TYPES_GQL[data.__typename as keyof typeof MEDIA_TYPES_GQL] ?? 0
    if (data.pk === undefined) data.pk = data.id
    data.thumbnail_url = data.display_url
    return data
}

export const extractMediaCommentsPreviewGql = (input: unknown): NormalizedRecord | null => {
    if (!input) return null
    const data = asRecord(input)
    const pageInfo = asRecord(data.page_info)
    return {
        count: data.count ?? 0,
        has_next_page: pageInfo.has_next_page ?? false,
        end_cursor: pageInfo.end_cursor ?? null,
        comments: asArray(data.edges).map((edge) =>
            extractMediaInlineCommentGql(asRecord(edge).node)
        )
    }
}

export const extractMediaInlineCommentGql = (
    input: unknown,
    repliedToCommentId?: unknown
): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.pk = text(data.id)
    data.user = extractUserShort(data.owner)
    data.created_at_utc = data.created_at
    data.has_liked = data.has_liked ?? data.viewer_has_liked
    data.like_count = jsonValue(data, ['edge_liked_by', 'count'], 0)
    if (repliedToCommentId !== undefined) data.replied_to_comment_id = text(repliedToCommentId)
    const threaded = asRecord(data.edge_threaded_comments)
    data.replies_count = threaded.count ?? 0
    data.replies = asArray(threaded.edges).map((edge) =>
        extractMediaInlineCommentGql(asRecord(edge).node, data.pk)
    )
    return data
}

export const extractCommentGql = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const pk = data.pk ?? data.id
    if (pk === undefined || pk === null) throw new Error('Comment without pk')
    data.pk = text(pk)
    const user = asRecord(data.user ?? data.owner)
    const userPk = user.id ?? user.pk
    if (userPk === undefined || userPk === null) throw new Error('Comment user without pk')
    user.id = userPk
    data.user = extractUserShort(user)
    data.created_at_utc = data.created_at_utc ?? data.created_at
    if (data.has_liked === undefined) {
        data.has_liked = data.has_liked_comment ?? data.viewer_has_liked
    }
    if (data.like_count === undefined) {
        data.like_count = data.comment_like_count ?? jsonValue(data, ['edge_liked_by', 'count'], 0)
    }
    if (data.replied_to_comment_id === undefined && data.parent_comment_id !== undefined) {
        data.replied_to_comment_id = text(data.parent_comment_id)
    }
    data.content_type ??= 'comment'
    data.status ??= 'Active'
    return data
}

export const extractComment = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.has_liked = data.has_liked_comment
    data.like_count = data.comment_like_count
    return data
}

export const extractMediaV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.crosspost ??= []
    const videos = asArray(data.video_versions).filter(isPlainObject)
    if (videos.length > 0) data.video_url = bestByArea(videos)?.url ?? null
    if (numberValue(data.media_type) === 2 && !data.product_type) data.product_type = 'feed'
    const imageVersions = asRecord(data.image_versions2)
    const candidates = asArray(imageVersions.candidates).filter(isPlainObject)
    if (Object.keys(imageVersions).length > 0 && candidates.length > 0) {
        data.thumbnail_url = bestByArea(candidates)?.url ?? null
        const scrubber = asRecord(imageVersions.scrubber_spritesheet_info_candidates)
        if (scrubber.default !== undefined && !asRecord(scrubber.default).sprite_urls) {
            delete imageVersions.scrubber_spritesheet_info_candidates
            data.image_versions2 = imageVersions
        }
    }
    if (numberValue(data.media_type) === 8) {
        delete data.thumbnail_url
        delete data.video_url
    }
    data.location = extractLocation(data.location)
    data.user = extractUserShort(data.user)
    const usertags = asRecord(data.usertags)
    data.usertags = asArray(usertags.in)
        .map((tag) => extractUsertag(tag))
        .sort(
            (left, right) =>
                numberValue(asRecord(left.user).pk) - numberValue(asRecord(right.user).pk)
        )
    data.like_count = data.like_count ?? 0
    data.has_liked = data.has_liked ?? false
    data.sponsor_tags = asArray(data.sponsor_tags).map((tag) =>
        extractUserShort(asRecord(tag).sponsor)
    )
    data.view_count = data.view_count ?? data.video_view_count ?? 0
    data.play_count = data.play_count ?? data.video_play_count ?? 0
    data.coauthor_producers ??= []
    data.coauthor_producers = asArray(data.coauthor_producers).map((user) => extractUserShort(user))
    data.caption_text = text(asRecord(data.caption).text)
    data.resources = asArray(data.carousel_media).map((edge) => extractResourceV1(edge))
    return data
}

export const extractMediaV1Xma = (input: unknown): NormalizedRecord | null => {
    const data = clone(asRecord(input))
    if (!data.target_url) return null
    data.video_url = data.target_url
    data.title = data.title_text ?? ''
    data.preview_url = data.preview_url ?? ''
    data.preview_url_mime_type = data.preview_url_mime_type ?? ''
    data.header_icon_url = data.header_icon_url ?? null
    data.header_icon_width = data.header_icon_width ?? 0
    data.header_icon_height = data.header_icon_height ?? 0
    data.header_title_text = data.header_title_text ?? ''
    data.preview_media_fbid = data.preview_media_fbid ?? ''
    return data
}

export const extractMediaGql = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    normalizeGraphqlTypename(data)
    const user = extractUserShort(data.owner)
    const typename = text(data.__typename)
    data.media_type = MEDIA_TYPES_GQL[typename as keyof typeof MEDIA_TYPES_GQL] ?? 0
    if (numberValue(data.media_type) === 2 && !data.product_type) data.product_type = 'feed'
    const resources = [
        ...asArray(data.display_resources),
        ...asArray(data.thumbnail_resources)
    ].filter(isPlainObject)
    const sorted = [...resources].sort(
        (left, right) =>
            numberValue(left.config_width) * numberValue(left.config_height) -
            numberValue(right.config_width) * numberValue(right.config_height)
    )
    if (sorted.length > 0) data.thumbnail_url = sorted[sorted.length - 1]?.src
    else if (data.thumbnail_src !== undefined) data.thumbnail_url = data.thumbnail_src
    if (numberValue(data.media_type) === 8) {
        delete data.thumbnail_url
        delete data.video_url
    }
    const location = data.location
    delete data.location
    const mediaId = data.id
    data.pk = mediaId
    data.id = `${text(mediaId)}_${text(user.pk)}`
    data.code = data.shortcode
    data.taken_at = data.taken_at_timestamp
    data.user = user
    data.view_count = data.video_view_count ?? 0
    data.play_count = data.play_count ?? data.video_play_count
    data.comment_count = jsonValue(data, ['edge_media_to_comment', 'count'], 0)
    data.like_count = jsonValue(data, ['edge_media_preview_like', 'count'], 0)
    data.caption_text = text(
        jsonValue(data, ['edge_media_to_caption', 'edges', 0, 'node', 'text'], '')
    )
    data.usertags = asArray(asRecord(data.edge_media_to_tagged_user).edges)
        .map((edge) => extractUsertag(asRecord(edge).node))
        .sort(
            (left, right) =>
                numberValue(asRecord(left.user).pk) - numberValue(asRecord(right.user).pk)
        )
    data.resources = asArray(asRecord(data.edge_sidecar_to_children).edges).map((edge) =>
        extractResourceGql(asRecord(edge).node)
    )
    data.sponsor_tags = asArray(asRecord(data.edge_media_to_sponsor_user).edges).map((edge) =>
        extractUserShort(asRecord(asRecord(edge).node).sponsor)
    )
    data.comments_preview = extractMediaCommentsPreviewGql(
        data.edge_media_to_parent_comment ?? data.edge_media_preview_comment
    )
    data.hoisted_comments = asArray(asRecord(data.edge_media_to_hoisted_comment).edges).map(
        (edge) => extractMediaInlineCommentGql(asRecord(edge).node)
    )
    data.location = location ? extractLocation(location) : null
    return data
}

export const extractMediaOembed = (input: unknown): NormalizedRecord => clone(asRecord(input))

export const extractCollection = (input: unknown): NormalizedRecord => {
    const data: NormalizedRecord = {}
    for (const [key, value] of Object.entries(asRecord(input))) {
        data[key.startsWith('collection_') ? key.slice('collection_'.length) : key] = value
    }
    return data
}

export const extractAccount = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.pk = text(data.pk)
    data.external_url = data.external_url ?? null
    return data
}

export const extractUserGql = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.broadcast_channel = extractBroadcastChannel(data)
    data.pk = data.id
    data.media_count = jsonValue(data, ['edge_owner_to_timeline_media', 'count'], 0)
    data.follower_count = jsonValue(data, ['edge_followed_by', 'count'], 0)
    data.following_count = jsonValue(data, ['edge_follow', 'count'], 0)
    data.is_business = data.is_business_account
    data.public_email = data.business_email
    data.contact_phone_number = data.business_phone_number
    return data
}

export const extractUserV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.broadcast_channel = extractBroadcastChannel(data)
    data.external_url = data.external_url ?? null
    data.public_email = data.public_email ?? data.business_email
    data.contact_phone_number = data.contact_phone_number ?? data.business_phone_number
    const versions = asArray(data.hd_profile_pic_versions)
    const pic =
        versions.length > 0
            ? asRecord(versions[versions.length - 1])
            : asRecord(data.hd_profile_pic_url_info)
    data.profile_pic_url_hd = pic.url ?? null
    return data
}

export const extractHashtagGql = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.media_count = jsonValue(data, ['edge_hashtag_to_media', 'count'], null)
    data.profile_pic_url = data.profile_pic_url ?? null
    return data
}

export const extractHashtagV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.allow_following = numberValue(data.allow_following) === 1
    data.profile_pic_url = data.profile_pic_url ?? null
    return data
}

export const extractTrack = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.cover_artwork_uri = data.cover_artwork_uri ?? null
    data.cover_artwork_thumbnail_uri = data.cover_artwork_thumbnail_uri ?? null
    const matches = text(data.dash_manifest).match(/<BaseURL>(.+?)<\/BaseURL>/g) ?? []
    const first = matches[0]?.replace(/<\/?BaseURL>/g, '') ?? null
    data.uri = first
        ? first
              .replace(/&amp;/g, '&')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
        : null
    data.territory_validity_periods = data.territory_validity_periods ?? {}
    return data
}

const extractAboutLispy = (value: unknown, data: unknown): NormalizedRecord => {
    const params: NormalizedRecord = {}
    const raw = text(value)
    const country = raw.split('"')[1]
    if (country !== undefined) params.country = country
    const chunks = text(data).split('space_evenly')[1]?.split('stretch') ?? []
    if (chunks.length > 1) {
        const username = chunks[1]?.split('center')[1]?.split(": '")[1]?.split("',")[0]
        if (username !== undefined) params.username = username
        const date = chunks[4]?.split('&')[1]?.split("'")[2]
        if (date !== undefined) params.date = date
    }
    return params
}

export const extractAboutV1 = (input: unknown): NormalizedRecord => {
    const data = asRecord(input)
    const c = text(jsonValue(data, ['layout', 'bloks_payload', 'data', 0, 'data'], ''))
    if (c && c.includes('initial_lispy')) {
        const payload = asRecord(
            jsonValue(data, ['layout', 'bloks_payload', 'data', 0, 'data'], {})
        )
        return extractAboutLispy(payload.initial_lispy, data)
    }
    const params: NormalizedRecord = { is_verified: false }
    if (c) params.country = c
    const serialized = JSON.stringify(data)
    params.is_verified = serialized.includes('"Verified"')
    const chunks = serialized.split('")":')
    let dateFound = false
    for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index]?.trim().split(',')[0] ?? ''
        const value = chunk.startsWith('"') && chunk.endsWith('"') ? chunk.slice(1, -1) : chunk
        if (chunks[index]?.includes('"bold"}')) params.username = value
        if (dateFound) params.date = value
        if (chunks[index]?.includes('Former usernames')) {
            const next = chunks[index + 2]?.trim().split(',')[0] ?? ''
            params.former_usernames =
                next.startsWith('"') && next.endsWith('"') ? next.slice(1, -1) : next
        }
        dateFound = chunks[index]?.includes('"Date joined"') ?? false
    }
    return params
}

export const extractDirectResponse = (input: unknown): NormalizedRecord => clone(asRecord(input))

export const extractDirectShortThread = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.users = asArray(data.users).map((user) => extractUserShort(user))
    data.id = data.thread_id
    return data
}

const extractXmaItems = (data: NormalizedRecord): void => {
    const xmaClip = asArray(data.xma_clip)
    if (xmaClip.length > 0) {
        const share = extractMediaV1Xma(xmaClip[0])
        if (share) data.xma_share = share
    }
    if (data.xma_share === undefined || data.xma_share === null) {
        const xmaMediaShare = asArray(data.xma_media_share)
        if (xmaMediaShare.length > 0) {
            const share = extractMediaV1Xma(xmaMediaShare[0])
            if (share) data.xma_share = share
        }
    }
    const generic = asArray(data.generic_xma)
        .map((item) => extractMediaV1Xma(item))
        .filter((item): item is NormalizedRecord => item !== null)
    if (generic.length > 0) data.generic_xma = generic
}

const extractDirectMessageFields = (
    input: NormalizedRecord,
    isReply: boolean
): NormalizedRecord => {
    const data = clone(input)
    data.id = data.item_id
    preserveDirectRawXma(data)
    if (data.media_share) {
        const share = clone(asRecord(data.media_share))
        if (!share.code) share.code = encodeShortcode(String(share.id))
        data.media_share = extractMediaV1(share)
    }
    if (data.media) data.media = extractDirectMedia(data.media)
    if (data.voice_media) {
        const voice = asRecord(data.voice_media)
        if (voice.media) data.media = extractDirectMedia(voice.media)
    }
    const clip = asRecord(data.clip)
    if (Object.keys(clip).length > 0) {
        data.clip = extractMediaV1(asRecord(clip.clip ?? clip))
    }
    extractXmaItems(data)
    const visual = asRecord(data.visual_media)
    if (Object.keys(visual).length > 0) convertDirectVisualMediaTimestamps(visual)
    data.timestamp = directTimestamp(data.timestamp)
    data.user_id = text(data.user_id)
    if (!isReply) {
        data.client_context = data.client_context ?? ''
        const reactions = asRecord(data.reactions)
        for (const emoji of asArray(reactions.emojis)) {
            const record = asRecord(emoji)
            if (record.timestamp !== undefined) record.timestamp = directTimestamp(record.timestamp)
        }
    }
    return data
}

export const extractReplyMessage = (input: unknown): NormalizedRecord =>
    extractDirectMessageFields(asRecord(input), true)

export const extractDirectMessage = (input: unknown): NormalizedRecord => {
    const data = asRecord(input)
    const result = extractDirectMessageFields(data, false)
    if (data.replied_to_message) result.reply = extractReplyMessage(data.replied_to_message)
    return result
}

export const extractDirectMedia = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const videos = asArray(data.video_versions).filter(isPlainObject)
    if (videos.length > 0) data.video_url = bestByArea(videos)?.url ?? null
    const candidates = asArray(asRecord(data.image_versions2).candidates).filter(isPlainObject)
    if (candidates.length > 0) data.thumbnail_url = bestByArea(candidates)?.url ?? null
    if (data.user) data.user = extractUserShort(data.user)
    const audio = asRecord(data.audio)
    if (Object.keys(audio).length > 0) data.audio_url = audio.audio_src
    return data
}

export const extractDirectThread = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.pk = data.thread_v2_id
    data.id = data.thread_id
    data.messages = asArray(data.items).map((item) => {
        const message = clone(asRecord(item))
        message.thread_id = data.id
        return extractDirectMessage(message)
    })
    delete data.items
    data.users = asArray(data.users).map((user) => extractUserShort(user))
    data.inviter = data.inviter ? extractUserShort(data.inviter) : null
    data.left_users = asArray(data.left_users).map((user) => extractUserShort(user))
    data.is_close_friend_thread ??= false
    data.last_activity_at = directTimestamp(data.last_activity_at)
    const lastSeen = asRecord(data.last_seen_at)
    for (const value of Object.values(lastSeen)) {
        const seen = asRecord(value)
        if (seen.timestamp !== undefined) seen.timestamp = directTimestamp(seen.timestamp)
        if (seen.created_at !== undefined) seen.created_at = directTimestamp(seen.created_at)
        const disappearing = asRecord(seen.disappearing_messages_seen_state)
        if (Object.keys(disappearing).length > 0) {
            if (disappearing.timestamp !== undefined) {
                disappearing.timestamp = directTimestamp(disappearing.timestamp)
            }
            if (disappearing.created_at !== undefined) {
                disappearing.created_at = directTimestamp(disappearing.created_at)
            }
        }
    }
    return data
}

export const extractStoryV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    data.pk = text(data.pk)
    const videos = asArray(data.video_versions).filter(isPlainObject)
    if (videos.length > 0) data.video_url = bestByArea(videos)?.url ?? null
    if (numberValue(data.media_type) === 2 && !data.product_type) data.product_type = 'story'
    const candidates = asArray(asRecord(data.image_versions2).candidates).filter(isPlainObject)
    if (candidates.length > 0) data.thumbnail_url = bestByArea(candidates)?.url ?? null
    data.mentions = asArray(data.reel_mentions).map((mention) => clone(asRecord(mention)))
    data.locations = asArray(data.story_locations).map((location) => clone(asRecord(location)))
    data.hashtags = asArray(data.story_hashtags).map((hashtag) => clone(asRecord(hashtag)))
    data.stickers = data.story_link_stickers ?? []
    data.polls = asArray(data.story_polls).map((item) => {
        const wrapper = asRecord(item)
        const poll = asRecord(wrapper.poll_sticker ?? wrapper)
        const tallies = asArray(poll.tallies)
        const options = tallies
            .map((tally) => asRecord(tally).text)
            .filter((value): value is string => typeof value === 'string')
        return {
            id: poll.poll_id ?? poll.id,
            type: wrapper.type ?? poll.type ?? 'poll',
            x: wrapper.x ?? poll.x ?? 0.5,
            y: wrapper.y ?? poll.y ?? 0.5,
            z: wrapper.z ?? poll.z ?? 0,
            width: wrapper.width ?? poll.width ?? 0,
            height: wrapper.height ?? poll.height ?? 0,
            rotation: wrapper.rotation ?? poll.rotation ?? 0,
            is_multi_option: poll.is_multi_option ?? poll.is_multi_option_poll ?? true,
            is_shared_result: poll.is_shared_result ?? false,
            viewer_can_vote: poll.viewer_can_vote ?? true,
            finished: poll.finished ?? false,
            color: poll.color ?? 'black',
            poll_type: poll.poll_type ?? '',
            question: poll.question ?? '',
            options: options.length > 0 ? options : (poll.options ?? []),
            extra: poll
        }
    })
    data.medias = asArray(data.story_feed_media).map((item) => {
        const media = clone(asRecord(item))
        media.media_pk = numberValue(media.media_id)
        return media
    })
    const links: NormalizedRecord[] = []
    for (const sticker of asArray(data.story_link_stickers)) {
        const url = text(asRecord(asRecord(sticker).story_link).url)
        if (url) links.push({ webUri: url })
    }
    for (const cta of asArray(data.story_cta)) {
        for (const link of asArray(asRecord(cta).links)) links.push(clone(asRecord(link)))
    }
    data.links = links
    data.user = extractUserShort(data.user)
    data.sponsor_tags = asArray(data.sponsor_tags).map((tag) =>
        extractUserShort(asRecord(tag).sponsor)
    )
    if (!data.code) data.code = encodeShortcode(String(data.pk))
    if (!data.taken_at) data.taken_at = data.device_timestamp ?? data.taken_at_timestamp
    return data
}

export const extractStoryWeb = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    if (data.pk === undefined || data.pk === null) throw new Error('pk')
    const user = asRecord(data.user)
    if (user.pk === undefined && user.id === undefined) throw new Error('user.pk')
    for (const field of [
        'story_locations',
        'story_hashtags',
        'story_cta',
        'sponsor_tags',
        'story_feed_media',
        'story_link_stickers'
    ]) {
        if (data[field] === undefined || data[field] === null) data[field] = []
    }
    for (const item of asArray(data.story_feed_media)) {
        const media = asRecord(item)
        if (media.media_id !== undefined) continue
        if (media.media_code) media.media_id = String(decodeShortcode(String(media.media_code)))
        else if (media.id !== undefined) media.media_id = text(media.id).split('_')[0]
    }
    for (const item of asArray(data.story_locations)) {
        const location = asRecord(asRecord(item).location)
        if (location.pk !== undefined && location.name === undefined) location.name = ''
    }
    const versions = asArray(data.video_versions)
    if (
        versions.length > 0 &&
        versions.some((version) => {
            const record = asRecord(version)
            return record.height === undefined || record.width === undefined
        })
    ) {
        data.video_url =
            versions
                .map((version) => asRecord(version).url)
                .find((url): url is string => typeof url === 'string') ?? null
        delete data.video_versions
    }
    return extractStoryV1(data)
}

export const extractStoryArchiveDay = (input: unknown): NormalizedRecord => clone(asRecord(input))

export const extractStoryGql = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const resources = asArray(data.video_resources).filter(isPlainObject)
    if (resources.length > 0) data.video_url = bestByConfigArea(resources)?.src ?? null
    data.product_type = 'story'
    data.thumbnail_url = data.display_url
    data.mentions = []
    data.medias = []
    for (const item of asArray(data.tappable_objects)) {
        const object = asRecord(item)
        if (object.__typename === 'GraphTappableMention') {
            object.id = 1
            object.user = extractUserShort(object)
            data.mentions = [...asArray(data.mentions), object]
        }
        if (object.__typename === 'GraphTappableFeedMedia') {
            const media = asRecord(object.media)
            if (Object.keys(media).length > 0) {
                object.media_pk = numberValue(media.id)
                object.media_code = media.shortcode
            }
            data.medias = [...asArray(data.medias), object]
        }
    }
    data.locations = []
    data.hashtags = []
    data.stickers = []
    data.links = []
    const cta = data.story_cta_url
    if (Array.isArray(cta)) {
        if (cta.length > 0) data.links = [{ webUri: cta[0] }]
    } else if (cta) {
        data.links = [{ webUri: cta }]
    }
    data.user = extractUserShort(data.owner)
    data.pk = text(data.id)
    data.id = `${text(data.id)}_${text(asRecord(data.owner).id)}`
    data.code = encodeShortcode(String(data.pk))
    data.taken_at = data.taken_at_timestamp
    data.media_type = data.is_video ? 2 : 1
    data.sponsor_tags = asArray(asRecord(data.edge_media_to_sponsor_user).edges).map((edge) =>
        extractUserShort(asRecord(asRecord(edge).node).sponsor)
    )
    return data
}

export const extractHighlightV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(input))
    const id = text(data.id)
    data.pk = id.split(':')[1] ?? id
    if (isPlainObject(data.user)) data.user = extractUserShort(data.user)
    data.items = asArray(data.items).map((item) => extractStoryV1(item))
    return data
}

export const extractGuideV1 = (input: unknown): NormalizedRecord => {
    const data = clone(asRecord(asRecord(input).summary))
    data.cover_media = extractMediaV1(data.cover_media)
    return data
}
