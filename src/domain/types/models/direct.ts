/**
 * Normalized payload models (direct). Field names are camelCase; URLs and
 * file paths are plain strings and timestamps are `Date` values.
 */
import type { IGMediaModel, IGMediaXmaModel } from './media.js'
import type { IGFriendshipStatusModel, IGUserShortModel } from './user.js'

/** Normalized DirectMedia payload. */
export interface IGDirectMediaModel {
    readonly id: string
    readonly mediaType: number
    readonly user?: IGUserShortModel | null
    readonly thumbnailUrl?: string | null
    readonly videoUrl?: string | null
    readonly audioUrl?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MessageReaction payload. */
export interface IGMessageReactionModel {
    readonly timestamp: Date
    readonly clientContext?: string | null
    readonly senderId: number
    readonly emoji: string
    readonly superReactType: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MessageReactions payload. */
export interface IGMessageReactionsModel {
    readonly likes: readonly Readonly<Record<string, unknown>>[]
    readonly likesCount?: number | null
    readonly emojis: readonly IGMessageReactionModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized LinkContext payload. */
export interface IGLinkContextModel {
    readonly linkUrl: string
    readonly linkTitle?: string | null
    readonly linkSummary?: string | null
    readonly linkImageUrl?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MessageLink payload. */
export interface IGMessageLinkModel {
    readonly text: string
    readonly linkContext: IGLinkContextModel
    readonly clientContext?: string | null
    readonly mutationToken?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DisappearingMessagesSeenState payload. */
export interface IGDisappearingMessagesSeenStateModel {
    readonly itemId: string
    readonly timestamp: Date
    readonly createdAt: Date
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized LastSeenInfo payload. */
export interface IGLastSeenInfoModel {
    readonly itemId: string
    readonly timestamp: Date
    readonly createdAt: Date
    readonly shhSeenState: Readonly<Record<string, unknown>>
    readonly disappearingMessagesSeenState?: IGDisappearingMessagesSeenStateModel | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized FallbackUrl payload. */
export interface IGFallbackUrlModel {
    readonly url: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DirectMessageImageCandidate payload. */
export interface IGDirectMessageImageCandidateModel {
    readonly width: number
    readonly height: number
    readonly url: string
    readonly scansProfile?: string | null
    readonly fallback?: IGFallbackUrlModel | null
    readonly urlExpirationTimestampUs?: Date | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DirectMessageImageVersions payload. */
export interface IGDirectMessageImageVersionsModel {
    readonly candidates: readonly IGDirectMessageImageCandidateModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized VideoVersion payload. */
export interface IGVideoVersionModel {
    readonly id?: string | null
    readonly type?: number | null
    readonly width: number
    readonly height: number
    readonly url: string
    readonly fallback?: IGFallbackUrlModel | null
    readonly urlExpirationTimestampUs?: Date | null
    readonly bandwidth?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized VisualMediaUser payload. */
export interface IGVisualMediaUserModel {
    readonly id: string
    readonly strongId?: string | null
    readonly pk: number
    readonly pkId: string
    readonly fullName: string
    readonly username: string
    readonly accountType?: number | null
    readonly shortName?: string | null
    readonly profilePicUrl: string
    readonly isVerified: boolean
    readonly interopMessagingUserFbid?: number | null
    readonly fbidV2?: number | null
    readonly hasIgProfile: boolean
    readonly interopUserType?: number | null
    readonly isUsingUnifiedInboxForDirect: boolean
    readonly isPrivate: boolean
    readonly isCreatorAgentEnabled: boolean
    readonly isCreatorAutomatedResponseEnabled: boolean
    readonly friendshipStatus?: IGFriendshipStatusModel | null
    readonly isSharedAccount: boolean
    readonly isSharedAccountWithMessagingAccess: boolean
    readonly aiAgentBannerType?: string | null
    readonly isEligibleForAiBotGroupChats: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ExpiringMediaActionSummary payload. */
export interface IGExpiringMediaActionSummaryModel {
    readonly type: string
    readonly timestamp: Date
    readonly count: number
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized VisualMediaContent payload. */
export interface IGVisualMediaContentModel {
    readonly mediaType: number
    readonly id?: string | null
    readonly mediaId?: number | null
    readonly imageVersions2?: IGDirectMessageImageVersionsModel | null
    readonly videoVersions?: readonly IGVideoVersionModel[] | null
    readonly originalWidth?: number | null
    readonly originalHeight?: number | null
    readonly user?: IGVisualMediaUserModel | null
    readonly organicTrackingToken?: string | null
    readonly videoDuration?: number | null
    readonly videoDashManifest?: string | null
    readonly isDashEligible?: number | null
    readonly createModeAttribution?: Readonly<Record<string, unknown>> | null
    readonly creativeConfig?: Readonly<Record<string, unknown>> | null
    readonly expiringMediaActionSummary?: IGExpiringMediaActionSummaryModel | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized VisualMedia payload. */
export interface IGVisualMediaModel {
    readonly media: IGVisualMediaContentModel
    readonly seenUserIds: readonly string[]
    readonly seenCount: number
    readonly viewMode: string
    readonly replayExpiringAtUs?: number | null
    readonly replyType?: string | null
    readonly urlExpireAtSecs?: number | null
    readonly storyAppAttribution?: Readonly<Record<string, unknown>> | null
    readonly playbackDurationSecs?: number | null
    readonly tapModels: readonly Readonly<Record<string, unknown>>[]
    readonly expiringMediaActionSummary?: IGExpiringMediaActionSummaryModel | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ReplyMessage payload. */
export interface IGReplyMessageModel {
    readonly id: string
    readonly userId?: string | null
    readonly timestamp: Date
    readonly itemType?: string | null
    readonly isSentByViewer?: boolean | null
    readonly isShhMode?: boolean | null
    readonly text?: string | null
    readonly link?: Readonly<Record<string, unknown>> | null
    readonly animatedMedia?: Readonly<Record<string, unknown>> | null
    readonly media?: IGDirectMediaModel | null
    readonly visualMedia?: IGVisualMediaModel | null
    readonly mediaShare?: IGMediaModel | null
    readonly reelShare?: Readonly<Record<string, unknown>> | null
    readonly storyShare?: Readonly<Record<string, unknown>> | null
    readonly felixShare?: Readonly<Record<string, unknown>> | null
    readonly xmaShare?: IGMediaXmaModel | null
    readonly genericXma?: readonly IGMediaXmaModel[] | null
    readonly rawXma?: Readonly<Record<string, unknown>> | null
    readonly clip?: IGMediaModel | null
    readonly placeholder?: Readonly<Record<string, unknown>> | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DirectMessage payload. */
export interface IGDirectMessageModel {
    readonly id: string
    readonly userId?: string | null
    /** Kept as string: thread ids exceed `Number.MAX_SAFE_INTEGER`. */
    readonly threadId?: string | null
    readonly timestamp: Date
    readonly itemType?: string | null
    readonly isSentByViewer?: boolean | null
    readonly isShhMode?: boolean | null
    readonly reactions?: IGMessageReactionsModel | null
    readonly text?: string | null
    readonly reply?: IGReplyMessageModel | null
    readonly link?: IGMessageLinkModel | null
    readonly animatedMedia?: Readonly<Record<string, unknown>> | null
    readonly media?: IGDirectMediaModel | null
    readonly visualMedia?: IGVisualMediaModel | null
    readonly mediaShare?: IGMediaModel | null
    readonly reelShare?: Readonly<Record<string, unknown>> | null
    readonly storyShare?: Readonly<Record<string, unknown>> | null
    readonly felixShare?: Readonly<Record<string, unknown>> | null
    readonly xmaShare?: IGMediaXmaModel | null
    readonly genericXma?: readonly IGMediaXmaModel[] | null
    readonly rawXma?: Readonly<Record<string, unknown>> | null
    readonly clip?: IGMediaModel | null
    readonly placeholder?: Readonly<Record<string, unknown>> | null
    readonly clientContext?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DirectResponse payload. */
export interface IGDirectResponseModel {
    readonly unseenCount?: number | null
    readonly unseenCountTs?: number | null
    readonly status?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DirectShortThread payload. */
export interface IGDirectShortThreadModel {
    readonly id: string
    readonly users: readonly IGUserShortModel[]
    readonly named: boolean
    readonly threadTitle: string
    readonly pending: boolean
    readonly threadType: string
    readonly viewerId: string
    readonly isGroup: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized DirectThread payload. */
export interface IGDirectThreadModel {
    readonly pk: string
    readonly id: string
    readonly messages: readonly IGDirectMessageModel[]
    readonly users: readonly IGUserShortModel[]
    readonly inviter?: IGUserShortModel | null
    readonly leftUsers: readonly IGUserShortModel[]
    readonly adminUserIds: readonly unknown[]
    readonly lastActivityAt: Date
    readonly muted: boolean
    readonly isPin?: boolean | null
    readonly named: boolean
    readonly canonical: boolean
    readonly pending: boolean
    readonly archived: boolean
    readonly threadType: string
    readonly threadTitle: string
    readonly folder: number
    readonly vcMuted: boolean
    readonly isGroup: boolean
    readonly mentionsMuted: boolean
    readonly approvalRequiredForNewMembers: boolean
    readonly inputMode: number
    readonly businessThreadFolder?: number | null
    readonly readState?: number | null
    readonly isCloseFriendThread: boolean
    readonly assignedAdminId?: number | null
    readonly shhModeEnabled?: boolean | null
    readonly lastSeenAt: Readonly<Record<string, IGLastSeenInfoModel>>
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}
