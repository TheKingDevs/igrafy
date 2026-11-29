/* Generated compatibility surface for reference-only names. Do not edit manually. */
import { StoryBuilder } from '../reference/story.js'
import { createNodeStoryRenderer } from '../reference/node-renderer.js'
import type { IGClient } from '../client/IGClient.js'
import { isCurrentOrNewerAppVersion } from '../infrastructure/config/constants.js'
import { captchaResolve, setCaptchaHandler } from '../reference/captcha.js'
import {
    attestationParams,
    authorization,
    baseHeaders,
    bloksApplyLoginResponse,
    bloksCaaLoginNeedsTwoStep,
    bloksExtractAac,
    bloksExtractContextData,
    bloksExtractLoginResponse,
    bloksExtractTwoStepVerificationContext,
    byteSecret,
    challengeResolve,
    challengeResolveNewPasswordForm,
    clientAppVersion,
    clipMusicExtraData,
    closeAll,
    collectionValues,
    continuation,
    cookieDict,
    cookiesDict,
    dumpInstaman,
    extractAac,
    extractContextData,
    extractLoginResponse,
    extractMessages,
    extractTwoStepVerificationContext,
    fbnsClient,
    fbnsOn,
    fromClient,
    gen,
    genUserBreadcrumb,
    generateMutationToken,
    getComments,
    getNoteByUser,
    getNoteTextByUser,
    getUsdidSettings,
    handleChallengeResult,
    highlightPkFromUrl,
    injectSessionidToPublic,
    intToBytestring,
    isSeen,
    iterHashtagMedias,
    iterUserFollowersV1,
    iterUserFollowingV1,
    iterUserMedias,
    locationStoryStickerId,
    manualChangePassword,
    manualInputCode,
    mediaCodeFromPk,
    mediaPk,
    mediaPkFromCode,
    nestedValue,
    newClientContext,
    parseAuthorization,
    privateHeaders,
    privateLookup,
    publicLookup,
    rankToken,
    realtimeClient,
    realtimeOn,
    referenceGenerateAndroidDeviceId,
    registration,
    requestAttestation,
    resolve,
    sessionid,
    setCountry,
    setCountryCode,
    setDevice,
    setLocale,
    setPublicTransport,
    setPublicUserAgent,
    setUsdidSettings,
    signedRequest,
    storyMusicExtraData,
    storyPkFromUrl,
    totpGenerateCode,
    usdidGenerate,
    usdidHeader,
    usdidPublicKeyDer,
    usdidRegistrationToken,
    validateExternalUrl,
    validateUrlFields,
    withExtraData
} from '../reference/client-helpers.js'
import { extractDirectThread, extractMediaV1 } from '../reference/extractors.js'
import {
    calcCrop,
    calcResize,
    isRemote,
    prepareImage,
    prepareStoryImageFit,
    prepareVideo,
    readImageSize
} from '../reference/image.js'
import {
    parsePacketPayload,
    readByte,
    readBytes,
    readField,
    readList,
    readMap,
    readValue,
    readVarint,
    threadIdFromMessageSyncPath,
    thriftDescriptors,
    toThrift,
    writeDisconnectPacket,
    writePingreqPacket,
    writeString,
    writeVarbigint,
    writeVarint
} from '../reference/protocol.js'
import {
    applySettings,
    defaultSettings,
    dumpSettings,
    getRetryConfig,
    getSettings,
    loadSettings,
    pickBySeed,
    setApp,
    setIgURur,
    setIgWwwClaim,
    setPushDisabled,
    setRetryConfig,
    setSettings,
    setTimezoneName,
    setTlsVerify,
    setUserAgent
} from '../reference/settings.js'
import { shareCodeFromUrl, shareInfo, shareInfoByUrl } from '../reference/share.js'
import {
    aclose,
    buildNativeLibrary,
    dispatchDirectRealtimeEvent,
    dispatchDirectRealtimePayload,
    dispatchMessageSync,
    dispatchRealtimeSub,
    finish,
    flush,
    handleAsyncRequest,
    loadLibrary,
    nativeLibraryAsset,
    raiseForStatus,
    setCurlOptions,
    setVerify,
    statusCode
} from '../reference/transport-adapters.js'
import {
    analyzeVideo,
    dateTimeOriginal,
    dumps,
    genPassword,
    generateSignature,
    iterPaginated,
    readVideoMetadata,
    referenceGenerateJazoest,
    truncateLogText,
    vassert,
    withCoauthorUserIds
} from '../reference/utils.js'
import { dst, timezoneOffsetForName, utcoffset } from '../reference/zones.js'

/** Reference-only helpers and aliases exposed as client methods. */
export class ReferenceExtras {
    public constructor(private readonly client: IGClient) {}

    public aclose(...args: unknown[]): unknown {
        return (aclose as (...values: unknown[]) => unknown)(...args)
    }

    public analyzeVideo(...args: unknown[]): unknown {
        return (analyzeVideo as (...values: unknown[]) => unknown)(...args)
    }

    public applySettings(...args: unknown[]): unknown {
        return (applySettings as (...values: unknown[]) => unknown)(...args)
    }

    public attestationParams(...args: unknown[]): unknown {
        return (attestationParams as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public authorization(...args: unknown[]): unknown {
        return (authorization as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public baseHeaders(...args: unknown[]): unknown {
        return (baseHeaders as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public bloksApplyLoginResponse(...args: unknown[]): unknown {
        return (bloksApplyLoginResponse as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public bloksCaaLoginNeedsTwoStep(...args: unknown[]): unknown {
        return (bloksCaaLoginNeedsTwoStep as (...values: unknown[]) => unknown)(...args)
    }

    public bloksExtractAac(...args: unknown[]): unknown {
        return (bloksExtractAac as (...values: unknown[]) => unknown)(...args)
    }

    public bloksExtractContextData(...args: unknown[]): unknown {
        return (bloksExtractContextData as (...values: unknown[]) => unknown)(...args)
    }

    public bloksExtractLoginResponse(...args: unknown[]): unknown {
        return (bloksExtractLoginResponse as (...values: unknown[]) => unknown)(...args)
    }

    public bloksExtractTwoStepVerificationContext(...args: unknown[]): unknown {
        return (bloksExtractTwoStepVerificationContext as (...values: unknown[]) => unknown)(
            ...args
        )
    }

    public buildNativeLibrary(...args: unknown[]): unknown {
        return (buildNativeLibrary as (...values: unknown[]) => unknown)(...args)
    }

    public byteSecret(...args: unknown[]): unknown {
        return (byteSecret as (...values: unknown[]) => unknown)(...args)
    }

    public calcCrop(...args: unknown[]): unknown {
        return (calcCrop as (...values: unknown[]) => unknown)(...args)
    }

    public calcResize(...args: unknown[]): unknown {
        return (calcResize as (...values: unknown[]) => unknown)(...args)
    }

    public captchaResolve(...args: unknown[]): unknown {
        return (captchaResolve as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public challengeResolve(...args: unknown[]): unknown {
        return (challengeResolve as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public challengeResolveNewPasswordForm(...args: unknown[]): unknown {
        return (challengeResolveNewPasswordForm as (...values: unknown[]) => unknown)(
            this.client,
            ...args
        )
    }

    public clientAppVersion(...args: unknown[]): unknown {
        return (clientAppVersion as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public clipMusicExtraData(...args: unknown[]): unknown {
        return (clipMusicExtraData as (...values: unknown[]) => unknown)(...args)
    }

    public closeAll(...args: unknown[]): unknown {
        return (closeAll as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public collectionValues(...args: unknown[]): unknown {
        return (collectionValues as (...values: unknown[]) => unknown)(...args)
    }

    public continuation(...args: unknown[]): unknown {
        return (continuation as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public cookieDict(...args: unknown[]): unknown {
        return (cookieDict as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public cookiesDict(...args: unknown[]): unknown {
        return (cookiesDict as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public dateTimeOriginal(...args: unknown[]): unknown {
        return (dateTimeOriginal as (...values: unknown[]) => unknown)(...args)
    }

    public defaultSettings(...args: unknown[]): unknown {
        return (defaultSettings as (...values: unknown[]) => unknown)(...args)
    }

    public dispatchDirectRealtimeEvent(...args: unknown[]): unknown {
        return (dispatchDirectRealtimeEvent as (...values: unknown[]) => unknown)(...args)
    }

    public dispatchDirectRealtimePayload(...args: unknown[]): unknown {
        return (dispatchDirectRealtimePayload as (...values: unknown[]) => unknown)(...args)
    }

    public dispatchMessageSync(...args: unknown[]): unknown {
        return (dispatchMessageSync as (...values: unknown[]) => unknown)(...args)
    }

    public dispatchRealtimeSub(...args: unknown[]): unknown {
        return (dispatchRealtimeSub as (...values: unknown[]) => unknown)(...args)
    }

    public dst(...args: unknown[]): unknown {
        return (dst as (...values: unknown[]) => unknown)(...args)
    }

    public dumpInstaman(...args: unknown[]): unknown {
        return (dumpInstaman as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public dumpSettings(...args: unknown[]): unknown {
        return (dumpSettings as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public dumps(...args: unknown[]): unknown {
        return (dumps as (...values: unknown[]) => unknown)(...args)
    }

    public extractAac(...args: unknown[]): unknown {
        return (extractAac as (...values: unknown[]) => unknown)(...args)
    }

    public extractContextData(...args: unknown[]): unknown {
        return (extractContextData as (...values: unknown[]) => unknown)(...args)
    }

    public extractDirectThread(...args: unknown[]): unknown {
        return (extractDirectThread as (...values: unknown[]) => unknown)(...args)
    }

    public extractLoginResponse(...args: unknown[]): unknown {
        return (extractLoginResponse as (...values: unknown[]) => unknown)(...args)
    }

    public extractMediaV1(...args: unknown[]): unknown {
        return (extractMediaV1 as (...values: unknown[]) => unknown)(...args)
    }

    public extractMessages(...args: unknown[]): unknown {
        return (extractMessages as (...values: unknown[]) => unknown)(...args)
    }

    public extractTwoStepVerificationContext(...args: unknown[]): unknown {
        return (extractTwoStepVerificationContext as (...values: unknown[]) => unknown)(...args)
    }

    public fbnsClient(...args: unknown[]): unknown {
        return (fbnsClient as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public fbnsOn(...args: unknown[]): unknown {
        return (fbnsOn as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public finish(...args: unknown[]): unknown {
        return (finish as (...values: unknown[]) => unknown)(...args)
    }

    public flush(...args: unknown[]): unknown {
        return (flush as (...values: unknown[]) => unknown)(...args)
    }

    public fromClient(...args: unknown[]): unknown {
        return (fromClient as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public gen(...args: unknown[]): unknown {
        return (gen as (...values: unknown[]) => unknown)(...args)
    }

    public genPassword(...args: unknown[]): unknown {
        return (genPassword as (...values: unknown[]) => unknown)(...args)
    }

    public genUserBreadcrumb(...args: unknown[]): unknown {
        return (genUserBreadcrumb as (...values: unknown[]) => unknown)(...args)
    }

    public generateAndroidDeviceId(...args: unknown[]): unknown {
        return (referenceGenerateAndroidDeviceId as (...values: unknown[]) => unknown)(...args)
    }

    public generateJazoest(...args: unknown[]): unknown {
        return (referenceGenerateJazoest as (...values: unknown[]) => unknown)(...args)
    }

    public generateMutationToken(...args: unknown[]): unknown {
        return (generateMutationToken as (...values: unknown[]) => unknown)(...args)
    }

    public generateSignature(...args: unknown[]): unknown {
        return (generateSignature as (...values: unknown[]) => unknown)(...args)
    }

    public getComments(...args: unknown[]): unknown {
        return (getComments as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public getNoteByUser(...args: unknown[]): unknown {
        return (getNoteByUser as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public getNoteTextByUser(...args: unknown[]): unknown {
        return (getNoteTextByUser as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public getRetryConfig(...args: unknown[]): unknown {
        return (getRetryConfig as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public getSettings(...args: unknown[]): unknown {
        return (getSettings as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public getUsdidSettings(...args: unknown[]): unknown {
        return (getUsdidSettings as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public handleAsyncRequest(...args: unknown[]): unknown {
        return (handleAsyncRequest as (...values: unknown[]) => unknown)(...args)
    }

    public handleChallengeResult(...args: unknown[]): unknown {
        return (handleChallengeResult as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public highlightPkFromUrl(...args: unknown[]): unknown {
        return (highlightPkFromUrl as (...values: unknown[]) => unknown)(...args)
    }

    public injectSessionidToPublic(...args: unknown[]): unknown {
        return (injectSessionidToPublic as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public intToBytestring(...args: unknown[]): unknown {
        return (intToBytestring as (...values: unknown[]) => unknown)(...args)
    }

    public isCurrentOrNewerAppVersion(...args: unknown[]): unknown {
        return (isCurrentOrNewerAppVersion as (...values: unknown[]) => unknown)(...args)
    }

    public isRemote(...args: unknown[]): unknown {
        return (isRemote as (...values: unknown[]) => unknown)(...args)
    }

    public isSeen(...args: unknown[]): unknown {
        return (isSeen as (...values: unknown[]) => unknown)(...args)
    }

    public iterHashtagMedias(...args: unknown[]): unknown {
        return (iterHashtagMedias as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public iterPaginated(...args: unknown[]): unknown {
        return (iterPaginated as (...values: unknown[]) => unknown)(...args)
    }

    public iterUserFollowersV1(...args: unknown[]): unknown {
        return (iterUserFollowersV1 as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public iterUserFollowingV1(...args: unknown[]): unknown {
        return (iterUserFollowingV1 as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public iterUserMedias(...args: unknown[]): unknown {
        return (iterUserMedias as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public iterableToArray(...args: unknown[]): unknown {
        return (finish as (...values: unknown[]) => unknown)(...args)
    }

    public loadLibrary(...args: unknown[]): unknown {
        return (loadLibrary as (...values: unknown[]) => unknown)(...args)
    }

    public loadSettings(...args: unknown[]): unknown {
        return (loadSettings as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public locationStoryStickerId(...args: unknown[]): unknown {
        return (locationStoryStickerId as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public manualChangePassword(...args: unknown[]): unknown {
        return (manualChangePassword as (...values: unknown[]) => unknown)(...args)
    }

    public manualInputCode(...args: unknown[]): unknown {
        return (manualInputCode as (...values: unknown[]) => unknown)(...args)
    }

    public mediaCodeFromPk(...args: unknown[]): unknown {
        return (mediaCodeFromPk as (...values: unknown[]) => unknown)(...args)
    }

    public mediaPk(...args: unknown[]): unknown {
        return (mediaPk as (...values: unknown[]) => unknown)(...args)
    }

    public mediaPkFromCode(...args: unknown[]): unknown {
        return (mediaPkFromCode as (...values: unknown[]) => unknown)(...args)
    }

    public nativeLibraryAsset(...args: unknown[]): unknown {
        return (nativeLibraryAsset as (...values: unknown[]) => unknown)(...args)
    }

    public nestedValue(...args: unknown[]): unknown {
        return (nestedValue as (...values: unknown[]) => unknown)(...args)
    }

    public newClientContext(...args: unknown[]): unknown {
        return (newClientContext as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public parseAuthorization(...args: unknown[]): unknown {
        return (parseAuthorization as (...values: unknown[]) => unknown)(...args)
    }

    public parsePacketPayload(...args: unknown[]): unknown {
        return (parsePacketPayload as (...values: unknown[]) => unknown)(...args)
    }

    public pickBySeed(...args: unknown[]): unknown {
        return (pickBySeed as (...values: unknown[]) => unknown)(...args)
    }

    public prepareImage(...args: unknown[]): unknown {
        return (prepareImage as (...values: unknown[]) => unknown)(...args)
    }

    public prepareStoryImageFit(...args: unknown[]): unknown {
        return (prepareStoryImageFit as (...values: unknown[]) => unknown)(...args)
    }

    public prepareVideo(...args: unknown[]): unknown {
        return (prepareVideo as (...values: unknown[]) => unknown)(...args)
    }

    public privateHeaders(...args: unknown[]): unknown {
        return (privateHeaders as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public privateLookup(...args: unknown[]): unknown {
        return (privateLookup as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public publicLookup(...args: unknown[]): unknown {
        return (publicLookup as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public raiseForStatus(...args: unknown[]): unknown {
        return (raiseForStatus as (...values: unknown[]) => unknown)(...args)
    }

    public rankToken(...args: unknown[]): unknown {
        return (rankToken as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public readByte(...args: unknown[]): unknown {
        return (readByte as (...values: unknown[]) => unknown)(...args)
    }

    public readBytes(...args: unknown[]): unknown {
        return (readBytes as (...values: unknown[]) => unknown)(...args)
    }

    public readField(...args: unknown[]): unknown {
        return (readField as (...values: unknown[]) => unknown)(...args)
    }

    public readImageSize(...args: unknown[]): unknown {
        return (readImageSize as (...values: unknown[]) => unknown)(...args)
    }

    public readList(...args: unknown[]): unknown {
        return (readList as (...values: unknown[]) => unknown)(...args)
    }

    public readMap(...args: unknown[]): unknown {
        return (readMap as (...values: unknown[]) => unknown)(...args)
    }

    public readValue(...args: unknown[]): unknown {
        return (readValue as (...values: unknown[]) => unknown)(...args)
    }

    public readVarint(...args: unknown[]): unknown {
        return (readVarint as (...values: unknown[]) => unknown)(...args)
    }

    public readVideoMetadata(...args: unknown[]): unknown {
        return (readVideoMetadata as (...values: unknown[]) => unknown)(...args)
    }

    public realtimeClient(...args: unknown[]): unknown {
        return (realtimeClient as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public realtimeOn(...args: unknown[]): unknown {
        return (realtimeOn as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public registration(...args: unknown[]): unknown {
        return (registration as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public requestAttestation(...args: unknown[]): unknown {
        return (requestAttestation as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public resolve(...args: unknown[]): unknown {
        return (resolve as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public sessionid(...args: unknown[]): unknown {
        return (sessionid as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setApp(...args: unknown[]): unknown {
        return (setApp as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setCaptchHandler(...args: unknown[]): unknown {
        return (setCaptchaHandler as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setCaptchaHandler(...args: unknown[]): unknown {
        return (setCaptchaHandler as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setCountry(...args: unknown[]): unknown {
        return (setCountry as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setCountryCode(...args: unknown[]): unknown {
        return (setCountryCode as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setCurlOptions(...args: unknown[]): unknown {
        return (setCurlOptions as (...values: unknown[]) => unknown)(...args)
    }

    public setDevice(...args: unknown[]): unknown {
        return (setDevice as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setIgURur(...args: unknown[]): unknown {
        return (setIgURur as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setIgWwwClaim(...args: unknown[]): unknown {
        return (setIgWwwClaim as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setLocale(...args: unknown[]): unknown {
        return (setLocale as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setPublicTransport(...args: unknown[]): unknown {
        return (setPublicTransport as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setPublicUserAgent(...args: unknown[]): unknown {
        return (setPublicUserAgent as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setPushDisabled(...args: unknown[]): unknown {
        return (setPushDisabled as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setRetryConfig(...args: unknown[]): unknown {
        return (setRetryConfig as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setSettings(...args: unknown[]): unknown {
        return (setSettings as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setTimezoneName(...args: unknown[]): unknown {
        return (setTimezoneName as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setTlsVerify(...args: unknown[]): unknown {
        return (setTlsVerify as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setUsdidSettings(...args: unknown[]): unknown {
        return (setUsdidSettings as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setUserAgent(...args: unknown[]): unknown {
        return (setUserAgent as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public setVerify(...args: unknown[]): unknown {
        return (setVerify as (...values: unknown[]) => unknown)(...args)
    }

    public shareCodeFromUrl(...args: unknown[]): unknown {
        return (shareCodeFromUrl as (...values: unknown[]) => unknown)(...args)
    }

    public shareInfo(...args: unknown[]): unknown {
        return (shareInfo as (...values: unknown[]) => unknown)(...args)
    }

    public shareInfoByUrl(...args: unknown[]): unknown {
        return (shareInfoByUrl as (...values: unknown[]) => unknown)(...args)
    }

    public shareInfoUrl(...args: unknown[]): unknown {
        return (shareInfoByUrl as (...values: unknown[]) => unknown)(...args)
    }

    public signedRequest(...args: unknown[]): unknown {
        return (signedRequest as (...values: unknown[]) => unknown)(...args)
    }

    public statusCode(...args: unknown[]): unknown {
        return (statusCode as (...values: unknown[]) => unknown)(...args)
    }

    public storyMusicExtraData(...args: unknown[]): unknown {
        return (storyMusicExtraData as (...values: unknown[]) => unknown)(...args)
    }

    public storyPkFromUrl(...args: unknown[]): unknown {
        return (storyPkFromUrl as (...values: unknown[]) => unknown)(...args)
    }

    public threadIdFromMessageSyncPath(...args: unknown[]): unknown {
        return (threadIdFromMessageSyncPath as (...values: unknown[]) => unknown)(...args)
    }

    public thriftDescriptors(...args: unknown[]): unknown {
        return (thriftDescriptors as (...values: unknown[]) => unknown)(...args)
    }

    public timezoneOffsetForName(...args: unknown[]): unknown {
        return (timezoneOffsetForName as (...values: unknown[]) => unknown)(...args)
    }

    public toThrift(...args: unknown[]): unknown {
        return (toThrift as (...values: unknown[]) => unknown)(...args)
    }

    public totpGenerateCode(...args: unknown[]): unknown {
        return (totpGenerateCode as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public truncateLogText(...args: unknown[]): unknown {
        return (truncateLogText as (...values: unknown[]) => unknown)(...args)
    }

    public usdidGenerate(...args: unknown[]): unknown {
        return (usdidGenerate as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public usdidHeader(...args: unknown[]): unknown {
        return (usdidHeader as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public usdidPublicKeyDer(...args: unknown[]): unknown {
        return (usdidPublicKeyDer as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public usdidRegistrationToken(...args: unknown[]): unknown {
        return (usdidRegistrationToken as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public utcoffset(...args: unknown[]): unknown {
        return (utcoffset as (...values: unknown[]) => unknown)(...args)
    }

    public validateExternalUrl(...args: unknown[]): unknown {
        return (validateExternalUrl as (...values: unknown[]) => unknown)(...args)
    }

    public validateUrlFields(...args: unknown[]): unknown {
        return (validateUrlFields as (...values: unknown[]) => unknown)(...args)
    }

    public vassert(...args: unknown[]): unknown {
        return (vassert as (...values: unknown[]) => unknown)(...args)
    }

    public withCoauthorUserIds(...args: unknown[]): unknown {
        return (withCoauthorUserIds as (...values: unknown[]) => unknown)(...args)
    }

    public withExtraData(...args: unknown[]): unknown {
        return (withExtraData as (...values: unknown[]) => unknown)(this.client, ...args)
    }

    public writeDisconnectPacket(...args: unknown[]): unknown {
        return (writeDisconnectPacket as (...values: unknown[]) => unknown)(...args)
    }

    public writePingreqPacket(...args: unknown[]): unknown {
        return (writePingreqPacket as (...values: unknown[]) => unknown)(...args)
    }

    public writeString(...args: unknown[]): unknown {
        return (writeString as (...values: unknown[]) => unknown)(...args)
    }

    public writeVarbigint(...args: unknown[]): unknown {
        return (writeVarbigint as (...values: unknown[]) => unknown)(...args)
    }

    public writeVarint(...args: unknown[]): unknown {
        return (writeVarint as (...values: unknown[]) => unknown)(...args)
    }

    /** Reference StoryBuilder entrypoint bound to this client context. */
    public buildMain(...args: unknown[]): unknown {
        const clip = args[0] as { path?: string }
        const builder = new StoryBuilder(
            String(clip?.path ?? ''),
            String(args[1] ?? ''),
            [],
            undefined,
            createNodeStoryRenderer()
        )
        return (builder.buildMain as (...values: unknown[]) => unknown)(...args)
    }
}
