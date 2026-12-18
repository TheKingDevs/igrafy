/**
 * Pure extractors: raw Instagram payloads in, normalized models out.
 *
 * Every extractor is tolerant of partial payloads — missing optional fields
 * become `null`, missing required fields become their zero value (`''`, `0`,
 * `false`, `[]`, epoch `Date`) and unknown fields stay reachable through the
 * model's `raw`. The only failures are missing essential ids, documented per
 * extractor: a user/media/story/comment without its pk (or a comment without
 * its author's pk) cannot be identified at all, so those throw `TypeError`.
 * Inputs are never mutated.
 */
import { asArray, asRecord, decodeShortcode, encodeShortcode } from '@shared/utils.js'
import type {
    IGAboutModel,
    IGAccountModel,
    IGBroadcastModel,
    IGCollectionModel,
    IGCommentModel,
    IGDirectMediaModel,
    IGDirectMessageModel,
    IGDirectResponseModel,
    IGDirectShortThreadModel,
    IGDirectThreadModel,
    IGGuideModel,
    IGHashtagModel,
    IGHighlightModel,
    IGLocationModel,
    IGMediaCommentsPreviewModel,
    IGMediaInlineCommentModel,
    IGMediaModel,
    IGMediaOembedModel,
    IGMediaXmaModel,
    IGReplyMessageModel,
    IGResourceModel,
    IGStoryArchiveDayModel,
    IGStoryModel,
    IGTrackModel,
    IGUserModel,
    IGUserShortModel,
    IGUsertagModel,
    IGViewerModel
} from '@domain/types/models.js'
import { MODEL_SCHEMA, type ModelFieldSpec } from './model-schema.js'

type Rec = Record<string, unknown>

/* ------------------------------------------------------------------ core */

const parseDate = (value: unknown): Date => {
    if (value instanceof Date) return value
    if (typeof value === 'number' && Number.isFinite(value)) {
        const magnitude = Math.abs(value)
        const ms =
            magnitude >= 1e18
                ? value / 1e6
                : magnitude >= 1e15
                  ? value / 1000
                  : magnitude >= 1e12
                    ? value
                    : value * 1000
        return new Date(ms)
    }
    if (typeof value === 'string' && value.trim().length > 0) {
        if (/^-?\d+(\.\d+)?$/.test(value.trim())) return parseDate(Number(value))
        const parsed = new Date(value)
        if (!Number.isNaN(parsed.getTime())) return parsed
    }
    return new Date(0)
}

const toNumber = (value: unknown): number => {
    const parsed = typeof value === 'number' ? value : Number(value)
    return Number.isFinite(parsed) ? parsed : 0
}

const toBoolean = (value: unknown): boolean => {
    if (value === true || value === 1) return true
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase()
        return normalized === '1' || normalized === 'true' || normalized === 'yes'
    }
    return false
}

const toText = (value: unknown): string =>
    typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)

const zeroValue = (spec: ModelFieldSpec): unknown => {
    const [, , kind, optional, hasDefault, fallback] = spec
    if (hasDefault) {
        if (Array.isArray(fallback)) return [...fallback]
        if (fallback !== null && typeof fallback === 'object') return { ...(fallback as Rec) }
        return fallback
    }
    if (optional) return null
    const [baseKind, model] = kind.split(':')
    switch (baseKind) {
        case 'string':
        case 'stringOrNumber':
            return ''
        case 'number':
            return 0
        case 'boolean':
            return false
        case 'date':
            return new Date(0)
        case 'record':
            return {}
        case 'model':
        case 'modelOrRecord':
            return normalize(model as string, {})
        case 'modelMap':
            return {}
        default:
            return []
    }
}

const coerce = (spec: ModelFieldSpec, value: unknown): unknown => {
    if (value === null || value === undefined) return zeroValue(spec)
    const [baseKind, model] = spec[2].split(':')
    switch (baseKind) {
        case 'string':
            return toText(value)
        case 'stringOrNumber':
            return typeof value === 'number' ? value : toText(value)
        case 'number':
            return toNumber(value)
        case 'boolean':
            return toBoolean(value)
        case 'date':
            return parseDate(value)
        case 'record':
            return asRecord(value)
        case 'model':
        case 'modelOrRecord':
            return normalize(model as string, value)
        case 'modelMap': {
            const result: Rec = {}
            for (const [key, entry] of Object.entries(asRecord(value))) {
                result[key] = normalize(model as string, entry)
            }
            return result
        }
        case 'modelArray':
            return asArray(value).map((entry) => normalize(model as string, entry))
        case 'recordArray':
            return asArray(value).map((entry) => asRecord(entry))
        case 'strArray':
            return asArray(value).map((entry) => toText(entry))
        case 'intArray':
        case 'floatArray':
            return asArray(value).map((entry) => toNumber(entry))
        default:
            return asArray(value)
    }
}

/** Normalize a raw (snake_case) or already-normalized (camelCase) record. */
const normalize = <T>(model: string, data: unknown): T => {
    const record = asRecord(data)
    const result: Rec = {}
    for (const spec of MODEL_SCHEMA[model] ?? []) {
        const [key, prop] = spec
        let value = record[key] ?? record[prop]
        if (value === undefined && key === 'pk') value = record.id
        if (value === undefined && key === 'id') value = record.pk
        result[prop] = coerce(spec, value)
    }
    const existingRaw = asRecord(record.raw)
    result.raw = Object.keys(existingRaw).length > 0 ? existingRaw : record
    return result as T
}

const requireId = (value: unknown, label: string): string => {
    if (value === null || value === undefined || value === '') {
        throw new TypeError(`${label} payload is missing its essential id (pk/id)`)
    }
    return String(value)
}

const bestUrl = (candidates: unknown, urlKey = 'url'): string | null => {
    const entries = asArray(candidates)
        .map((entry) => asRecord(entry))
        .filter((entry) => typeof entry[urlKey] === 'string' && entry[urlKey] !== '')
    if (entries.length === 0) return null
    const area = (entry: Rec): number =>
        toNumber(entry.width ?? entry.config_width) * toNumber(entry.height ?? entry.config_height)
    entries.sort((a, b) => area(b) - area(a))
    return entries[0]?.[urlKey] as string
}

const imageThumbnail = (data: Rec): string | null =>
    bestUrl(asRecord(data.image_versions2).candidates)

const nested = (data: Rec, ...path: Array<string | number>): unknown => {
    let current: unknown = data
    for (const step of path) {
        if (typeof step === 'number') current = asArray(current)[step]
        else current = asRecord(current)[step]
        if (current === undefined || current === null) return undefined
    }
    return current
}

const edgeNodes = (data: Rec, key: string): Rec[] =>
    asArray(asRecord(data[key]).edges).map((edge) => asRecord(asRecord(edge).node))

/* ------------------------------------------------------------------ user */

/** Extract a short user. Throws when the user has no pk/id. */
export const extractUserShort = (data: unknown): IGUserShortModel => {
    const record = { ...asRecord(data) }
    record.pk = requireId(record.pk ?? record.id, 'User')
    if (record.latest_reel_media === undefined && record['1llatest_reel_media'] !== undefined) {
        record.latest_reel_media = record['1llatest_reel_media']
    }
    const friendship = asRecord(record.friendship_status)
    if (record.friendship_status !== null && typeof record.friendship_status === 'object') {
        record.friendship_status = {
            user_id: String(record.pk),
            following: false,
            incoming_request: false,
            is_bestie: false,
            is_feed_favorite: false,
            is_private: false,
            is_restricted: false,
            outgoing_request: false,
            ...friendship
        }
    }
    return normalize<IGUserShortModel>('UserShort', record)
}

/** Extract a story viewer (`{ user, has_liked, ... }`). Throws without a user pk. */
export const extractViewer = (data: unknown): IGViewerModel => {
    const record = asRecord(data)
    const user = { ...asRecord(record.user ?? record) }
    user.pk = requireId(user.pk ?? user.id, 'Viewer')
    return normalize<IGViewerModel>('Viewer', { ...user, ...record, user: undefined })
}

/** Extract pinned broadcast channels from a user payload. */
export const extractBroadcastChannel = (data: unknown): readonly IGBroadcastModel[] => {
    const channels = asArray(asRecord(asRecord(data).pinned_channels_info).pinned_channels_list)
    return channels.map((channel) => normalize<IGBroadcastModel>('Broadcast', channel))
}

/** Extract a full user from a private-API payload. */
export const extractUserV1 = (data: unknown): IGUserModel => {
    const record = { ...asRecord(data) }
    record.broadcast_channel = extractBroadcastChannel(record)
    record.external_url = record.external_url || null
    record.public_email = record.public_email || record.business_email
    record.contact_phone_number = record.contact_phone_number || record.business_phone_number
    const versions = asArray(record.hd_profile_pic_versions)
    const hd =
        versions.length > 0
            ? asRecord(versions[versions.length - 1])
            : asRecord(record.hd_profile_pic_url_info)
    record.profile_pic_url_hd = hd.url ?? record.profile_pic_url_hd
    return normalize<IGUserModel>('User', record)
}

/** Extract a full user from a GraphQL payload. */
export const extractUserGql = (data: unknown): IGUserModel => {
    const record = { ...asRecord(data) }
    record.broadcast_channel = extractBroadcastChannel(record)
    record.pk = record.pk ?? record.id
    record.media_count =
        nested(record, 'edge_owner_to_timeline_media', 'count') ?? record.media_count
    record.follower_count = nested(record, 'edge_followed_by', 'count') ?? record.follower_count
    record.following_count = nested(record, 'edge_follow', 'count') ?? record.following_count
    record.is_business = record.is_business ?? record.is_business_account
    record.public_email = record.public_email ?? record.business_email
    record.contact_phone_number = record.contact_phone_number ?? record.business_phone_number
    return normalize<IGUserModel>('User', record)
}

/** Extract the signed-in account payload. */
export const extractAccount = (data: unknown): IGAccountModel => {
    const record = { ...asRecord(data) }
    if (record.pk !== undefined && record.pk !== null) record.pk = String(record.pk)
    record.external_url = record.external_url || null
    return normalize<IGAccountModel>('Account', record)
}

/** Extract a user tag (`{ user, position: [x, y] }`). Throws without a user pk. */
export const extractUsertag = (data: unknown): IGUsertagModel => {
    const record = asRecord(data)
    const position = asArray(record.position)
    return normalize<IGUsertagModel>('Usertag', {
        user: extractUserShort(record.user),
        x: position[0] ?? record.x,
        y: position[1] ?? record.y,
        raw: record
    })
}

/* --------------------------------------------------------------- location */

/** Extract a location, unwrapping a `place.location` envelope. `null` when empty. */
export const extractLocation = (data: unknown): IGLocationModel | null => {
    let record = { ...asRecord(data) }
    if (Object.keys(record).length === 0) return null
    const placeLocation = asRecord(asRecord(record.place).location)
    if (Object.keys(placeLocation).length > 0) {
        record = {
            ...placeLocation,
            address_json: placeLocation.address_json ?? record.address_json
        }
    }
    record.pk = record.pk ?? record.id ?? record.location_id
    const external = record.external_id ?? record.facebook_places_id
    record.external_id =
        external === undefined || external === null || external === '' || external === 'None'
            ? null
            : toNumber(external)
    record.external_id_source = record.external_id_source ?? record.external_source
    record.address = record.address ?? record.location_address
    record.city = record.city ?? record.location_city
    record.zip = record.zip ?? record.location_zip
    if (typeof record.address_json === 'string' && record.address_json.length > 0) {
        try {
            const address = asRecord(JSON.parse(record.address_json) as unknown)
            if (Object.keys(address).length > 0) {
                record.address = address.street_address
                record.city = address.city_name
                record.zip = address.zip_code
            }
        } catch {
            // Keep the flat address fields when the JSON blob is malformed.
        }
    }
    return normalize<IGLocationModel>('Location', record)
}

/* ------------------------------------------------------------------ media */

const extractUsertags = (value: unknown): IGUsertagModel[] => {
    const tags = asArray(asRecord(value).in).map((tag) => extractUsertag(tag))
    return tags.sort((a, b) => a.user.pk.localeCompare(b.user.pk))
}

const extractSponsorTags = (value: unknown): IGUserShortModel[] =>
    asArray(value).map((tag) => {
        const record = asRecord(tag)
        return extractUserShort(record.sponsor ?? record)
    })

/** Extract a carousel child / album resource from a private-API payload. */
export const extractResourceV1 = (data: unknown): IGResourceModel => {
    const record = { ...asRecord(data) }
    record.video_url = bestUrl(record.video_versions) ?? record.video_url
    record.thumbnail_url = imageThumbnail(record) ?? record.thumbnail_url
    record.usertags = extractUsertags(record.usertags)
    return normalize<IGResourceModel>('Resource', record)
}

const GQL_MEDIA_TYPES: Readonly<Record<string, number>> = {
    GraphImage: 1,
    GraphVideo: 2,
    GraphSidecar: 8,
    StoryVideo: 2,
    XDTGraphImage: 1,
    XDTGraphVideo: 2,
    XDTGraphSidecar: 8
}

/** Extract a carousel child from a GraphQL sidecar node. */
export const extractResourceGql = (data: unknown): IGResourceModel => {
    const record = { ...asRecord(data) }
    record.media_type = GQL_MEDIA_TYPES[toText(record.__typename)] ?? record.media_type ?? 0
    record.pk = record.pk ?? record.id
    record.thumbnail_url = record.thumbnail_url ?? record.display_url
    record.usertags = edgeNodes(record, 'edge_media_to_tagged_user').map((node) =>
        extractUsertag(node)
    )
    return normalize<IGResourceModel>('Resource', record)
}

/**
 * Extract media from a private-API payload: best video/thumbnail URLs,
 * caption text, location, author, tags and carousel resources.
 * Throws when the author has no pk/id.
 */
export const extractMediaV1 = (data: unknown): IGMediaModel => {
    const record = { ...asRecord(data) }
    if (record.crosspost === undefined || record.crosspost === null) record.crosspost = []
    record.video_url = bestUrl(record.video_versions) ?? record.video_url
    if (toNumber(record.media_type) === 2 && !record.product_type) record.product_type = 'feed'
    const thumbnail = imageThumbnail(record)
    if (thumbnail) record.thumbnail_url = thumbnail
    const imageVersions = asRecord(record.image_versions2)
    const scrubber = asRecord(imageVersions.scrubber_spritesheet_info_candidates)
    const scrubberDefault = asRecord(scrubber.default)
    if (Object.keys(scrubberDefault).length > 0 && !scrubberDefault.sprite_urls) {
        const cleaned = { ...imageVersions }
        delete cleaned.scrubber_spritesheet_info_candidates
        record.image_versions2 = cleaned
    }
    if (toNumber(record.media_type) === 8) {
        record.thumbnail_url = null
        record.video_url = null
    }
    record.location = record.location ? extractLocation(record.location) : null
    record.user = extractUserShort(record.user)
    record.usertags = extractUsertags(record.usertags)
    record.like_count = record.like_count ?? 0
    record.has_liked = record.has_liked ?? false
    record.sponsor_tags = extractSponsorTags(record.sponsor_tags)
    record.view_count = record.view_count ?? record.video_view_count ?? 0
    record.play_count = record.play_count ?? record.video_play_count ?? 0
    record.coauthor_producers = asArray(record.coauthor_producers).map((user) =>
        extractUserShort(user)
    )
    record.caption_text = asRecord(record.caption).text ?? record.caption_text ?? ''
    record.resources = asArray(record.carousel_media).map((child) => extractResourceV1(child))
    return normalize<IGMediaModel>('Media', record)
}

/** Extract an XMA media share. `null` when it carries no target URL. */
export const extractMediaV1Xma = (data: unknown): IGMediaXmaModel | null => {
    const record = { ...asRecord(data) }
    if (!record.target_url && !record.video_url) return null
    record.video_url = record.target_url ?? record.video_url
    record.title = record.title ?? record.title_text ?? ''
    return normalize<IGMediaXmaModel>('MediaXma', record)
}

/** Extract one inline (preview/hoisted) GraphQL comment, with its replies. */
export const extractMediaInlineCommentGql = (
    data: unknown,
    repliedToCommentId?: string | number | null
): IGMediaInlineCommentModel => {
    const record = { ...asRecord(data) }
    record.pk = String(record.pk ?? record.id ?? '')
    record.user = extractUserShort(record.owner ?? record.user)
    record.created_at_utc = record.created_at_utc ?? record.created_at
    record.has_liked = record.has_liked ?? record.viewer_has_liked
    record.like_count = record.like_count ?? nested(record, 'edge_liked_by', 'count')
    if (repliedToCommentId !== undefined && repliedToCommentId !== null) {
        record.replied_to_comment_id = String(repliedToCommentId)
    }
    const threaded = asRecord(record.edge_threaded_comments)
    record.replies_count = threaded.count ?? record.replies_count ?? 0
    record.replies = edgeNodes(record, 'edge_threaded_comments').map((node) =>
        extractMediaInlineCommentGql(node, record.pk as string)
    )
    return normalize<IGMediaInlineCommentModel>('MediaInlineComment', record)
}

/** Extract the comments preview block of a GraphQL media. `null` when absent. */
export const extractMediaCommentsPreviewGql = (
    data: unknown
): IGMediaCommentsPreviewModel | null => {
    const record = asRecord(data)
    if (Object.keys(record).length === 0) return null
    const pageInfo = asRecord(record.page_info)
    return normalize<IGMediaCommentsPreviewModel>('MediaCommentsPreview', {
        count: record.count ?? 0,
        has_next_page: pageInfo.has_next_page ?? false,
        end_cursor: pageInfo.end_cursor ?? null,
        comments: asArray(record.edges).map((edge) =>
            extractMediaInlineCommentGql(asRecord(edge).node)
        ),
        raw: record
    })
}

/**
 * Extract media from a GraphQL payload (owner, edges, sidecar children).
 * Throws when the owner has no pk/id.
 */
export const extractMediaGql = (data: unknown): IGMediaModel => {
    const record = { ...asRecord(data) }
    const user = extractUserShort(record.owner ?? record.user)
    record.media_type = GQL_MEDIA_TYPES[toText(record.__typename)] ?? record.media_type ?? 0
    if (toNumber(record.media_type) === 2 && !record.product_type) record.product_type = 'feed'
    const resources = asArray(record.display_resources ?? record.thumbnail_resources)
    record.thumbnail_url = bestUrl(resources, 'src') ?? record.thumbnail_src ?? record.thumbnail_url
    if (toNumber(record.media_type) === 8) {
        record.thumbnail_url = null
        record.video_url = null
    }
    const mediaId = record.pk ?? record.id
    record.pk = mediaId
    record.id =
        typeof record.id === 'string' && record.id.includes('_')
            ? record.id
            : `${toText(mediaId)}_${user.pk}`
    record.code = record.code ?? record.shortcode
    record.taken_at = record.taken_at ?? record.taken_at_timestamp
    record.location = record.location ? extractLocation(record.location) : null
    record.user = user
    record.view_count = record.view_count ?? record.video_view_count ?? 0
    record.play_count = record.play_count ?? record.video_play_count
    record.comment_count = record.comment_count ?? nested(record, 'edge_media_to_comment', 'count')
    record.like_count = record.like_count ?? nested(record, 'edge_media_preview_like', 'count')
    record.caption_text =
        record.caption_text ??
        nested(record, 'edge_media_to_caption', 'edges', 0, 'node', 'text') ??
        ''
    record.usertags = edgeNodes(record, 'edge_media_to_tagged_user')
        .map((node) => extractUsertag(node))
        .sort((a, b) => a.user.pk.localeCompare(b.user.pk))
    record.resources = edgeNodes(record, 'edge_sidecar_to_children').map((node) =>
        extractResourceGql(node)
    )
    record.sponsor_tags = edgeNodes(record, 'edge_media_to_sponsor_user').map((node) =>
        extractUserShort(node.sponsor ?? node)
    )
    record.comments_preview = extractMediaCommentsPreviewGql(
        record.edge_media_to_parent_comment ?? record.edge_media_preview_comment
    )
    record.hoisted_comments = edgeNodes(record, 'edge_media_to_hoisted_comment').map((node) =>
        extractMediaInlineCommentGql(node)
    )
    return normalize<IGMediaModel>('Media', record)
}

/** Extract a comment from a private-API payload. */
export const extractComment = (data: unknown): IGCommentModel => {
    const record = { ...asRecord(data) }
    record.has_liked = record.has_liked ?? record.has_liked_comment
    record.like_count = record.like_count ?? record.comment_like_count
    if (record.user) record.user = extractUserShort(record.user)
    return normalize<IGCommentModel>('Comment', record)
}

/**
 * Extract a comment from a public GraphQL payload.
 * Throws when the comment or its author has no pk/id.
 */
export const extractCommentGql = (data: unknown): IGCommentModel => {
    const record = { ...asRecord(data) }
    record.pk = requireId(record.pk ?? record.id, 'Comment')
    const author = asRecord(record.user ?? record.owner)
    requireId(author.pk ?? author.id, 'Comment author')
    record.user = extractUserShort(author)
    record.created_at_utc = record.created_at_utc ?? record.created_at
    record.has_liked = record.has_liked ?? record.has_liked_comment ?? record.viewer_has_liked
    record.like_count =
        record.like_count ?? record.comment_like_count ?? nested(record, 'edge_liked_by', 'count')
    if (record.replied_to_comment_id === undefined && record.parent_comment_id != null) {
        record.replied_to_comment_id = String(record.parent_comment_id)
    }
    record.content_type = record.content_type ?? 'comment'
    record.status = record.status ?? 'Active'
    return normalize<IGCommentModel>('Comment', record)
}

/** Extract a saved-media collection (`collection_*` keys are unprefixed). */
export const extractCollection = (data: unknown): IGCollectionModel => {
    const record: Rec = {}
    for (const [key, value] of Object.entries(asRecord(data))) {
        record[key.startsWith('collection_') ? key.slice('collection_'.length) : key] = value
    }
    return normalize<IGCollectionModel>('Collection', record)
}

/** Extract an oEmbed media summary. */
export const extractMediaOembed = (data: unknown): IGMediaOembedModel =>
    normalize<IGMediaOembedModel>('MediaOembed', data)

/** Extract a hashtag from a GraphQL payload. */
export const extractHashtagGql = (data: unknown): IGHashtagModel => {
    const record = { ...asRecord(data) }
    record.media_count = record.media_count ?? nested(record, 'edge_hashtag_to_media', 'count')
    record.profile_pic_url = record.profile_pic_url || null
    return normalize<IGHashtagModel>('Hashtag', record)
}

/** Extract a hashtag from a private-API payload. */
export const extractHashtagV1 = (data: unknown): IGHashtagModel => {
    const record = { ...asRecord(data) }
    record.profile_pic_url = record.profile_pic_url || null
    return normalize<IGHashtagModel>('Hashtag', record)
}

/* ----------------------------------------------------------------- direct */

/** Extract media attached to a Direct message. */
export const extractDirectMedia = (data: unknown): IGDirectMediaModel => {
    const record = { ...asRecord(data) }
    record.video_url = bestUrl(record.video_versions) ?? record.video_url
    record.thumbnail_url = imageThumbnail(record) ?? record.thumbnail_url
    if (record.user) record.user = extractUserShort(record.user)
    if (record.audio) record.audio_url = asRecord(record.audio).audio_src ?? record.audio_url
    return normalize<IGDirectMediaModel>('DirectMedia', record)
}

const preserveRawXma = (record: Rec): void => {
    const rawXma: Rec = {}
    for (const key of [
        'xma_clip',
        'xma_media_share',
        'xma_story_share',
        'xma_profile',
        'generic_xma'
    ]) {
        if (record[key]) rawXma[key] = record[key]
    }
    if (Object.keys(rawXma).length > 0) record.raw_xma = rawXma
}

const mediaShareWithCode = (value: unknown): IGMediaModel => {
    const share = { ...asRecord(value) }
    if (!share.code) {
        const pk = toText(share.pk ?? share.id).split('_')[0] ?? ''
        if (/^\d+$/.test(pk)) share.code = encodeShortcode(pk)
    }
    return extractMediaV1(share)
}

/** Shared Direct item normalization for messages and quoted replies. */
const prepareDirectItem = (data: unknown): Rec => {
    const record = { ...asRecord(data) }
    record.id = record.id ?? record.item_id
    preserveRawXma(record)
    if (record.media_share) record.media_share = mediaShareWithCode(record.media_share)
    if (record.media) record.media = extractDirectMedia(record.media)
    const voiceMedia = asRecord(record.voice_media)
    if (voiceMedia.media && !record.media) record.media = extractDirectMedia(voiceMedia.media)
    let clip = asRecord(record.clip)
    if (Object.keys(clip).length > 0) {
        if (asRecord(clip.clip).pk !== undefined || asRecord(clip.clip).id !== undefined) {
            clip = asRecord(clip.clip)
        }
        record.clip = mediaShareWithCode(clip)
    }
    const xmaClip = asArray(record.xma_clip)
    if (xmaClip.length > 0) {
        const share = extractMediaV1Xma(xmaClip[0])
        if (share) record.xma_share = share
    }
    if (!record.xma_share) {
        const xmaMediaShare = asArray(record.xma_media_share)
        if (xmaMediaShare.length > 0) {
            const share = extractMediaV1Xma(xmaMediaShare[0])
            if (share) record.xma_share = share
        }
    }
    const genericXma = asArray(record.generic_xma)
    if (genericXma.length > 0) {
        record.generic_xma = genericXma
            .map((item) => extractMediaV1Xma(item))
            .filter((item): item is IGMediaXmaModel => item !== null)
    }
    if (record.user_id !== undefined && record.user_id !== null) {
        record.user_id = String(record.user_id)
    }
    return record
}

/** Extract a quoted (replied-to) Direct message. */
export const extractReplyMessage = (data: unknown): IGReplyMessageModel =>
    normalize<IGReplyMessageModel>('ReplyMessage', prepareDirectItem(data))

/** Extract a Direct message item, including its quoted reply and shares. */
export const extractDirectMessage = (data: unknown): IGDirectMessageModel => {
    const record = prepareDirectItem(data)
    if (record.replied_to_message) record.reply = extractReplyMessage(record.replied_to_message)
    record.client_context = record.client_context ?? ''
    return normalize<IGDirectMessageModel>('DirectMessage', record)
}

/** Extract a full Direct thread with its messages and participants. */
export const extractDirectThread = (data: unknown): IGDirectThreadModel => {
    const record = { ...asRecord(data) }
    record.pk = record.pk ?? record.thread_v2_id
    record.id = record.id ?? record.thread_id
    record.messages = asArray(record.items ?? record.messages).map((item) =>
        extractDirectMessage({ ...asRecord(item), thread_id: record.id })
    )
    record.users = asArray(record.users).map((user) => extractUserShort(user))
    record.inviter = record.inviter ? extractUserShort(record.inviter) : null
    record.left_users = asArray(record.left_users).map((user) => extractUserShort(user))
    record.is_close_friend_thread = record.is_close_friend_thread ?? false
    return normalize<IGDirectThreadModel>('DirectThread', record)
}

/** Extract a short Direct thread summary. */
export const extractDirectShortThread = (data: unknown): IGDirectShortThreadModel => {
    const record = { ...asRecord(data) }
    record.id = record.id ?? record.thread_id
    record.users = asArray(record.users).map((user) => extractUserShort(user))
    return normalize<IGDirectShortThreadModel>('DirectShortThread', record)
}

/** Extract a Direct inbox response summary. */
export const extractDirectResponse = (data: unknown): IGDirectResponseModel =>
    normalize<IGDirectResponseModel>('DirectResponse', data)

/* ------------------------------------------------------------------ story */

const storyLinks = (record: Rec): unknown[] => {
    const links: unknown[] = []
    for (const sticker of asArray(record.story_link_stickers)) {
        const url = asRecord(asRecord(sticker).story_link).url
        if (url) links.push({ webUri: url })
    }
    for (const cta of asArray(record.story_cta)) {
        for (const link of asArray(asRecord(cta).links)) links.push(link)
    }
    return links
}

const storyPolls = (record: Rec): unknown[] =>
    asArray(record.story_polls).map((entry) => {
        const poll = asRecord(entry)
        const sticker = asRecord(poll.poll_sticker ?? poll)
        const options = asArray(sticker.tallies)
            .map((tally) => asRecord(tally).text)
            .filter((text) => text !== undefined && text !== null)
        return {
            id: sticker.poll_id ?? sticker.id,
            type: poll.type ?? sticker.type ?? 'poll',
            x: poll.x ?? sticker.x ?? 0.5,
            y: poll.y ?? sticker.y ?? 0.5,
            z: poll.z ?? sticker.z ?? 0,
            width: poll.width ?? sticker.width ?? 0,
            height: poll.height ?? sticker.height ?? 0,
            rotation: poll.rotation ?? sticker.rotation ?? 0,
            is_multi_option: sticker.is_multi_option ?? sticker.is_multi_option_poll ?? true,
            is_shared_result: sticker.is_shared_result ?? false,
            viewer_can_vote: sticker.viewer_can_vote ?? true,
            finished: sticker.finished ?? false,
            color: sticker.color ?? 'black',
            poll_type: sticker.poll_type ?? '',
            question: sticker.question ?? '',
            options: options.length > 0 ? options : (sticker.options ?? []),
            extra: sticker
        }
    })

/**
 * Extract a story item from a private-API payload.
 * Throws when the story or its author has no pk/id.
 */
export const extractStoryV1 = (data: unknown): IGStoryModel => {
    const record = { ...asRecord(data) }
    record.pk = requireId(record.pk ?? record.id, 'Story')
    record.video_url = bestUrl(record.video_versions) ?? record.video_url
    if (toNumber(record.media_type) === 2 && !record.product_type) record.product_type = 'story'
    record.thumbnail_url = imageThumbnail(record) ?? record.thumbnail_url
    record.mentions = asArray(record.reel_mentions ?? record.mentions)
    record.locations = asArray(record.story_locations ?? record.locations)
    record.hashtags = asArray(record.story_hashtags ?? record.hashtags)
    record.stickers = asArray(record.story_link_stickers ?? record.stickers)
    record.polls = storyPolls(record)
    record.medias = asArray(record.story_feed_media ?? record.medias).map((entry) => {
        const feed = { ...asRecord(entry) }
        feed.media_pk = feed.media_pk ?? feed.media_id
        return feed
    })
    record.links = storyLinks(record)
    record.user = extractUserShort(record.user)
    record.sponsor_tags = extractSponsorTags(record.sponsor_tags)
    if (!record.code && /^\d+$/.test(record.pk as string)) {
        record.code = encodeShortcode(record.pk as string)
    }
    record.taken_at = record.taken_at ?? record.device_timestamp ?? record.taken_at_timestamp
    return normalize<IGStoryModel>('Story', record)
}

/**
 * Extract a story item from a web payload, filling the fields the web
 * surface omits. Throws when the story or its author has no pk/id.
 */
export const extractStoryWeb = (data: unknown): IGStoryModel => {
    const record = { ...asRecord(data) }
    requireId(record.pk ?? record.id, 'Story')
    const author = asRecord(record.user)
    requireId(author.pk ?? author.id, 'Story author')
    for (const field of [
        'story_locations',
        'story_hashtags',
        'story_cta',
        'sponsor_tags',
        'story_feed_media',
        'story_link_stickers'
    ]) {
        if (!Array.isArray(record[field])) record[field] = []
    }
    record.story_feed_media = asArray(record.story_feed_media).map((entry) => {
        const feed = { ...asRecord(entry) }
        if (feed.media_id === undefined || feed.media_id === null) {
            if (typeof feed.media_code === 'string' && feed.media_code.length > 0) {
                try {
                    feed.media_id = decodeShortcode(feed.media_code).toString()
                } catch {
                    feed.media_id = undefined
                }
            } else if (feed.id !== undefined && feed.id !== null) {
                feed.media_id = String(feed.id).split('_')[0]
            }
        }
        return feed
    })
    record.story_locations = asArray(record.story_locations).map((entry) => {
        const sticker = { ...asRecord(entry) }
        const location = asRecord(sticker.location)
        if (location.pk !== undefined && location.name === undefined) {
            sticker.location = { ...location, name: '' }
        }
        return sticker
    })
    return extractStoryV1(record)
}

/**
 * Extract a story item from a GraphQL payload.
 * Throws when the story or its owner has no pk/id.
 */
export const extractStoryGql = (data: unknown): IGStoryModel => {
    const record = { ...asRecord(data) }
    const owner = asRecord(record.owner ?? record.user)
    requireId(owner.pk ?? owner.id, 'Story author')
    const storyId = requireId(record.pk ?? record.id, 'Story')
    record.video_url = bestUrl(record.video_resources, 'src') ?? record.video_url
    record.product_type = 'story'
    record.thumbnail_url = record.display_url ?? record.thumbnail_url
    const mentions: unknown[] = []
    const medias: unknown[] = []
    for (const entry of asArray(record.tappable_objects)) {
        const item = { ...asRecord(entry) }
        if (item.__typename === 'GraphTappableMention') {
            mentions.push({ ...item, user: extractUserShort(item) })
        } else if (item.__typename === 'GraphTappableFeedMedia') {
            const media = asRecord(item.media)
            if (Object.keys(media).length > 0) {
                item.media_pk = media.id
                item.media_code = media.shortcode
            }
            medias.push(item)
        }
    }
    record.mentions = mentions
    record.medias = medias
    record.locations = []
    record.hashtags = []
    record.stickers = []
    const ctaUrl = Array.isArray(record.story_cta_url)
        ? record.story_cta_url[0]
        : record.story_cta_url
    record.links = ctaUrl ? [{ webUri: ctaUrl }] : []
    record.polls = []
    record.user = extractUserShort(owner)
    record.pk = storyId
    record.id = `${storyId}_${toText(owner.pk ?? owner.id)}`
    if (/^\d+$/.test(storyId)) record.code = encodeShortcode(storyId)
    record.taken_at = record.taken_at ?? record.taken_at_timestamp
    record.media_type = record.media_type ?? (record.is_video ? 2 : 1)
    record.sponsor_tags = edgeNodes(record, 'edge_media_to_sponsor_user').map((node) =>
        extractUserShort(node.sponsor ?? node)
    )
    return normalize<IGStoryModel>('Story', record)
}

/** Extract one day of the story archive. */
export const extractStoryArchiveDay = (data: unknown): IGStoryArchiveDayModel =>
    normalize<IGStoryArchiveDayModel>('StoryArchiveDay', data)

/** Extract a story highlight with its items. */
export const extractHighlightV1 = (data: unknown): IGHighlightModel => {
    const record = { ...asRecord(data) }
    if (record.pk === undefined && typeof record.id === 'string') {
        record.pk = record.id.includes(':') ? record.id.split(':')[1] : record.id
    }
    if (record.user) record.user = extractUserShort(record.user)
    record.items = asArray(record.items).map((item) => {
        const story = { ...asRecord(item) }
        if (!story.user && record.user) story.user = record.user
        return extractStoryV1(story)
    })
    record.created_at = record.created_at ?? record.latest_reel_media
    return normalize<IGHighlightModel>('Highlight', record)
}

/* ------------------------------------------------------------ guide/track */

/** Extract a guide from its summary envelope. */
export const extractGuideV1 = (data: unknown): IGGuideModel => {
    const record = asRecord(data)
    const item = { ...asRecord(record.summary ?? record) }
    item.cover_media = item.cover_media
        ? extractMediaV1(item.cover_media)
        : normalize<IGMediaModel>('Media', {})
    return normalize<IGGuideModel>('Guide', item)
}

/** Extract a music track, deriving its stream URI from the DASH manifest. */
export const extractTrack = (data: unknown): IGTrackModel => {
    const record = { ...asRecord(data) }
    record.cover_artwork_uri = record.cover_artwork_uri || null
    record.cover_artwork_thumbnail_uri = record.cover_artwork_thumbnail_uri || null
    const manifest = typeof record.dash_manifest === 'string' ? record.dash_manifest : ''
    const baseUrlStart = manifest.indexOf('<BaseURL>')
    const baseUrlEnd = baseUrlStart >= 0 ? manifest.indexOf('</BaseURL>', baseUrlStart + 9) : -1
    const baseUrl =
        baseUrlStart >= 0 && baseUrlEnd > baseUrlStart + 9
            ? manifest.slice(baseUrlStart + 9, baseUrlEnd)
            : ''
    record.uri = baseUrl
        ? baseUrl.replace(/&(amp|lt|gt);/g, (_entity, name: string) =>
              name === 'amp' ? '&' : name === 'lt' ? '<' : '>'
          )
        : (record.uri ?? null)
    record.territory_validity_periods = record.territory_validity_periods ?? {}
    return normalize<IGTrackModel>('Track', record)
}

/* ------------------------------------------------------------------ about */

const aboutFromLispy = (source: string): Rec => {
    const params: Rec = {}
    const country = source.split('"')[1]
    if (country) params.country = country
    const parts = source.split('space_evenly')[1]?.split('stretch') ?? []
    const username = parts[1]?.split('center')[1]?.split(": '")[1]?.split("',")[0]
    if (username) params.username = username
    const date = parts[4]?.split('&')[1]?.split("'")[2]
    if (date) params.date = date
    return params
}

/**
 * Extract "about this account" info from its layout payload. A payload that
 * already carries the flat fields (`username`, `country`, ...) is accepted
 * as-is; unrecognized payloads yield the empty model instead of throwing.
 */
export const extractAboutV1 = (data: unknown): IGAboutModel => {
    const record = asRecord(data)
    const layoutData = nested(record, 'layout', 'bloks_payload', 'data', 0, 'data')
    const layout = asRecord(layoutData)
    if (typeof layout.initial_lispy === 'string') {
        return normalize<IGAboutModel>('About', {
            ...aboutFromLispy(layout.initial_lispy),
            raw: record
        })
    }
    const params: Rec = { ...record }
    if (layout.initial !== undefined) params.country = layout.initial
    const dumps = JSON.stringify(record)
    if (params.is_verified === undefined) params.is_verified = dumps.includes('"Verified"')
    const segments = dumps.split('")":')
    let dateNext = false
    segments.forEach((segment, index) => {
        const value = segment.trim().split(',')[0]?.slice(1, -1)
        if (segment.includes('"bold"}') && value && params.username === undefined) {
            params.username = value
        }
        if (dateNext && value && params.date === undefined) params.date = value
        if (segment.includes('Former usernames')) {
            const former = segments[index + 2]?.trim().split(',')[0]?.slice(1, -1)
            if (former && params.former_usernames === undefined) params.former_usernames = former
        }
        dateNext = segment.includes('"Date joined"')
    })
    return normalize<IGAboutModel>('About', { ...params, raw: record })
}
