/**
 * Normalized payload models (user). Field names are camelCase; URLs and
 * file paths are plain strings and timestamps are `Date` values.
 */

/** Normalized About payload. */
export interface IGAboutModel {
    readonly username?: string | null
    readonly isVerified?: boolean | null
    readonly country?: string | null
    readonly date?: string | null
    readonly formerUsernames?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Account payload. */
export interface IGAccountModel {
    readonly pk: string
    readonly username: string
    readonly fullName: string
    readonly isPrivate: boolean
    readonly profilePicUrl: string
    readonly isVerified: boolean
    readonly biography?: string | null
    readonly externalUrl?: string | null
    readonly isBusiness: boolean
    readonly birthday?: string | null
    readonly phoneNumber?: string | null
    readonly gender?: number | null
    readonly email?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized AddressBookPhone payload. */
export interface IGAddressBookPhoneModel {
    readonly phoneNumber: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized AddressBookEmail payload. */
export interface IGAddressBookEmailModel {
    readonly emailAddress: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized AddressBookContact payload. */
export interface IGAddressBookContactModel {
    readonly phoneNumbers: readonly IGAddressBookPhoneModel[]
    readonly emailAddresses: readonly IGAddressBookEmailModel[]
    readonly firstName: string
    readonly lastName: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized BioLink payload. */
export interface IGBioLinkModel {
    readonly linkId?: string | null
    readonly url: string
    readonly lynxUrl?: string | null
    readonly linkType?: string | null
    readonly title?: string | null
    readonly isPinned?: boolean | null
    readonly openExternalUrlWithInAppBrowser?: boolean | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Broadcast payload. */
export interface IGBroadcastModel {
    readonly title: string
    readonly threadIgid: string
    readonly subtitle: string
    readonly inviteLink: string
    readonly isMember: boolean
    readonly groupImageUri: string
    readonly groupImageBackgroundUri: string
    readonly threadSubtype: number
    readonly numberOfMembers: number
    readonly creatorIgid?: string | null
    readonly creatorUsername: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized RelationshipShort payload. */
export interface IGRelationshipShortModel {
    readonly userId: string
    readonly following: boolean
    readonly incomingRequest: boolean
    readonly isBestie: boolean
    readonly isFeedFavorite: boolean
    readonly isPrivate: boolean
    readonly isRestricted: boolean
    readonly outgoingRequest: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Relationship payload. */
export interface IGRelationshipModel {
    readonly userId: string
    readonly blocking: boolean
    readonly followedBy: boolean
    readonly following: boolean
    readonly incomingRequest: boolean
    readonly isBestie: boolean
    readonly isBlockingReel: boolean
    readonly isMutingReel: boolean
    readonly isPrivate: boolean
    readonly isRestricted: boolean
    readonly muting: boolean
    readonly outgoingRequest: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized UserShort payload. */
export interface IGUserShortModel {
    readonly pk: string
    readonly username?: string | null
    readonly fullName?: string | null
    readonly profilePicUrl?: string | null
    readonly profilePicUrlHd?: string | null
    readonly isPrivate?: boolean | null
    readonly stories: readonly unknown[]
    readonly isVerified?: boolean | null
    readonly latestReelMedia?: number | null
    readonly hasAnonymousProfilePicture?: boolean | null
    readonly profilePicId?: string | null
    readonly fbidV2?: string | null
    readonly interopMessagingUserFbid?: string | null
    readonly strongId?: string | null
    readonly accountBadges: readonly Readonly<Record<string, unknown>>[]
    readonly friendshipStatus?: IGRelationshipShortModel | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Viewer payload. */
export interface IGViewerModel extends IGUserShortModel {
    readonly hasLiked: boolean
    readonly replyText: string
    readonly isSpamViewer: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized User payload. */
export interface IGUserModel {
    readonly pk: string
    readonly username: string
    readonly fullName: string
    readonly isPrivate: boolean
    readonly profilePicUrl: string
    readonly profilePicUrlHd?: string | null
    readonly isVerified: boolean
    readonly mediaCount: number
    readonly followerCount: number
    readonly followingCount: number
    readonly biography?: string | null
    readonly bioLinks: readonly IGBioLinkModel[]
    readonly externalUrl?: string | null
    readonly showTextPostAppBadge?: boolean | null
    readonly textPostAppBadgeLabel?: string | null
    readonly accountType?: number | null
    readonly isBusiness: boolean
    readonly broadcastChannel: readonly IGBroadcastModel[]
    readonly publicEmail?: string | null
    readonly contactPhoneNumber?: string | null
    readonly publicPhoneCountryCode?: string | null
    readonly publicPhoneNumber?: string | null
    readonly businessContactMethod?: string | null
    readonly businessCategoryName?: string | null
    readonly categoryName?: string | null
    readonly category?: string | null
    readonly addressStreet?: string | null
    readonly cityId?: string | null
    readonly cityName?: string | null
    readonly latitude?: number | null
    readonly longitude?: number | null
    readonly zip?: string | null
    readonly instagramLocationId?: string | null
    readonly interopMessagingUserFbid?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Usertag payload. */
export interface IGUsertagModel {
    readonly user: IGUserShortModel
    readonly x: number
    readonly y: number
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized SecondaryAccount payload. */
export interface IGSecondaryAccountModel {
    readonly user: IGUserShortModel
    readonly settings: Readonly<Record<string, unknown>>
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized FriendshipStatus payload. */
export interface IGFriendshipStatusModel {
    readonly blocking: boolean
    readonly isMessagingOnlyBlocking: boolean
    readonly isMessagingPseudoBlocking: boolean
    readonly isUnavailable: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}
