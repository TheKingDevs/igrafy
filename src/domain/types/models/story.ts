/**
 * Normalized payload models (story). Field names are camelCase; URLs and
 * file paths are plain strings and timestamps are `Date` values.
 */
import type { IGHashtagModel, IGLocationModel } from './media.js'
import type { IGUserShortModel } from './user.js'

/** Normalized StoryMention payload. */
export interface IGStoryMentionModel {
    readonly user: IGUserShortModel
    readonly x?: number | null
    readonly y?: number | null
    readonly width?: number | null
    readonly height?: number | null
    readonly rotation?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryMedia payload. */
export interface IGStoryMediaModel {
    readonly x: number
    readonly y: number
    readonly z: number
    readonly width: number
    readonly height: number
    readonly rotation: number
    readonly isPinned?: boolean | null
    readonly isHidden?: boolean | null
    readonly isSticker?: boolean | null
    readonly isFbSticker?: boolean | null
    readonly mediaPk: number
    readonly userId?: number | null
    readonly productType?: string | null
    readonly mediaCode?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryHashtag payload. */
export interface IGStoryHashtagModel {
    readonly hashtag: IGHashtagModel
    readonly x?: number | null
    readonly y?: number | null
    readonly width?: number | null
    readonly height?: number | null
    readonly rotation?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryLocation payload. */
export interface IGStoryLocationModel {
    readonly location: IGLocationModel
    readonly x?: number | null
    readonly y?: number | null
    readonly width?: number | null
    readonly height?: number | null
    readonly rotation?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryStickerLink payload. */
export interface IGStoryStickerLinkModel {
    readonly url: string
    readonly linkTitle?: string | null
    readonly linkType?: string | null
    readonly displayUrl?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StorySticker payload. */
export interface IGStoryStickerModel {
    readonly id?: string | null
    readonly type?: string | null
    readonly x: number
    readonly y: number
    readonly z?: number | null
    readonly width: number
    readonly height: number
    readonly rotation?: number | null
    readonly storyLink?: IGStoryStickerLinkModel | null
    readonly extra?: Readonly<Record<string, unknown>> | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryPoll payload. */
export interface IGStoryPollModel {
    readonly id?: string | null
    readonly type?: string | null
    readonly x: number
    readonly y: number
    readonly z?: number | null
    readonly width: number
    readonly height: number
    readonly rotation?: number | null
    readonly isMultiOption?: boolean | null
    readonly isSharedResult?: boolean | null
    readonly viewerCanVote?: boolean | null
    readonly finished?: boolean | null
    readonly color?: string | null
    readonly pollType?: string | null
    readonly question: string
    readonly options: readonly unknown[]
    readonly extra?: Readonly<Record<string, unknown>> | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryBuild payload. */
export interface IGStoryBuildModel {
    readonly mentions: readonly IGStoryMentionModel[]
    readonly path: string
    readonly paths: readonly string[]
    readonly stickers: readonly IGStoryStickerModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryLink payload. */
export interface IGStoryLinkModel {
    readonly webUri: string
    readonly x: number
    readonly y: number
    readonly z: number
    readonly width: number
    readonly height: number
    readonly rotation: number
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Story payload. */
export interface IGStoryModel {
    readonly pk: string
    readonly id: string
    readonly code: string
    readonly takenAt: Date
    readonly importedTakenAt?: Date | null
    readonly mediaType: number
    readonly productType?: string | null
    readonly thumbnailUrl?: string | null
    readonly user: IGUserShortModel
    readonly videoUrl?: string | null
    readonly videoDuration?: number | null
    readonly sponsorTags: readonly IGUserShortModel[]
    readonly isPaidPartnership?: boolean | null
    readonly mentions: readonly IGStoryMentionModel[]
    readonly links: readonly IGStoryLinkModel[]
    readonly hashtags: readonly IGStoryHashtagModel[]
    readonly locations: readonly IGStoryLocationModel[]
    readonly stickers: readonly IGStoryStickerModel[]
    readonly medias: readonly IGStoryMediaModel[]
    readonly polls: readonly IGStoryPollModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized StoryArchiveDay payload. */
export interface IGStoryArchiveDayModel {
    readonly id: string
    readonly timestamp: Date
    readonly mediaCount: number
    readonly reelType: string
    readonly latestReelMedia?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Highlight payload. */
export interface IGHighlightModel {
    readonly pk: string
    readonly id: string
    readonly latestReelMedia: number
    readonly coverMedia: Readonly<Record<string, unknown>>
    readonly user: IGUserShortModel
    readonly title: string
    readonly createdAt: Date
    readonly isPinnedHighlight: boolean
    readonly mediaCount: number
    readonly mediaIds: readonly number[]
    readonly items: readonly IGStoryModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Note payload. */
export interface IGNoteModel {
    readonly id: string
    readonly text: string
    readonly userId: string
    readonly user: IGUserShortModel
    readonly audience: number
    readonly createdAt: Date
    readonly expiresAt: Date
    readonly isEmojiOnly: boolean
    readonly hasTranslation: boolean
    readonly noteStyle: number
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}
