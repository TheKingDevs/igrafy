/**
 * Normalized payload models (media). Field names are camelCase; URLs and
 * file paths are plain strings and timestamps are `Date` values.
 */
import type { IGUserShortModel, IGUsertagModel } from './user.js'

/** Normalized Resource payload. */
export interface IGResourceModel {
    readonly pk: string
    readonly videoUrl?: string | null
    readonly thumbnailUrl?: string | null
    readonly mediaType: number
    readonly usertags: readonly IGUsertagModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Location payload. */
export interface IGLocationModel {
    readonly pk?: number | null
    readonly name: string
    readonly phone?: string | null
    readonly website?: string | null
    readonly category?: string | null
    readonly hours?: Readonly<Record<string, unknown>> | null
    readonly address?: string | null
    readonly city?: string | null
    readonly zip?: string | null
    readonly lng?: number | null
    readonly lat?: number | null
    readonly externalId?: number | null
    readonly externalIdSource?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized SharedMediaImageCandidate payload. */
export interface IGSharedMediaImageCandidateModel {
    readonly estimatedScansSizes: readonly number[]
    readonly height: number
    readonly scansProfile?: string | null
    readonly url: string
    readonly width: number
    readonly isSpatialImage?: boolean | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ScrubberSpritesheetInfo payload. */
export interface IGScrubberSpritesheetInfoModel {
    readonly fileSizeKb: number
    readonly maxThumbnailsPerSprite: number
    readonly renderedWidth: number
    readonly spriteHeight: number
    readonly spriteUrls: readonly string[]
    readonly spriteWidth: number
    readonly thumbnailDuration: number
    readonly thumbnailHeight: number
    readonly thumbnailWidth: number
    readonly thumbnailsPerRow: number
    readonly totalThumbnailNumPerSprite: number
    readonly videoLength: number
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ScrubberSpritesheetInfoCandidates payload. */
export interface IGScrubberSpritesheetInfoCandidatesModel {
    readonly default: IGScrubberSpritesheetInfoModel
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized AdditionalCandidates payload. */
export interface IGAdditionalCandidatesModel {
    readonly firstFrame?: IGSharedMediaImageCandidateModel | null
    readonly igtvFirstFrame?: IGSharedMediaImageCandidateModel | null
    readonly smartFrame?: IGSharedMediaImageCandidateModel | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized SharedMediaImageVersions payload. */
export interface IGSharedMediaImageVersionsModel {
    readonly additionalCandidates?: IGAdditionalCandidatesModel | null
    readonly candidates: readonly IGSharedMediaImageCandidateModel[]
    readonly scrubberSpritesheetInfoCandidates?: IGScrubberSpritesheetInfoCandidatesModel | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsAchievementsInfo payload. */
export interface IGClipsAchievementsInfoModel {
    readonly numEarnedAchievements?: number | null
    readonly showAchievements: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized AudioReattributionInfo payload. */
export interface IGAudioReattributionInfoModel {
    readonly shouldAllowRestore: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsAdditionalAudioInfo payload. */
export interface IGClipsAdditionalAudioInfoModel {
    readonly additionalAudioUsername?: string | null
    readonly audioReattributionInfo: IGAudioReattributionInfoModel
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsAudioRankingInfo payload. */
export interface IGClipsAudioRankingInfoModel {
    readonly bestAudioClusterId: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsBrandedContentTagInfo payload. */
export interface IGClipsBrandedContentTagInfoModel {
    readonly canAddTag: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsConsumptionInfo payload. */
export interface IGClipsConsumptionInfoModel {
    readonly displayMediaId?: string | null
    readonly isBookmarked: boolean
    readonly isTrendingInClips: boolean
    readonly shouldMuteAudioReason: string
    readonly shouldMuteAudioReasonType?: string | null
    readonly userNotes?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsContentAppreciationInfo payload. */
export interface IGClipsContentAppreciationInfoModel {
    readonly enabled: boolean
    readonly entryPointContainer?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsMashupInfo payload. */
export interface IGClipsMashupInfoModel {
    readonly canToggleMashupsAllowed: boolean
    readonly formattedMashupsCount?: string | null
    readonly hasBeenMashedUp: boolean
    readonly hasNonmimicableAdditionalAudio: boolean
    readonly isCreatorRequestingMashup: boolean
    readonly isLightWeightCheck: boolean
    readonly isLightWeightReuseAllowedCheck: boolean
    readonly isPivotPageAvailable: boolean
    readonly isReuseAllowed: boolean
    readonly mashupType?: string | null
    readonly mashupsAllowed: boolean
    readonly nonPrivacyFilteredMashupsMediaCount: number
    readonly privacyFilteredMashupsMediaCount?: number | null
    readonly originalMedia?: Readonly<Record<string, unknown>> | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsFbDownstreamUseXpostMetadata payload. */
export interface IGClipsFbDownstreamUseXpostMetadataModel {
    readonly downstreamUseXpostDenyReason: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsIgArtist payload. */
export interface IGClipsIgArtistModel {
    readonly pk: number
    readonly pkId: string
    readonly id: string
    readonly username: string
    readonly fullName: string
    readonly isPrivate: boolean
    readonly isVerified: boolean
    readonly profilePicId?: string | null
    readonly profilePicUrl: string
    readonly strongId: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsOriginalSoundInfo payload. */
export interface IGClipsOriginalSoundInfoModel {
    readonly allowCreatorToRename: boolean
    readonly audioAssetId: number
    readonly attributedCustomAudioAssetId?: number | null
    readonly canRemixBeSharedToFb: boolean
    readonly canRemixBeSharedToFbExpansion: boolean
    readonly dashManifest: string
    readonly durationInMs: number
    readonly formattedClipsMediaCount?: string | null
    readonly hideRemixing: boolean
    readonly isAudioAutomaticallyAttributed: boolean
    readonly isEligibleForAudioEffects: boolean
    readonly isEligibleForVinylSticker: boolean
    readonly isExplicit: boolean
    readonly isOriginalAudioDownloadEligible: boolean
    readonly isReuseDisabled: boolean
    readonly isXpostFromFb: boolean
    readonly musicCanonicalId?: string | null
    readonly oaOwnerIsMusicArtist: boolean
    readonly originalAudioSubtype: string
    readonly originalAudioTitle: string
    readonly originalMediaId: number
    readonly progressiveDownloadUrl: string
    readonly shouldMuteAudio: boolean
    readonly timeCreated: number
    readonly trendRank?: number | null
    readonly previousTrendRank?: number | null
    readonly overlapDurationInMs?: number | null
    readonly audioAssetStartTimeInMs?: number | null
    readonly igArtist: IGClipsIgArtistModel
    readonly audioFilterInfos?: readonly Readonly<Record<string, unknown>>[] | null
    readonly audioParts: readonly Readonly<Record<string, unknown>>[]
    readonly audioPartsByFilter: readonly Readonly<Record<string, unknown>>[]
    readonly consumptionInfo: IGClipsConsumptionInfoModel
    readonly xpostFbCreatorInfo?: Readonly<Record<string, unknown>> | null
    readonly fbDownstreamUseXpostMetadata: IGClipsFbDownstreamUseXpostMetadataModel
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsReusableTextColor payload. */
export interface IGClipsReusableTextColorModel {
    readonly count: number
    readonly hexRgbaColor: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsReusableTextInfo payload. */
export interface IGClipsReusableTextInfoModel {
    readonly alignment: string
    readonly endTimeMs: number
    readonly fontSize: number
    readonly height: number
    readonly id: string
    readonly isAnimated: boolean
    readonly offsetX: number
    readonly offsetY: number
    readonly rotationDegree: number
    readonly scale: number
    readonly startTimeMs: number
    readonly text: string
    readonly textEmphasisMode: string
    readonly textFormatType: string
    readonly width: number
    readonly zIndex: number
    readonly effects: string
    readonly animation: string
    readonly colors: readonly IGClipsReusableTextColorModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsMetadata payload. */
export interface IGClipsMetadataModel {
    readonly clipsCreationEntryPoint: string
    readonly featuredLabel?: string | null
    readonly isPublicChatWelcomeVideo: boolean
    readonly professionalClipsUpsellType: number
    readonly showTips?: string | null
    readonly achievementsInfo: IGClipsAchievementsInfoModel
    readonly additionalAudioInfo: IGClipsAdditionalAudioInfoModel
    readonly assetRecommendationInfo?: Readonly<Record<string, unknown>> | null
    readonly audioRankingInfo: IGClipsAudioRankingInfoModel
    readonly audioType: string
    readonly brandedContentTagInfo: IGClipsBrandedContentTagInfoModel
    readonly breakingContentInfo?: Readonly<Record<string, unknown>> | null
    readonly breakingCreatorInfo?: Readonly<Record<string, unknown>> | null
    readonly challengeInfo?: Readonly<Record<string, unknown>> | null
    readonly contentAppreciationInfo: IGClipsContentAppreciationInfoModel
    readonly contextualHighlightInfo?: Readonly<Record<string, unknown>> | null
    readonly cutoutStickerInfo: readonly Readonly<Record<string, unknown>>[]
    readonly disableUseInClipsClientCache: boolean
    readonly externalMediaInfo?: Readonly<Record<string, unknown>> | null
    readonly isFanClubPromoVideo: boolean
    readonly isSharedToFb?: boolean | null
    readonly mashupInfo?: IGClipsMashupInfoModel | null
    readonly merchandisingPillInfo?: Readonly<Record<string, unknown>> | null
    readonly musicCanonicalId: string
    readonly musicInfo?: Readonly<Record<string, unknown>> | null
    readonly nuxInfo?: Readonly<Record<string, unknown>> | null
    readonly originalSoundInfo?: IGClipsOriginalSoundInfoModel | null
    readonly originalityInfo?: Readonly<Record<string, unknown>> | null
    readonly reelsOnTheRiseInfo?: Readonly<Record<string, unknown>> | null
    readonly reusableTextAttributeString?: string | null
    readonly reusableTextInfo?: readonly IGClipsReusableTextInfoModel[] | null
    readonly shoppingInfo?: Readonly<Record<string, unknown>> | null
    readonly showAchievements: boolean
    readonly templateInfo?: Readonly<Record<string, unknown>> | null
    readonly mayHaveTemplateInfo?: Readonly<Record<string, unknown>> | null
    readonly viewerInteractionSettings?: Readonly<Record<string, unknown>> | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MediaDimensions payload. */
export interface IGMediaDimensionsModel {
    readonly height?: number | null
    readonly width?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MediaDashInfo payload. */
export interface IGMediaDashInfoModel {
    readonly isDashEligible?: boolean | null
    readonly videoDashManifest?: string | null
    readonly numberOfQualities?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized ClipsMusicAttributionInfo payload. */
export interface IGClipsMusicAttributionInfoModel {
    readonly artistName?: string | null
    readonly songName?: string | null
    readonly usesOriginalAudio?: boolean | null
    readonly shouldMuteAudio?: boolean | null
    readonly shouldMuteAudioReason?: string | null
    readonly audioId?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MediaInlineComment payload. */
export interface IGMediaInlineCommentModel {
    readonly pk: string
    readonly text: string
    readonly user: IGUserShortModel
    readonly createdAtUtc: Date
    readonly hasLiked?: boolean | null
    readonly likeCount?: number | null
    readonly repliedToCommentId?: string | null
    readonly didReportAsSpam?: boolean | null
    readonly isRestrictedPending?: boolean | null
    readonly repliesCount?: number | null
    readonly replies: readonly IGMediaInlineCommentModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MediaCommentsPreview payload. */
export interface IGMediaCommentsPreviewModel {
    readonly count?: number | null
    readonly hasNextPage?: boolean | null
    readonly endCursor?: string | null
    readonly comments: readonly IGMediaInlineCommentModel[]
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Media payload. */
export interface IGMediaModel {
    readonly pk: string | number
    readonly id: string
    readonly code: string
    readonly takenAt: Date
    readonly mediaType: number
    readonly imageVersions2?: IGSharedMediaImageVersionsModel | null
    readonly productType?: string | null
    readonly thumbnailUrl?: string | null
    readonly location?: IGLocationModel | null
    readonly user: IGUserShortModel
    readonly commentCount?: number | null
    readonly commentsDisabled?: boolean | null
    readonly commentingDisabledForViewer?: boolean | null
    readonly likeCount: number
    readonly playCount?: number | null
    readonly hasLiked?: boolean | null
    readonly captionIsEdited?: boolean | null
    readonly dimensions?: IGMediaDimensionsModel | null
    readonly hasAudio?: boolean | null
    readonly likeAndViewCountsDisabled?: boolean | null
    readonly viewerCanReshare?: boolean | null
    readonly viewerHasSaved?: boolean | null
    readonly isPaidPartnership?: boolean | null
    readonly isAffiliate?: boolean | null
    readonly dashInfo?: IGMediaDashInfoModel | null
    readonly clipsMusicAttributionInfo?: IGClipsMusicAttributionInfoModel | null
    readonly commentsPreview?: IGMediaCommentsPreviewModel | null
    readonly hoistedComments: readonly IGMediaInlineCommentModel[]
    readonly captionText: string
    readonly accessibilityCaption?: string | null
    readonly usertags: readonly IGUsertagModel[]
    readonly coauthorProducers: readonly IGUserShortModel[]
    readonly sponsorTags: readonly IGUserShortModel[]
    readonly videoUrl?: string | null
    readonly viewCount?: number | null
    readonly videoDuration?: number | null
    readonly title?: string | null
    readonly resources: readonly IGResourceModel[]
    readonly clipsMetadata?: IGClipsMetadataModel | Readonly<Record<string, unknown>> | null
    readonly crosspost: readonly string[]
    readonly crosspostMetadata?: Readonly<Record<string, unknown>> | null
    readonly hasSharedToFb?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MediaXma payload. */
export interface IGMediaXmaModel {
    readonly videoUrl: string
    readonly title?: string | null
    readonly previewUrl?: string | null
    readonly previewUrlMimeType?: string | null
    readonly headerIconUrl?: string | null
    readonly headerIconWidth?: number | null
    readonly headerIconHeight?: number | null
    readonly headerTitleText?: string | null
    readonly previewMediaFbid?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized MediaOembed payload. */
export interface IGMediaOembedModel {
    readonly title: string
    readonly authorName: string
    readonly authorUrl: string
    readonly authorId: string
    readonly mediaId: string
    readonly providerName: string
    readonly providerUrl: string
    readonly type: string
    readonly width?: number | null
    readonly height?: number | null
    readonly html: string
    readonly thumbnailUrl: string
    readonly thumbnailWidth: number
    readonly thumbnailHeight: number
    readonly canView: boolean
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Collection payload. */
export interface IGCollectionModel {
    readonly id: string
    readonly name: string
    readonly type: string
    readonly mediaCount: number
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Comment payload. */
export interface IGCommentModel {
    readonly pk: string
    readonly text: string
    readonly user: IGUserShortModel
    readonly createdAtUtc: Date
    readonly contentType: string
    readonly status: string
    readonly repliedToCommentId?: string | null
    readonly hasLiked?: boolean | null
    readonly likeCount?: number | null
    readonly childCommentCount?: number | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Hashtag payload. */
export interface IGHashtagModel {
    readonly id: string
    readonly name: string
    readonly mediaCount?: number | null
    readonly profilePicUrl?: string | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Guide payload. */
export interface IGGuideModel {
    readonly id?: string | null
    readonly title?: string | null
    readonly description: string
    readonly coverMedia: IGMediaModel
    readonly feedbackItem?: Readonly<Record<string, unknown>> | null
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Share payload. */
export interface IGShareModel {
    readonly pk: string
    readonly type: string
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}

/** Normalized Track payload. */
export interface IGTrackModel {
    readonly id: string
    readonly title: string
    readonly subtitle: string
    readonly displayArtist: string
    readonly audioClusterId: number
    readonly musicCanonicalId?: string | null
    readonly artistId?: number | null
    readonly coverArtworkUri?: string | null
    readonly coverArtworkThumbnailUri?: string | null
    readonly progressiveDownloadUrl?: string | null
    readonly fastStartProgressiveDownloadUrl?: string | null
    readonly reactiveAudioDownloadUrl?: string | null
    readonly highlightStartTimesInMs: readonly number[]
    readonly isExplicit: boolean
    readonly dashManifest: string
    readonly uri?: string | null
    readonly hasLyrics: boolean
    readonly audioAssetId: number
    readonly durationInMs: number
    readonly darkMessage?: string | null
    readonly allowsSaving: boolean
    readonly territoryValidityPeriods: Readonly<Record<string, unknown>>
    /** Original payload this model was normalized from, when available. */
    readonly raw?: Readonly<Record<string, unknown>>
}
