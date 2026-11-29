/* Historical parity artifact generated from scripts/compat-aliases.json. */
import type { IGClient } from '../client/IGClient.js'

type CompatGetter =
    | 'account'
    | 'auth'
    | 'authExtra'
    | 'authFlow'
    | 'client'
    | 'collections'
    | 'comments'
    | 'directExtra'
    | 'discovery'
    | 'graphql'
    | 'highlights'
    | 'insights'
    | 'mediaExtras'
    | 'mediaUpload'
    | 'message'
    | 'misc'
    | 'musicUpload'
    | 'notes'
    | 'notifications'
    | 'posts'
    | 'publicApi'
    | 'realtime'
    | 'relationships'
    | 'signupFlow'
    | 'stories'
    | 'threads'
    | 'users'

/** Exposes every reference-style method name over the typed igrafy client. */
export const COMPAT_METHOD_COUNT = 548

/** Resolve a receiver without exposing internal coordinator details. */
const receiverFor = (client: IGClient, getter: CompatGetter): Record<string, unknown> => {
    switch (getter) {
        case 'account':
            return client.account as unknown as Record<string, unknown>
        case 'auth':
            return client.auth as unknown as Record<string, unknown>
        case 'authExtra':
            return client.authExtra as unknown as Record<string, unknown>
        case 'authFlow':
            return client.authFlow as unknown as Record<string, unknown>
        case 'client':
            return client as unknown as Record<string, unknown>
        case 'collections':
            return client.collections as unknown as Record<string, unknown>
        case 'comments':
            return client.comments as unknown as Record<string, unknown>
        case 'directExtra':
            return client.directExtra as unknown as Record<string, unknown>
        case 'discovery':
            return client.discovery as unknown as Record<string, unknown>
        case 'graphql':
            return client.graphql as unknown as Record<string, unknown>
        case 'highlights':
            return client.highlights as unknown as Record<string, unknown>
        case 'insights':
            return client.insights as unknown as Record<string, unknown>
        case 'mediaExtras':
            return client.mediaExtras as unknown as Record<string, unknown>
        case 'mediaUpload':
            return client.mediaUpload as unknown as Record<string, unknown>
        case 'message':
            return client.message as unknown as Record<string, unknown>
        case 'misc':
            return client.misc as unknown as Record<string, unknown>
        case 'musicUpload':
            return client.musicUpload as unknown as Record<string, unknown>
        case 'notes':
            return client.notes as unknown as Record<string, unknown>
        case 'notifications':
            return client.notifications as unknown as Record<string, unknown>
        case 'posts':
            return client.posts as unknown as Record<string, unknown>
        case 'publicApi':
            return client.publicApi as unknown as Record<string, unknown>
        case 'realtime':
            return client.realtime as unknown as Record<string, unknown>
        case 'relationships':
            return client.relationships as unknown as Record<string, unknown>
        case 'signupFlow':
            return client.signupFlow as unknown as Record<string, unknown>
        case 'stories':
            return client.stories as unknown as Record<string, unknown>
        case 'threads':
            return client.threads as unknown as Record<string, unknown>
        case 'users':
            return client.users as unknown as Record<string, unknown>
    }
}

/**
 * Compatibility facade for code written against the reference client.
 *
 * Each method keeps the reference camelCase name, documents the original
 * signature and delegates to the modern coordinator that owns the operation.
 * The modern, strongly typed coordinators remain the recommended API.
 */
export class ReferenceClient {
    private readonly receivers: Record<CompatGetter, Record<string, unknown>>

    public constructor(client: IGClient) {
        this.receivers = Object.fromEntries(
            [
                ...new Set<CompatGetter>([
                    'account',
                    'auth',
                    'authExtra',
                    'authFlow',
                    'client',
                    'collections',
                    'comments',
                    'directExtra',
                    'discovery',
                    'graphql',
                    'highlights',
                    'insights',
                    'mediaExtras',
                    'mediaUpload',
                    'message',
                    'misc',
                    'musicUpload',
                    'notes',
                    'notifications',
                    'posts',
                    'publicApi',
                    'realtime',
                    'relationships',
                    'signupFlow',
                    'stories',
                    'threads',
                    'users'
                ])
            ].map((getter) => [getter, receiverFor(client, getter)])
        ) as Record<CompatGetter, Record<string, unknown>>
    }

    private invoke(
        getter: CompatGetter,
        method: string,
        args: readonly unknown[]
    ): Promise<unknown> {
        const receiver = this.receivers[getter]
        const candidate = receiver[method]
        if (typeof candidate !== 'function') {
            return Promise.reject(
                new Error(`Compatibility target ${getter}.${method} is unavailable`)
            )
        }
        try {
            return Promise.resolve(
                (candidate as (...values: unknown[]) => unknown).apply(receiver, args as unknown[])
            )
        } catch (error) {
            return Promise.reject(error)
        }
    }

    /**
     * Account change picture through the igrafy coordinator layer.
     *
     * Compatibility alias for `account_change_picture`, delegating to `account.changePicture`. Arguments follow the reference signature: `path: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `changePicture`.
     */
    public accountChangePicture(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'changePicture', args)
    }

    /**
     * Convert the current account to a business professional account.
     *
     * Compatibility alias for `account_convert_to_business`, delegating to `misc.convertToBusiness`. Arguments follow the reference signature: `category_id: Union[str, int]`, `should_show_category: bool`, `should_show_public_contacts: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `convertToBusiness`.
     */
    public accountConvertToBusiness(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'convertToBusiness', args)
    }

    /**
     * Convert the current account to a creator professional account.
     *
     * Compatibility alias for `account_convert_to_creator`, delegating to `misc.convertToCreator`. Arguments follow the reference signature: `category_id: Union[str, int]`, `should_show_category: bool`, `should_show_public_contacts: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `convertToCreator`.
     */
    public accountConvertToCreator(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'convertToCreator', args)
    }

    /**
     * Account convert to professional through the igrafy coordinator layer.
     *
     * Compatibility alias for `account_convert_to_professional`, delegating to `misc.convertToProfessional`. Arguments follow the reference signature: `to_account_type: ProfessionalAccountType`, `category_id: Union[str, int]`, `should_show_category: bool`, `should_show_public_contacts: bool`, `entry_point: str`, `creator_destination_migration: bool`, `extra_data: Optional[Dict]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `convertToProfessional`.
     */
    public accountConvertToProfessional(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'convertToProfessional', args)
    }

    /**
     * Account edit through the igrafy coordinator layer.
     *
     * Compatibility alias for `account_edit`, delegating to `account.edit`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `edit`.
     */
    public accountEdit(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'edit', args)
    }

    /**
     * Fetch your account info
     *
     * Compatibility alias for `account_info`, delegating to `account.info`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public accountInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'info', args)
    }

    /**
     * Accounts create through the igrafy coordinator layer.
     *
     * Compatibility alias for `accounts_create`, delegating to `authExtra.signup`. Arguments follow the reference signature: `username: str`, `password: str`, `email: str`, `email_code: str`, `# signup_code phone_number: str`, `phone_code: str`, `# verification_code full_name: str`, `year: int`, `month: int`, `day: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `signup`.
     */
    public accountsCreate(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'signup', args)
    }

    /**
     * Account security info through the igrafy coordinator layer.
     *
     * Compatibility alias for `account_security_info`, delegating to `account.securityInfo`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `securityInfo`.
     */
    public accountSecurityInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'securityInfo', args)
    }

    /**
     * Enable or disable the account's AI-generated content label.
     *
     * Compatibility alias for `account_set_ai_info`, delegating to `misc.setAiInfo`. Arguments follow the reference signature: `enabled: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `setAiInfo`.
     */
    public accountSetAiInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'setAiInfo', args)
    }

    /**
     * Account set biography through the igrafy coordinator layer.
     *
     * Compatibility alias for `account_set_biography`, delegating to `account.setBiography`. Arguments follow the reference signature: `biography: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `setBiography`.
     */
    public accountSetBiography(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'setBiography', args)
    }

    /**
     * Sets your account private
     *
     * Compatibility alias for `account_set_private`, delegating to `account.setPrivate`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `setPrivate`.
     */
    public accountSetPrivate(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'setPrivate', args)
    }

    /**
     * Sets your account public
     *
     * Compatibility alias for `account_set_public`, delegating to `account.setPublic`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `setPublic`.
     */
    public accountSetPublic(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'setPublic', args)
    }

    /**
     * Address book link through the igrafy coordinator layer.
     *
     * Compatibility alias for `address_book_link`, delegating to `relationships.addressBookLink`. Arguments follow the reference signature: `contacts: List[Union[AddressBookContact, dict]]`, `include: Union[str, Sequence[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `addressBookLink`.
     */
    public addressBookLink(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'addressBookLink', args)
    }

    /**
     * Disconnect the uploaded address book from the current account.
     *
     * Compatibility alias for `address_book_unlink`, delegating to `relationships.addressBookUnlink`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `addressBookUnlink`.
     */
    public addressBookUnlink(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'addressBookUnlink', args)
    }

    /**
     * Album configure through the igrafy coordinator layer.
     *
     * Compatibility alias for `album_configure`, delegating to `mediaUpload.albumConfigure`. Arguments follow the reference signature: `childs: List`, `caption: str`, `usertags: Union[List[Usertag], List[List[Usertag]]]`, `location: Location`, `extra_data: Dict[str, object]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `albumConfigure`.
     */
    public albumConfigure(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'albumConfigure', args)
    }

    /**
     * Album download through the igrafy coordinator layer.
     *
     * Compatibility alias for `album_download`, delegating to `mediaExtras.albumDownloadOrigin`. Arguments follow the reference signature: `media_pk: int`, `folder: Path`, `overwrite: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `albumDownloadOrigin`.
     */
    public albumDownload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'albumDownloadOrigin', args)
    }

    /**
     * Album download by urls through the igrafy coordinator layer.
     *
     * Compatibility alias for `album_download_by_urls`, delegating to `mediaExtras.albumDownloadByUrls`. Arguments follow the reference signature: `urls: List[str]`, `folder: Path`, `overwrite: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `albumDownloadByUrls`.
     */
    public albumDownloadByUrls(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'albumDownloadByUrls', args)
    }

    /**
     * Download your album
     *
     * Compatibility alias for `album_download_origin`, delegating to `mediaExtras.albumDownloadOrigin`. Arguments follow the reference signature: `media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `albumDownloadOrigin`.
     */
    public albumDownloadOrigin(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'albumDownloadOrigin', args)
    }

    /**
     * Album upload through the igrafy coordinator layer.
     *
     * Compatibility alias for `album_upload`, delegating to `mediaUpload.albumUpload`. Arguments follow the reference signature: `paths: List[Path]`, `caption: str`, `usertags: Union[List[Usertag], List[List[Usertag]]]`, `location: Location`, `configure_timeout: int`, `configure_handler`, `configure_exception`, `to_story`, `extra_data: Dict[str, object]`, `schedule_at: Optional[Union[int, datetime]]`, `coauthor_user_ids: Optional[List[Union[int, str]]]`, `share_to_facebook: bool`, `share_to_threads: bool`, `fb_destination_id: Optional[str]`, `fb_destination_type: Optional[FbDestinationType]`, `fb_validation_bypass: Optional[List[str]]`, `threads_destination_id: Optional[str]`, `threads_validation_bypass: Optional[List[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `albumUpload`.
     */
    public albumUpload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'albumUpload', args)
    }

    /**
     * Album upload with music through the igrafy coordinator layer.
     *
     * Compatibility alias for `album_upload_with_music`, delegating to `musicUpload.albumUploadWithMusic`. Arguments follow the reference signature: `paths: List[Path]`, `caption: str`, `track: Union[Track, Dict]`, `usertags: Union[List[Usertag], List[List[Usertag]]]`, `location: Location`, `configure_timeout: int`, `configure_handler`, `configure_exception`, `to_story`, `extra_data: Dict[str, object]`, `audio_asset_start_time: Optional[int]`, `overlap_duration: int`, `browse_session_id: Optional[str]`, `alacorn_session_id: Optional[str]`, `schedule_at: Optional[Union[int, datetime]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `albumUploadWithMusic`.
     */
    public albumUploadWithMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'albumUploadWithMusic', args)
    }

    /**
     * Archive medias through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_medias`, delegating to `posts.archiveFeed`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveFeed`.
     */
    public archiveMedias(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'archiveFeed', args)
    }

    /**
     * Archive medias paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_medias_paginated_v1`, delegating to `posts.archiveFeed`. Arguments follow the reference signature: `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveFeed`.
     */
    public archiveMediasPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'archiveFeed', args)
    }

    /**
     * Archive medias v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_medias_v1`, delegating to `posts.archiveFeed`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveFeed`.
     */
    public archiveMediasV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'archiveFeed', args)
    }

    /**
     * Archive stories through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_stories`, delegating to `stories.archiveStories`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveStories`.
     */
    public archiveStories(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'archiveStories', args)
    }

    /**
     * Archive stories v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_stories_v1`, delegating to `stories.archiveStories`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveStories`.
     */
    public archiveStoriesV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'archiveStories', args)
    }

    /**
     * Archive story days through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_story_days`, delegating to `stories.archiveDays`. Arguments follow the reference signature: `amount: int`, `include_memories: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveDays`.
     */
    public archiveStoryDays(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'archiveDays', args)
    }

    /**
     * Archive story days paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_story_days_paginated_v1`, delegating to `stories.archiveDays`. Arguments follow the reference signature: `amount: int`, `end_cursor: str`, `include_memories: bool`, `reel_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveDays`.
     */
    public archiveStoryDaysPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'archiveDays', args)
    }

    /**
     * Archive story days v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `archive_story_days_v1`, delegating to `stories.archiveDays`. Arguments follow the reference signature: `amount: int`, `include_memories: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archiveDays`.
     */
    public archiveStoryDaysV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'archiveDays', args)
    }

    /**
     * Request the server nonce used by the CAA login attestation header.
     *
     * Compatibility alias for `attestation_create_android_keystore`, delegating to `authExtra.attestation`. Arguments follow the reference signature: `key_hash: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `attestation`.
     */
    public attestationCreateAndroidKeystore(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'attestation', args)
    }

    /**
     * Bloks action through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_action`, delegating to `authExtra.bloksAction`. Arguments follow the reference signature: `action: str`, `data: dict`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `bloksAction`.
     */
    public bloksAction(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'bloksAction', args)
    }

    /**
     * Bloks app through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_app`, delegating to `authExtra.bloksAction`. Arguments follow the reference signature: `app: str`, `params: Dict`, `bloks_versioning_id: str`, `login: bool`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `bloksAction`.
     */
    public bloksApp(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'bloksAction', args)
    }

    /**
     * Open the profile-code input screen and obtain its submit context.
     *
     * Compatibility alias for `bloks_ap_two_step_verification_code_entry`, delegating to `authFlow.enterTotpCode`. Arguments follow the reference signature: `context_data: str`, `bloks_versioning_id: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enterTotpCode`.
     */
    public bloksApTwoStepVerificationCodeEntry(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'enterTotpCode', args)
    }

    /**
     * Open the CAA profile-code challenge entrypoint.
     *
     * Compatibility alias for `bloks_ap_two_step_verification_entrypoint`, delegating to `authFlow.twoFactorEntryPoint`. Arguments follow the reference signature: `context_data: str`, `bloks_versioning_id: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `twoFactorEntryPoint`.
     */
    public bloksApTwoStepVerificationEntrypoint(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'twoFactorEntryPoint', args)
    }

    /**
     * Submit the one-time code and return the terminal login response.
     *
     * Compatibility alias for `bloks_ap_two_step_verification_submit_code`, delegating to `authFlow.verifyTwoFactorCode`. Arguments follow the reference signature: `context_data: str`, `code: str`, `bloks_versioning_id: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `verifyTwoFactorCode`.
     */
    public bloksApTwoStepVerificationSubmitCode(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'verifyTwoFactorCode', args)
    }

    /**
     * Bloks async action through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_async_action`, delegating to `authExtra.bloksAction`. Arguments follow the reference signature: `action: str`, `params: Dict`, `bloks_versioning_id: str`, `domain: Optional[str]`, `login: bool`, `extra_headers: Optional[Dict[str, str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `bloksAction`.
     */
    public bloksAsyncAction(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'bloksAction', args)
    }

    /**
     * Run current Android CAA login, including its profile-code challenge.
     *
     * Compatibility alias for `bloks_caa_login`, delegating to `authFlow.caaLogin`. Arguments follow the reference signature: `username: str`, `password: Optional[str]`, `prepare: bool`, `domain: str`, `verification_code: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaLogin`.
     */
    public bloksCaaLogin(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'caaLogin', args)
    }

    /**
     * Perform the CAA OAuth token preflight sent before credentials.
     *
     * Compatibility alias for `bloks_caa_login_oauth_token_fetch`, delegating to `authFlow.caaOAuthTokenFetch`. Arguments follow the reference signature: `username: str`, `waterfall_id: str`, `offline_experiment_group: str`, `bloks_versioning_id: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaOAuthTokenFetch`.
     */
    public bloksCaaLoginOauthTokenFetch(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'caaOAuthTokenFetch', args)
    }

    /**
     * Run the ordered device and CAA preflight needed before login.
     *
     * Compatibility alias for `bloks_caa_login_prepare`, delegating to `authFlow.caaLoginPrepare`. Arguments follow the reference signature: `username: str`, `domain: Optional[str]`, `waterfall_id: str`, `offline_experiment_group: str`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaLoginPrepare`.
     */
    public bloksCaaLoginPrepare(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'caaLoginPrepare', args)
    }

    /**
     * Open the CAA login homepage and retain its server-issued aac.
     *
     * Compatibility alias for `bloks_caa_login_process_client_data`, delegating to `authFlow.caaProcessClientData`. Arguments follow the reference signature: `waterfall_id: str`, `offline_experiment_group: str`, `bloks_versioning_id: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaProcessClientData`.
     */
    public bloksCaaLoginProcessClientData(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'caaProcessClientData', args)
    }

    /**
     * Bloks caa login send request through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_caa_login_send_request`, delegating to `authFlow.caaLoginSendRequest`. Arguments follow the reference signature: `password: str`, `username: str`, `login_attempt_count: int`, `try_num: int`, `waterfall_id: str`, `offline_experiment_group: str`, `bloks_versioning_id: str`, `domain: Optional[str]`, `auto_prepare: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaLoginSendRequest`.
     */
    public bloksCaaLoginSendRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'caaLoginSendRequest', args)
    }

    /**
     * Drive the CAA profile-code challenge through its terminal step.
     *
     * Compatibility alias for `bloks_caa_resolve_two_step_verification`, delegating to `authFlow.caaResolveTwoFactor`. Arguments follow the reference signature: `send_result: Dict`, `verification_code: str`, `domain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaResolveTwoFactor`.
     */
    public bloksCaaResolveTwoStepVerification(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'caaResolveTwoFactor', args)
    }

    /**
     * Bloks challenge take challenge through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_challenge_take_challenge`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `challenge_context: str`, `choice: Optional[int]`, `has_follow_up_screens: int`, `extra_data: Optional[Dict[str, Any]]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public bloksChallengeTakeChallenge(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Bloks change password through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_change_password`, delegating to `account.changePassword`. Arguments follow the reference signature: `password: str`, `challenge_context: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `changePassword`.
     */
    public bloksChangePassword(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'changePassword', args)
    }

    /**
     * Bloks fxcal link reels share through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_fxcal_link_reels_share`, delegating to `authExtra.bloksAction`. Arguments follow the reference signature: `flow: str`, `logging_event: str`, `cds_client_value: int`, `opaque_verified_native_auth_data: Optional[str]`, `native_auth_data: Optional[List[Dict[str, Any]]]`, `account_type: int`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `bloksAction`.
     */
    public bloksFxcalLinkReelsShare(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'bloksAction', args)
    }

    /**
     * Bloks graphql app through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_graphql_app`, delegating to `authExtra.bloksAction`. Arguments follow the reference signature: `app: str`, `params: Dict`, `client_doc_id: str`, `bloks_versioning_id: str`, `domain: str`, `infra_device_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `bloksAction`.
     */
    public bloksGraphqlApp(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'bloksAction', args)
    }

    /**
     * Bloks two step verification enter backup code through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_two_step_verification_enter_backup_code`, delegating to `authFlow.enterBackupCode`. Arguments follow the reference signature: `two_step_verification_context: str`, `flow_source: str`, `screen_id: Optional[str]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enterBackupCode`.
     */
    public bloksTwoStepVerificationEnterBackupCode(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'enterBackupCode', args)
    }

    /**
     * Bloks two step verification enter totp code through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_two_step_verification_enter_totp_code`, delegating to `authFlow.enterTotpCode`. Arguments follow the reference signature: `two_step_verification_context: str`, `flow_source: str`, `screen_id: Optional[str]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enterTotpCode`.
     */
    public bloksTwoStepVerificationEnterTotpCode(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'enterTotpCode', args)
    }

    /**
     * Bloks two step verification entrypoint through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_two_step_verification_entrypoint`, delegating to `authFlow.twoFactorEntryPoint`. Arguments follow the reference signature: `two_step_verification_context: str`, `flow_source: str`, `should_fallback_to_sms: bool`, `screen_id: Optional[str]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `twoFactorEntryPoint`.
     */
    public bloksTwoStepVerificationEntrypoint(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'twoFactorEntryPoint', args)
    }

    /**
     * Bloks two step verification method picker through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_two_step_verification_method_picker`, delegating to `authFlow.twoFactorMethodPicker`. Arguments follow the reference signature: `two_step_verification_context: str`, `flow_source: str`, `should_fallback_to_sms: bool`, `screen_id: Optional[str]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `twoFactorMethodPicker`.
     */
    public bloksTwoStepVerificationMethodPicker(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'twoFactorMethodPicker', args)
    }

    /**
     * Bloks two step verification select method through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_two_step_verification_select_method`, delegating to `authFlow.selectTwoFactorMethod`. Arguments follow the reference signature: `two_step_verification_context: str`, `selected_method: str`, `flow_source: str`, `should_fallback_to_sms: bool`, `latency_qpl_marker_id: Optional[int]`, `latency_qpl_instance_id: Optional[int]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `selectTwoFactorMethod`.
     */
    public bloksTwoStepVerificationSelectMethod(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'selectTwoFactorMethod', args)
    }

    /**
     * Bloks two step verification verify code through the igrafy coordinator layer.
     *
     * Compatibility alias for `bloks_two_step_verification_verify_code`, delegating to `authFlow.verifyTwoFactorCode`. Arguments follow the reference signature: `two_step_verification_context: str`, `code: str`, `challenge: str`, `flow_source: str`, `should_trust_device: bool`, `should_fallback_to_sms: bool`, `auth_secure_device_id: str`, `block_store_machine_id: str`, `latency_qpl_marker_id: Optional[int]`, `latency_qpl_instance_id: Optional[int]`, `bloks_versioning_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `verifyTwoFactorCode`.
     */
    public bloksTwoStepVerificationVerifyCode(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'verifyTwoFactorCode', args)
    }

    /**
     * Caa reg async action through the igrafy coordinator layer.
     *
     * Compatibility alias for `caa_reg_async_action`, delegating to `signupFlow.caaRegAsyncAction`. Arguments follow the reference signature: `action: str`, `state: Optional[Dict]`, `current_step: int`, `client_input_params: Optional[Dict]`, `server_params: Optional[Dict]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaRegAsyncAction`.
     */
    public caaRegAsyncAction(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'caaRegAsyncAction', args)
    }

    /**
     * Caa reg graphql through the igrafy coordinator layer.
     *
     * Compatibility alias for `caa_reg_graphql`, delegating to `signupFlow.caaRegGraphql`. Arguments follow the reference signature: `app: str`, `state: Optional[Dict]`, `current_step: int`, `client_input_params: Optional[Dict]`, `server_params: Optional[Dict]`, `client_doc_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `caaRegGraphql`.
     */
    public caaRegGraphql(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'caaRegGraphql', args)
    }

    /**
     * Chaining through the igrafy coordinator layer.
     *
     * Compatibility alias for `chaining`, delegating to `users.suggested`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `suggested`.
     */
    public chaining(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'suggested', args)
    }

    /**
     * Challenge api through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_api`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `data`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeApi(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Acknowledge a pending Bloks redirect checkpoint after manual approval.
     *
     * Compatibility alias for `challenge_bloks_redirect_dismiss`, delegating to `signupFlow.challengeBloksRedirectDismiss`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeBloksRedirectDismiss`.
     */
    public challengeBloksRedirectDismiss(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'challengeBloksRedirectDismiss', args)
    }

    /**
     * Challenge captcha through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_captcha`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `challenge_json_data`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeCaptcha(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Challenge code or raised through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_code_or_raised`, delegating to `signupFlow.challengeCodeOrRaised`. Arguments follow the reference signature: `choice: ChallengeChoice`, `wait_seconds: int`, `attempts: int`, `challenge_url: str`, `sessionid: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeCodeOrRaised`.
     */
    public challengeCodeOrRaised(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'challengeCodeOrRaised', args)
    }

    /**
     * Challenge flow through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_flow`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `data`, `phone_number: str`, `username: str`, `wait_seconds: Optional[int]`, `attempts: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeFlow(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Start challenge resolve
     *
     * Compatibility alias for `challenge_resolve`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `last_json: Dict`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeResolve(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Challenge resolve contact form through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_resolve_contact_form`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `challenge_url: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeResolveContactForm(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Challenge resolve simple through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_resolve_simple`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `challenge_url: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeResolveSimple(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Challenge submit phone number through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_submit_phone_number`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `data`, `phone_number`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeSubmitPhoneNumber(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Challenge verify sms captcha through the igrafy coordinator layer.
     *
     * Compatibility alias for `challenge_verify_sms_captcha`, delegating to `authExtra.challengeResolve`. Arguments follow the reference signature: `data`, `security_code`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `challengeResolve`.
     */
    public challengeVerifySmsCaptcha(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'challengeResolve', args)
    }

    /**
     * Change password through the igrafy coordinator layer.
     *
     * Compatibility alias for `change_password`, delegating to `account.changePassword`. Arguments follow the reference signature: `old_password: str`, `new_password: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `changePassword`.
     */
    public changePassword(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'changePassword', args)
    }

    /**
     * Check age eligibility through the igrafy coordinator layer.
     *
     * Compatibility alias for `check_age_eligibility`, delegating to `signupFlow.checkAgeEligibility`. Arguments follow the reference signature: `year`, `month`, `day`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkAgeEligibility`.
     */
    public checkAgeEligibility(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'checkAgeEligibility', args)
    }

    /**
     * Enter code from email
     *
     * Compatibility alias for `check_confirmation_code`, delegating to `signupFlow.checkConfirmationCode`. Arguments follow the reference signature: `email`, `code`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkConfirmationCode`.
     */
    public checkConfirmationCode(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'checkConfirmationCode', args)
    }

    /**
     * Check available (free, not registered) email
     *
     * Compatibility alias for `check_email`, delegating to `signupFlow.checkEmail`. Arguments follow the reference signature: `email`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkEmail`.
     */
    public checkEmail(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'checkEmail', args)
    }

    /**
     * Check phone number through the igrafy coordinator layer.
     *
     * Compatibility alias for `check_phone_number`, delegating to `signupFlow.checkPhoneNumber`. Arguments follow the reference signature: `phone_number: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkPhoneNumber`.
     */
    public checkPhoneNumber(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'checkPhoneNumber', args)
    }

    /**
     * Check username through the igrafy coordinator layer.
     *
     * Compatibility alias for `check_username`, delegating to `signupFlow.checkUsername`. Arguments follow the reference signature: `username`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkUsername`.
     */
    public checkUsername(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'checkUsername', args)
    }

    /**
     * Clip configure through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_configure`, delegating to `mediaUpload.clipConfigure`. Arguments follow the reference signature: `upload_id: str`, `thumbnail: Path`, `width: int`, `height: int`, `duration: int`, `caption: str`, `usertags: List[Usertag]`, `location: Location`, `feed_show: Optional[str]`, `extra_data: Dict[str, str]`, `show_preview_in_feed: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipConfigure`.
     */
    public clipConfigure(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'clipConfigure', args)
    }

    /**
     * Clip download through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_download`, delegating to `mediaExtras.videoDownloadByUrl`. Arguments follow the reference signature: `media_pk: int`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoDownloadByUrl`.
     */
    public clipDownload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'videoDownloadByUrl', args)
    }

    /**
     * Clip download by url through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_download_by_url`, delegating to `mediaExtras.videoDownloadByUrl`. Arguments follow the reference signature: `url: str`, `filename: str`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoDownloadByUrl`.
     */
    public clipDownloadByUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'videoDownloadByUrl', args)
    }

    /**
     * Clip info for creation through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_info_for_creation`, delegating to `mediaExtras.clipInfoForCreation`. Arguments follow the reference signature: `device_status: Optional[Dict[str, object]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipInfoForCreation`.
     */
    public clipInfoForCreation(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipInfoForCreation', args)
    }

    /**
     * Get Reel topic catalog items accepted by clip_upload(..., topics=...).
     *
     * Compatibility alias for `clip_interest_topics`, delegating to `mediaExtras.clipInterestTopics`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipInterestTopics`.
     */
    public clipInterestTopics(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipInterestTopics', args)
    }

    /**
     * Clip mashup info through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_mashup_info`, delegating to `mediaExtras.clipMashupInfo`. Arguments follow the reference signature: `media_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipMashupInfo`.
     */
    public clipMashupInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipMashupInfo', args)
    }

    /**
     * Clip pin through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_pin`, delegating to `posts.pin`. Arguments follow the reference signature: `media_pk: str`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pin`.
     */
    public clipPin(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'pin', args)
    }

    /**
     * Clip seen through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_seen`, delegating to `posts.seen`. Arguments follow the reference signature: `media_ids: List[str]`, `blend_media_ids: Optional[List[str]]`, `progress: Optional[Sequence[tuple[str, int]]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `seen`.
     */
    public clipSeen(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'seen', args)
    }

    /**
     * Clip share to fb config through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_share_to_fb_config`, delegating to `mediaExtras.clipShareToFbConfig`. Arguments follow the reference signature: `device_status: Optional[Dict[str, object]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipShareToFbConfig`.
     */
    public clipShareToFbConfig(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipShareToFbConfig', args)
    }

    /**
     * Clip share to fb destination through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_share_to_fb_destination`, delegating to `mediaExtras.clipShareToFbDestination`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`, `destination_id: Optional[str]`, `destination_type: Optional[FbDestinationType]`, `destination_audience_type: Optional[str]`, `validation_check_bypass: Optional[Union[bool, List[str], str]]`, `use_unified_config: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipShareToFbDestination`.
     */
    public clipShareToFbDestination(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipShareToFbDestination', args)
    }

    /**
     * Clip share to fb extra data through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_share_to_fb_extra_data`, delegating to `mediaExtras.clipShareToFbExtraData`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`, `destination_id: Optional[str]`, `destination_type: Optional[FbDestinationType]`, `destination_audience_type: Optional[str]`, `xpost_surface: str`, `validation_check_bypass: Optional[Union[bool, List[str], str]]`, `attempt_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipShareToFbExtraData`.
     */
    public clipShareToFbExtraData(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipShareToFbExtraData', args)
    }

    /**
     * Get the Android cross-posting unified config used by the Reel composer.
     *
     * Compatibility alias for `clip_share_to_fb_unified_config`, delegating to `mediaExtras.clipShareToFbUnifiedConfig`. Arguments follow the reference signature: `crosspost_app_surface_list: Optional[List[Dict[str, str]]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipShareToFbUnifiedConfig`.
     */
    public clipShareToFbUnifiedConfig(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipShareToFbUnifiedConfig', args)
    }

    /**
     * Clip share to fb unified destination through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_share_to_fb_unified_destination`, delegating to `mediaExtras.clipShareToFbUnifiedDestination`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipShareToFbUnifiedDestination`.
     */
    public clipShareToFbUnifiedDestination(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipShareToFbUnifiedDestination', args)
    }

    /**
     * Check whether Reel creation preflight reports Trial Reels enabled.
     *
     * Compatibility alias for `clip_trial_eligible`, delegating to `mediaExtras.clipTrialEligible`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipTrialEligible`.
     */
    public clipTrialEligible(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'clipTrialEligible', args)
    }

    /**
     * Unpin Reel from the Reels tab/profile Reels grid
     *
     * Compatibility alias for `clip_unpin`, delegating to `posts.unpin`. Arguments follow the reference signature: `media_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unpin`.
     */
    public clipUnpin(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'unpin', args)
    }

    /**
     * Clip upload through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_upload`, delegating to `mediaUpload.clipUpload`. Arguments follow the reference signature: `path: Path`, `caption: str`, `thumbnail: Path`, `usertags: List[Usertag]`, `location: Location`, `configure_timeout: int`, `feed_show: Optional[str]`, `extra_data: Dict[str, object]`, `trial: bool`, `trial_graduation_strategy: str`, `share_to_facebook: bool`, `fb_destination_id: Optional[str]`, `fb_destination_type: Optional[FbDestinationType]`, `fb_destination_audience_type: Optional[str]`, `fb_xpost_surface: str`, `fb_validation_check_bypass: Optional[Union[bool, List[str], str]]`, `topics: Optional[List[Union[str, int]]]`, `show_preview_in_feed: bool`, `share_to_threads: bool`, `threads_destination_id: Optional[str]`, `threads_validation_bypass: Optional[List[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipUpload`.
     */
    public clipUpload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'clipUpload', args)
    }

    /**
     * Clip upload as reel with music through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_upload_as_reel_with_music`, delegating to `musicUpload.clipUploadAsReelWithMusic`. Arguments follow the reference signature: `path: Path`, `caption: str`, `track: Track`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipUploadAsReelWithMusic`.
     */
    public clipUploadAsReelWithMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'clipUploadAsReelWithMusic', args)
    }

    /**
     * Clip upload with music through the igrafy coordinator layer.
     *
     * Compatibility alias for `clip_upload_with_music`, delegating to `musicUpload.clipUploadWithMusic`. Arguments follow the reference signature: `path: Path`, `caption: str`, `track: Union[Track, Dict]`, `thumbnail: Path`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, object]`, `audio_asset_start_time: Optional[int]`, `overlap_duration: int`, `original_volume: float`, `music_volume: float`, `product: MUSIC_PRODUCT`, `alacorn_session_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipUploadWithMusic`.
     */
    public clipUploadWithMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'clipUploadWithMusic', args)
    }

    /**
     * Add to Close Friends List
     *
     * Compatibility alias for `close_friend_add`, delegating to `users.closeFriend`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `closeFriend`.
     */
    public closeFriendAdd(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'closeFriend', [...args, true])
    }

    /**
     * Remove from Close Friends List
     *
     * Compatibility alias for `close_friend_remove`, delegating to `users.closeFriend`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `closeFriend`.
     */
    public closeFriendRemove(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'closeFriend', [...args, false])
    }

    /**
     * Collection medias through the igrafy coordinator layer.
     *
     * Compatibility alias for `collection_medias`, delegating to `collections.medias`. Arguments follow the reference signature: `collection_pk: str`, `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public collectionMedias(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * Collection medias by name through the igrafy coordinator layer.
     *
     * Compatibility alias for `collection_medias_by_name`, delegating to `misc.collectionMediasByName`. Arguments follow the reference signature: `name: str`, `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `collectionMediasByName`.
     */
    public collectionMediasByName(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'collectionMediasByName', args)
    }

    /**
     * Collection medias v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `collection_medias_v1`, delegating to `misc.collectionMediasV1`. Arguments follow the reference signature: `collection_pk: str`, `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `collectionMediasV1`.
     */
    public collectionMediasV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'collectionMediasV1', args)
    }

    /**
     * Collection medias v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `collection_medias_v1_chunk`, delegating to `misc.collectionMediasV1`. Arguments follow the reference signature: `collection_pk: str`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `collectionMediasV1`.
     */
    public collectionMediasV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'collectionMediasV1', args)
    }

    /**
     * Collection pk by name through the igrafy coordinator layer.
     *
     * Compatibility alias for `collection_pk_by_name`, delegating to `collections.pkByName`. Arguments follow the reference signature: `name: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pkByName`.
     */
    public collectionPkByName(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'pkByName', args)
    }

    /**
     * Get collections
     *
     * Compatibility alias for `collections`, delegating to `collections.list`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public collections(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'list', args)
    }

    /**
     * Comment bulk delete through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_bulk_delete`, delegating to `comments.bulkDelete`. Arguments follow the reference signature: `media_id: str`, `comment_pks: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `bulkDelete`.
     */
    public commentBulkDelete(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'bulkDelete', args)
    }

    /**
     * Comment like through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_like`, delegating to `comments.like`. Arguments follow the reference signature: `comment_pk: int`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `like`.
     */
    public commentLike(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'like', args)
    }

    /**
     * Get users who liked a comment through the private mobile API.
     *
     * Compatibility alias for `comment_likers`, delegating to `comments.likers`. Arguments follow the reference signature: `comment_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public commentLikers(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'likers', args)
    }

    /**
     * Comment likers gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_likers_gql`, delegating to `comments.likers`. Arguments follow the reference signature: `comment_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public commentLikersGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'likers', args)
    }

    /**
     * Comment likers gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_likers_gql_chunk`, delegating to `comments.likers`. Arguments follow the reference signature: `comment_pk: str`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public commentLikersGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'likers', args)
    }

    /**
     * Get users who liked a comment through the private mobile API.
     *
     * Compatibility alias for `comment_likers_v1`, delegating to `comments.likers`. Arguments follow the reference signature: `comment_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public commentLikersV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'likers', args)
    }

    /**
     * Comment pin through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_pin`, delegating to `comments.pin`. Arguments follow the reference signature: `media_id: str`, `comment_pk: int`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pin`.
     */
    public commentPin(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'pin', args)
    }

    /**
     * Comment unlike through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_unlike`, delegating to `comments.unlike`. Arguments follow the reference signature: `comment_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unlike`.
     */
    public commentUnlike(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'unlike', args)
    }

    /**
     * Comment unpin through the igrafy coordinator layer.
     *
     * Compatibility alias for `comment_unpin`, delegating to `comments.unpin`. Arguments follow the reference signature: `media_id: str`, `comment_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unpin`.
     */
    public commentUnpin(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'unpin', args)
    }

    /**
     * Confirm email through the igrafy coordinator layer.
     *
     * Compatibility alias for `confirm_email`, delegating to `account.confirmEmail`. Arguments follow the reference signature: `email: str`, `code: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `confirmEmail`.
     */
    public confirmEmail(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'confirmEmail', args)
    }

    /**
     * Confirm phone number through the igrafy coordinator layer.
     *
     * Compatibility alias for `confirm_phone_number`, delegating to `account.confirmPhone`. Arguments follow the reference signature: `phone_number: str`, `code: str`, `has_sms_consent: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `confirmPhone`.
     */
    public confirmPhoneNumber(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'confirmPhone', args)
    }

    /**
     * Create music note through the igrafy coordinator layer.
     *
     * Compatibility alias for `create_music_note`, delegating to `notes.create`. Arguments follow the reference signature: `track: Union[Track, Dict]`, `text: str`, `audience: NoteAudience`, `start_time: Optional[int]`, `duration: int`, `browse_session_id: Optional[str]`, `alacorn_session_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `create`.
     */
    public createMusicNote(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'create', args)
    }

    /**
     * Create note through the igrafy coordinator layer.
     *
     * Compatibility alias for `create_note`, delegating to `notes.create`. Arguments follow the reference signature: `text: str`, `audience: NoteAudience`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `create`.
     */
    public createNote(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'create', args)
    }

    /**
     * Create a linked additional profile, leaving this client's session unchanged.
     *
     * Compatibility alias for `create_secondary_account`, delegating to `relationships.createSecondaryAccount`. Arguments follow the reference signature: `username: str`, `link_to_main_account: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `createSecondaryAccount`.
     */
    public createSecondaryAccount(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'createSecondaryAccount', args)
    }

    /**
     * Creator info through the igrafy coordinator layer.
     *
     * Compatibility alias for `creator_info`, delegating to `users.creatorInfo`. Arguments follow the reference signature: `user_id: str`, `entry_point: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `creatorInfo`.
     */
    public creatorInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'creatorInfo', args)
    }

    /**
     * Delete note through the igrafy coordinator layer.
     *
     * Compatibility alias for `delete_note`, delegating to `notes.delete`. Arguments follow the reference signature: `note_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `delete`.
     */
    public deleteNote(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'delete', args)
    }

    /**
     * Getting active presences in Direct
     *
     * Compatibility alias for `direct_active_presence`, delegating to `threads.activePresence`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `activePresence`.
     */
    public directActivePresence(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'activePresence', args)
    }

    /**
     * Direct answer through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_answer`, delegating to `message.sendReply`. Arguments follow the reference signature: `thread_id: int`, `text: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendReply`.
     */
    public directAnswer(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendReply', args)
    }

    /**
     * Direct channels through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_channels`, delegating to `threads.channels`. Arguments follow the reference signature: `user_id: Optional[int]`, `thread_subtypes: Optional[List[int]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `channels`.
     */
    public directChannels(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'channels', args)
    }

    /**
     * Direct delete reaction through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_delete_reaction`, delegating to `directExtra.deleteReaction`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`, `emoji: str`, `client_context: Optional[str]`, `action_source: str`, `target_item_type: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `deleteReaction`.
     */
    public directDeleteReaction(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'deleteReaction', args)
    }

    /**
     * Check whether the account's Direct inbox has upgraded interop messaging.
     *
     * Compatibility alias for `direct_has_interop_upgraded`, delegating to `threads.hasInteropUpgraded`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hasInteropUpgraded`.
     */
    public directHasInteropUpgraded(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'hasInteropUpgraded', args)
    }

    /**
     * Direct media through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_media`, delegating to `threads.media`. Arguments follow the reference signature: `thread_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `media`.
     */
    public directMedia(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'media', args)
    }

    /**
     * Direct media share through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_media_share`, delegating to `directExtra.shareMedia`. Arguments follow the reference signature: `media_id: str`, `user_ids: List[int]`, `thread_ids: List[int]`, `send_attribute: SEND_ATTRIBUTE_MEDIA`, `media_type: DirectMediaType`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareMedia`.
     */
    public directMediaShare(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'shareMedia', args)
    }

    /**
     * Direct message through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_message`, delegating to `threads.message`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `message`.
     */
    public directMessage(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'message', args)
    }

    /**
     * Direct message delete through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_message_delete`, delegating to `message.unsend`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unsend`.
     */
    public directMessageDelete(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'unsend', args)
    }

    /**
     * Like a Direct message item with a heart reaction.
     *
     * Compatibility alias for `direct_message_like`, delegating to `directExtra.likeMessage`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`, `client_context: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likeMessage`.
     */
    public directMessageLike(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'likeMessage', args)
    }

    /**
     * Direct messages through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_messages`, delegating to `threads.messages`. Arguments follow the reference signature: `thread_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `messages`.
     */
    public directMessages(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'messages', args)
    }

    /**
     * Direct messages chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_messages_chunk`, delegating to `threads.messagesChunk`. Arguments follow the reference signature: `thread_id: int`, `amount: int`, `cursor: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `messagesChunk`.
     */
    public directMessagesChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'messagesChunk', args)
    }

    /**
     * Direct message search through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_message_search`, delegating to `threads.messageSearch`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `messageSearch`.
     */
    public directMessageSearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'messageSearch', args)
    }

    /**
     * Direct message seen through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_message_seen`, delegating to `message.sendSeen`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendSeen`.
     */
    public directMessageSeen(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendSeen', args)
    }

    /**
     * Remove the current user's heart reaction from a Direct message item.
     *
     * Compatibility alias for `direct_message_unlike`, delegating to `directExtra.unlikeMessage`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`, `client_context: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unlikeMessage`.
     */
    public directMessageUnlike(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'unlikeMessage', args)
    }

    /**
     * Direct message unsend through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_message_unsend`, delegating to `message.unsend`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unsend`.
     */
    public directMessageUnsend(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'unsend', args)
    }

    /**
     * Direct pending approve through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_pending_approve`, delegating to `threads.pendingApprove`. Arguments follow the reference signature: `thread_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pendingApprove`.
     */
    public directPendingApprove(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'pendingApprove', args)
    }

    /**
     * Direct pending chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_pending_chunk`, delegating to `threads.pendingChunk`. Arguments follow the reference signature: `cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pendingChunk`.
     */
    public directPendingChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'pendingChunk', args)
    }

    /**
     * Direct pending inbox through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_pending_inbox`, delegating to `threads.pendingInbox`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pendingInbox`.
     */
    public directPendingInbox(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'pendingInbox', args)
    }

    /**
     * Direct pending requests preview through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_pending_requests_preview`, delegating to `threads.pendingRequestsPreview`. Arguments follow the reference signature: `pending_inbox_filters: Optional[List[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pendingRequestsPreview`.
     */
    public directPendingRequestsPreview(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'pendingRequestsPreview', args)
    }

    /**
     * Direct profile share through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_profile_share`, delegating to `directExtra.shareProfile`. Arguments follow the reference signature: `user_id: str`, `user_ids: List[int]`, `thread_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareProfile`.
     */
    public directProfileShare(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'shareProfile', args)
    }

    /**
     * Direct request approve through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_request_approve`, delegating to `threads.requestApprove`. Arguments follow the reference signature: `thread_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `requestApprove`.
     */
    public directRequestApprove(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'requestApprove', args)
    }

    /**
     * Direct requests through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_requests`, delegating to `threads.requests`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `requests`.
     */
    public directRequests(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'requests', args)
    }

    /**
     * Direct search through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_search`, delegating to `threads.search`. Arguments follow the reference signature: `query: str`, `mode: SEARCH_MODE`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `search`.
     */
    public directSearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'search', args)
    }

    /**
     * Direct search gen ai bots through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_search_gen_ai_bots`, delegating to `threads.searchGenAiBots`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchGenAiBots`.
     */
    public directSearchGenAiBots(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'searchGenAiBots', args)
    }

    /**
     * Direct send through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send`, delegating to `message.send`. Arguments follow the reference signature: `text: str`, `user_ids: List[int]`, `thread_ids: List[int]`, `send_attribute: SEND_ATTRIBUTE`, `reply_to_message: Optional[DirectMessage]`, `nav_chain: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `send`.
     */
    public directSend(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'send', args)
    }

    /**
     * Direct send cutout sticker through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send_cutout_sticker`, delegating to `message.sendCutoutSticker`. Arguments follow the reference signature: `sticker_pk: str`, `user_ids: List[int]`, `thread_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendCutoutSticker`.
     */
    public directSendCutoutSticker(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendCutoutSticker', args)
    }

    /**
     * Direct send file through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send_file`, delegating to `message.send`. Arguments follow the reference signature: `path: Path`, `user_ids: List[int]`, `thread_ids: List[int]`, `content_type: DirectMediaType`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `send`.
     */
    public directSendFile(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'send', args)
    }

    /**
     * Direct send photo through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send_photo`, delegating to `message.sendImageFromFile`. Arguments follow the reference signature: `path: Path`, `user_ids: List[int]`, `thread_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendImageFromFile`.
     */
    public directSendPhoto(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendImageFromFile', args)
    }

    /**
     * Direct send reaction through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send_reaction`, delegating to `message.sendReaction`. Arguments follow the reference signature: `thread_id: int`, `message_id: int`, `emoji: str`, `client_context: Optional[str]`, `action_source: str`, `target_item_type: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendReaction`.
     */
    public directSendReaction(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendReaction', args)
    }

    /**
     * Direct send seen through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send_seen`, delegating to `message.sendSeen`. Arguments follow the reference signature: `thread_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendSeen`.
     */
    public directSendSeen(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendSeen', args)
    }

    /**
     * Direct send video through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_send_video`, delegating to `message.sendVideoFromFile`. Arguments follow the reference signature: `path: Path`, `user_ids: List[int]`, `thread_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendVideoFromFile`.
     */
    public directSendVideo(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendVideoFromFile', args)
    }

    /**
     * Send a voice (audio) DM to a list of users or threads.
     *
     * Compatibility alias for `direct_send_voice`, delegating to `message.sendAudioFromFile`. Arguments follow the reference signature: `path: Path`, `user_ids: List[int]`, `thread_ids: List[int]`, `waveform: Optional[List[float]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendAudioFromFile`.
     */
    public directSendVoice(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendAudioFromFile', args)
    }

    /**
     * Direct set e2ee eligibility through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_set_e2ee_eligibility`, delegating to `threads.setE2eeEligibility`. Arguments follow the reference signature: `e2ee_eligibility: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `setE2eeEligibility`.
     */
    public directSetE2eeEligibility(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'setE2eeEligibility', args)
    }

    /**
     * Direct spam chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_spam_chunk`, delegating to `threads.spamChunk`. Arguments follow the reference signature: `cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `spamChunk`.
     */
    public directSpamChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'spamChunk', args)
    }

    /**
     * Direct spam inbox through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_spam_inbox`, delegating to `threads.spamInbox`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `spamInbox`.
     */
    public directSpamInbox(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'spamInbox', args)
    }

    /**
     * Direct story share through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_story_share`, delegating to `directExtra.shareStory`. Arguments follow the reference signature: `story_id: str`, `user_ids: List[int]`, `thread_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareStory`.
     */
    public directStoryShare(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'shareStory', args)
    }

    /**
     * Direct thread through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread`, delegating to `threads.thread`. Arguments follow the reference signature: `thread_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `thread`.
     */
    public directThread(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'thread', args)
    }

    /**
     * Direct thread add users through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_add_users`, delegating to `threads.addUsers`. Arguments follow the reference signature: `thread_id: int`, `user_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `addUsers`.
     */
    public directThreadAddUsers(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'addUsers', args)
    }

    /**
     * Direct thread by participants through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_by_participants`, delegating to `threads.threadByParticipants`. Arguments follow the reference signature: `user_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `threadByParticipants`.
     */
    public directThreadByParticipants(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'threadByParticipants', args)
    }

    /**
     * Direct thread chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_chunk`, delegating to `threads.threadChunk`. Arguments follow the reference signature: `thread_id: int`, `amount: int`, `cursor: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `threadChunk`.
     */
    public directThreadChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'threadChunk', args)
    }

    /**
     * Direct thread create through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_create`, delegating to `directExtra.createThread`. Arguments follow the reference signature: `user_ids: List[int]`, `title: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `createThread`.
     */
    public directThreadCreate(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'createThread', args)
    }

    /**
     * Direct thread hide through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_hide`, delegating to `directExtra.hideThread`. Arguments follow the reference signature: `thread_id: int`, `move_to_spam: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hideThread`.
     */
    public directThreadHide(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'hideThread', args)
    }

    /**
     * Direct thread mark unread through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_mark_unread`, delegating to `message.markUnread`. Arguments follow the reference signature: `thread_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `markUnread`.
     */
    public directThreadMarkUnread(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'markUnread', args)
    }

    /**
     * Direct thread mute through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_mute`, delegating to `directExtra.muteThread`. Arguments follow the reference signature: `thread_id: int`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `muteThread`.
     */
    public directThreadMute(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'muteThread', args)
    }

    /**
     * Direct thread mute video call through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_mute_video_call`, delegating to `threads.muteVideoCall`. Arguments follow the reference signature: `thread_id: int`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `muteVideoCall`.
     */
    public directThreadMuteVideoCall(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'muteVideoCall', args)
    }

    /**
     * Direct threads through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_threads`, delegating to `threads.threads`. Arguments follow the reference signature: `amount: int`, `selected_filter: Optional[SELECTED_FILTER]`, `box: Optional[BOX]`, `thread_message_limit: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `threads`.
     */
    public directThreads(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'threads', args)
    }

    /**
     * Direct threads chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_threads_chunk`, delegating to `threads.threadsChunk`. Arguments follow the reference signature: `selected_filter: Optional[SELECTED_FILTER]`, `box: Optional[BOX]`, `thread_message_limit: Optional[int]`, `cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `threadsChunk`.
     */
    public directThreadsChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'threadsChunk', args)
    }

    /**
     * Direct thread unmute through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_unmute`, delegating to `directExtra.unmuteThread`. Arguments follow the reference signature: `thread_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unmuteThread`.
     */
    public directThreadUnmute(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'unmuteThread', args)
    }

    /**
     * Direct thread unmute video call through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_unmute_video_call`, delegating to `threads.unmuteVideoCall`. Arguments follow the reference signature: `thread_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unmuteVideoCall`.
     */
    public directThreadUnmuteVideoCall(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'unmuteVideoCall', args)
    }

    /**
     * Direct thread update title through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_thread_update_title`, delegating to `threads.updateTitle`. Arguments follow the reference signature: `thread_id: int`, `title: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `updateTitle`.
     */
    public directThreadUpdateTitle(...args: unknown[]): Promise<unknown> {
        return this.invoke('threads', 'updateTitle', args)
    }

    /**
     * Direct users presence through the igrafy coordinator layer.
     *
     * Compatibility alias for `direct_users_presence`, delegating to `directExtra.usersPresence`. Arguments follow the reference signature: `user_ids: List[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usersPresence`.
     */
    public directUsersPresence(...args: unknown[]): Promise<unknown> {
        return this.invoke('directExtra', 'usersPresence', args)
    }

    /**
     * Disable post notifications of a user
     *
     * Compatibility alias for `disable_posts_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public disablePostsNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, true])
    }

    /**
     * Disable reels notifications of a user
     *
     * Compatibility alias for `disable_reels_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public disableReelsNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, true])
    }

    /**
     * Disable stories notifications of a user
     *
     * Compatibility alias for `disable_stories_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public disableStoriesNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, true])
    }

    /**
     * Disable videos notifications of a user
     *
     * Compatibility alias for `disable_videos_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public disableVideosNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, true])
    }

    /**
     * Discover recommended accounts for category v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `discover_recommended_accounts_for_category_v1`, delegating to `relationships.recommendedForCategory`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `recommendedForCategory`.
     */
    public discoverRecommendedAccountsForCategoryV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'recommendedForCategory', args)
    }

    /**
     * Enable posts notifications through the igrafy coordinator layer.
     *
     * Compatibility alias for `enable_posts_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`, `disable: bool`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public enablePostsNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, false])
    }

    /**
     * Enable reels notifications through the igrafy coordinator layer.
     *
     * Compatibility alias for `enable_reels_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`, `revert: bool`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public enableReelsNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, false])
    }

    /**
     * Enable stories notifications through the igrafy coordinator layer.
     *
     * Compatibility alias for `enable_stories_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`, `revert: bool`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public enableStoriesNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, false])
    }

    /**
     * Enable videos notifications through the igrafy coordinator layer.
     *
     * Compatibility alias for `enable_videos_notifications`, delegating to `users.enablePostsNotifications`. Arguments follow the reference signature: `user_id: str`, `revert: bool`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `enablePostsNotifications`.
     */
    public enableVideosNotifications(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'enablePostsNotifications', [...args, false])
    }

    /**
     * Get explore page
     *
     * Compatibility alias for `explore_page`, delegating to `discovery.explore`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `explore`.
     */
    public explorePage(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'explore', args)
    }

    /**
     * Returns media information for a media item on the explore page
     *
     * Compatibility alias for `explore_page_media_info`, delegating to `misc.explorePageMediaInfo`. Arguments follow the reference signature: `media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `explorePageMediaInfo`.
     */
    public explorePageMediaInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'explorePageMediaInfo', args)
    }

    /**
     * Explore reels through the igrafy coordinator layer.
     *
     * Compatibility alias for `explore_reels`, delegating to `posts.exploreReels`. Arguments follow the reference signature: `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `exploreReels`.
     */
    public exploreReels(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'exploreReels', args)
    }

    /**
     * Helper to expose
     *
     * Compatibility alias for `expose`, delegating to `client.expose`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `expose`.
     */
    public expose(...args: unknown[]): Promise<unknown> {
        return this.invoke('client', 'expose', args)
    }

    /**
     * Fb dtsg through the igrafy coordinator layer.
     *
     * Compatibility alias for `fb_dtsg`, delegating to `signupFlow.fbDtsg`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbDtsg`.
     */
    public fbDtsg(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'fbDtsg', args)
    }

    /**
     * Fbns connect through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbns_connect`, delegating to `realtime.connect`. Arguments follow the reference signature: `transport`, `auth: FbnsDeviceAuth | None`, `register: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `connect`.
     */
    public fbnsConnect(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'connect', args)
    }

    /**
     * Fbns disconnect through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbns_disconnect`, delegating to `realtime.disconnect`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `disconnect`.
     */
    public fbnsDisconnect(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'disconnect', args)
    }

    /**
     * Fbns ping through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbns_ping`, delegating to `realtime.ping`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `ping`.
     */
    public fbnsPing(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'ping', args)
    }

    /**
     * Fbns read once through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbns_read_once`, delegating to `realtime.readOnce`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `readOnce`.
     */
    public fbnsReadOnce(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'readOnce', args)
    }

    /**
     * Fbsearch accounts v2 through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_accounts_v2`, delegating to `mediaExtras.fbsearchAccountsV2`. Arguments follow the reference signature: `query: str`, `page_token: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbsearchAccountsV2`.
     */
    public fbsearchAccountsV2(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'fbsearchAccountsV2', args)
    }

    /**
     * Fbsearch item through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_item`, delegating to `mediaExtras.fbsearchItem`. Arguments follow the reference signature: `item_id: str`, `search_surface: str`, `query: str`, `timezone_offset: int`, `count: int`, `reels_page_index: int`, `has_more_reels: str`, `reels_max_id: str`, `next_max_id: str`, `rank_token: str`, `page_index: int`, `page_token: str`, `paging_token: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbsearchItem`.
     */
    public fbsearchItem(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'fbsearchItem', args)
    }

    /**
     * Fbsearch keyword typeahead through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_keyword_typeahead`, delegating to `mediaExtras.fbsearchKeywordTypeahead`. Arguments follow the reference signature: `query: str`, `timezone_offset: int`, `count: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbsearchKeywordTypeahead`.
     */
    public fbsearchKeywordTypeahead(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'fbsearchKeywordTypeahead', args)
    }

    /**
     * Fbsearch places through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_places`, delegating to `mediaExtras.fbsearchPlaces`. Arguments follow the reference signature: `query: str`, `lat: float`, `lng: float`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbsearchPlaces`.
     */
    public fbsearchPlaces(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'fbsearchPlaces', args)
    }

    /**
     * Retrieves recently searched results
     *
     * Compatibility alias for `fbsearch_recent`, delegating to `discovery.recentSearches`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `recentSearches`.
     */
    public fbsearchRecent(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'recentSearches', args)
    }

    /**
     * Fbsearch reels v2 through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_reels_v2`, delegating to `mediaExtras.fbsearchReelsV2`. Arguments follow the reference signature: `query: str`, `reels_max_id: Optional[str]`, `rank_token: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbsearchReelsV2`.
     */
    public fbsearchReelsV2(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'fbsearchReelsV2', args)
    }

    /**
     * Fbsearch suggested profiles through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_suggested_profiles`, delegating to `users.suggested`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `suggested`.
     */
    public fbsearchSuggestedProfiles(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'suggested', args)
    }

    /**
     * Fbsearch topsearch flat through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_topsearch_flat`, delegating to `mediaExtras.fbsearchTopsearchFlat`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fbsearchTopsearchFlat`.
     */
    public fbsearchTopsearchFlat(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'fbsearchTopsearchFlat', args)
    }

    /**
     * Fbsearch topsearch v2 through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_topsearch_v2`, delegating to `discovery.topSearch`. Arguments follow the reference signature: `query: str`, `next_max_id: Optional[str]`, `reels_max_id: Optional[str]`, `rank_token: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `topSearch`.
     */
    public fbsearchTopsearchV2(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'topSearch', args)
    }

    /**
     * Fbsearch typeahead stream through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_typeahead_stream`, delegating to `misc.typeaheadStream`. Arguments follow the reference signature: `query: str`, `timezone_offset: int`, `count: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `typeaheadStream`.
     */
    public fbsearchTypeaheadStream(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'typeaheadStream', args)
    }

    /**
     * Fbsearch typehead through the igrafy coordinator layer.
     *
     * Compatibility alias for `fbsearch_typehead`, delegating to `misc.typeahead`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `typeahead`.
     */
    public fbsearchTypehead(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'typeahead', args)
    }

    /**
     * Featured accounts v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `featured_accounts_v1`, delegating to `relationships.featuredAccounts`. Arguments follow the reference signature: `target_user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `featuredAccounts`.
     */
    public featuredAccountsV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'featuredAccounts', args)
    }

    /**
     * Feed user stream item through the igrafy coordinator layer.
     *
     * Compatibility alias for `feed_user_stream_item`, delegating to `relationships.userFeed`. Arguments follow the reference signature: `item_id: str`, `is_pull_to_refresh: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userFeed`.
     */
    public feedUserStreamItem(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'userFeed', args)
    }

    /**
     * Fetch fb dtsg through the igrafy coordinator layer.
     *
     * Compatibility alias for `fetch_fb_dtsg`, delegating to `signupFlow.fetchFbDtsg`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `fetchFbDtsg`.
     */
    public fetchFbDtsg(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'fetchFbDtsg', args)
    }

    /**
     * Fetch suggestion details through the igrafy coordinator layer.
     *
     * Compatibility alias for `fetch_suggestion_details`, delegating to `relationships.suggestionDetails`. Arguments follow the reference signature: `user_id: str`, `chained_ids: Union[str, List[Union[str, int]]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `suggestionDetails`.
     */
    public fetchSuggestionDetails(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'suggestionDetails', args)
    }

    /**
     * Friends reels through the igrafy coordinator layer.
     *
     * Compatibility alias for `friends_reels`, delegating to `posts.friendsReels`. Arguments follow the reference signature: `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `friendsReels`.
     */
    public friendsReels(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'friendsReels', args)
    }

    /**
     * Create a linked additional profile, leaving this client's session unchanged.
     *
     * Compatibility alias for `get_account_family_v1`, delegating to `relationships.accountFamily`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `accountFamily`.
     */
    public getAccountFamilyV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'accountFamily', args)
    }

    /**
     * Retrieves Notes in Direct
     *
     * Compatibility alias for `get_notes`, delegating to `notes.list`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public getNotes(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'list', args)
    }

    /**
     * Get prefill candidates through the igrafy coordinator layer.
     *
     * Compatibility alias for `get_prefill_candidates`, delegating to `authFlow.getPrefillCandidates`. Arguments follow the reference signature: `login: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `getPrefillCandidates`.
     */
    public getPrefillCandidates(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'getPrefillCandidates', args)
    }

    /**
     * Get reels tray feed through the igrafy coordinator layer.
     *
     * Compatibility alias for `get_reels_tray_feed`, delegating to `posts.friendsReels`. Arguments follow the reference signature: `reason: REELS_TRAY_REASON`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `friendsReels`.
     */
    public getReelsTrayFeed(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'friendsReels', args)
    }

    /**
     * Check available (free, not registered) email
     *
     * Compatibility alias for `get_signup_config`, delegating to `signupFlow.getSignupConfig`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `getSignupConfig`.
     */
    public getSignupConfig(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'getSignupConfig', args)
    }

    /**
     * Get timeline feed through the igrafy coordinator layer.
     *
     * Compatibility alias for `get_timeline_feed`, delegating to `insights.feed`. Arguments follow the reference signature: `reason: TIMELINE_FEED_REASON`, `max_id: str`, `seen_posts: Union[str, Iterable[str], None]`, `feed_view_info: Union[str, List[Dict[str, Any]], None]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `feed`.
     */
    public getTimelineFeed(...args: unknown[]): Promise<unknown> {
        return this.invoke('insights', 'feed', args)
    }

    /**
     * Graphql request through the igrafy coordinator layer.
     *
     * Compatibility alias for `graphql_request`, delegating to `publicApi.graphqlRequest`. Arguments follow the reference signature: `data`, `params`, `headers`, `return_json`, `retries_count`, `retries_timeout`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `graphqlRequest`.
     */
    public graphqlRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'graphqlRequest', args)
    }

    /**
     * Hashtag follow through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_follow`, delegating to `discovery.hashtagFollow`. Arguments follow the reference signature: `hashtag: str`, `unfollow: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagFollow`.
     */
    public hashtagFollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagFollow', args)
    }

    /**
     * Hashtag following through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_following`, delegating to `discovery.hashtagFollowing`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagFollowing`.
     */
    public hashtagFollowing(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagFollowing', args)
    }

    /**
     * Hashtag info through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_info`, delegating to `discovery.hashtagInfo`. Arguments follow the reference signature: `name: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagInfo`.
     */
    public hashtagInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagInfo', args)
    }

    /**
     * Hashtag info gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_info_gql`, delegating to `discovery.hashtagInfo`. Arguments follow the reference signature: `name: str`, `amount: int`, `end_cursor: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagInfo`.
     */
    public hashtagInfoGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagInfo', args)
    }

    /**
     * Hashtag info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_info_v1`, delegating to `discovery.hashtagInfo`. Arguments follow the reference signature: `name: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagInfo`.
     */
    public hashtagInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagInfo', args)
    }

    /**
     * Hashtag medias paginated through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_paginated`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`, `tab_key: HashtagTab`, `end_cursor: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasPaginated(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias paginated gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_paginated_gql`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`, `end_cursor: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasPaginatedGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_paginated_v1`, delegating to `collections.medias`. Arguments follow the reference signature: `name: str`, `amount: int`, `tab_key: HashtagTab`, `end_cursor: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public hashtagMediasPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * Hashtag medias recent through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_recent`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasRecent(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias recent v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_recent_v1`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasRecentV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias reels v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_reels_v1`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasReelsV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias top through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_top`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasTop(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias top v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_top_v1`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasTopV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Hashtag medias v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_v1`, delegating to `collections.medias`. Arguments follow the reference signature: `name: str`, `amount: int`, `tab_key: HashtagTab`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public hashtagMediasV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * Hashtag medias v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `hashtag_medias_v1_chunk`, delegating to `discovery.hashtagMedias`. Arguments follow the reference signature: `name: str`, `max_amount: int`, `tab_key: HashtagTab`, `max_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagMedias`.
     */
    public hashtagMediasV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagMedias', args)
    }

    /**
     * Unfollow to hashtag
     *
     * Compatibility alias for `hashtag_unfollow`, delegating to `discovery.hashtagFollow`. Arguments follow the reference signature: `hashtag: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `hashtagFollow`.
     */
    public hashtagUnfollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'hashtagFollow', [...args, true])
    }

    /**
     * Highlight add stories through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_add_stories`, delegating to `mediaExtras.highlightAddStories`. Arguments follow the reference signature: `highlight_pk: str`, `added_media_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `highlightAddStories`.
     */
    public highlightAddStories(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'highlightAddStories', args)
    }

    /**
     * Highlight change cover through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_change_cover`, delegating to `mediaExtras.highlightChangeCover`. Arguments follow the reference signature: `highlight_pk: str`, `cover_path: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `highlightChangeCover`.
     */
    public highlightChangeCover(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'highlightChangeCover', args)
    }

    /**
     * Highlight change title through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_change_title`, delegating to `mediaExtras.highlightChangeTitle`. Arguments follow the reference signature: `highlight_pk: str`, `title: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `highlightChangeTitle`.
     */
    public highlightChangeTitle(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'highlightChangeTitle', args)
    }

    /**
     * Highlight create through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_create`, delegating to `highlights.create`. Arguments follow the reference signature: `title: str`, `story_ids: List[str]`, `cover_story_id: str`, `crop_rect: List[float]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `create`.
     */
    public highlightCreate(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'create', args)
    }

    /**
     * Delete highlight
     *
     * Compatibility alias for `highlight_delete`, delegating to `highlights.delete`. Arguments follow the reference signature: `highlight_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `delete`.
     */
    public highlightDelete(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'delete', args)
    }

    /**
     * Highlight edit through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_edit`, delegating to `highlights.edit`. Arguments follow the reference signature: `highlight_pk: str`, `title: str`, `cover: Dict`, `added_media_ids: List[str]`, `removed_media_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `edit`.
     */
    public highlightEdit(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'edit', args)
    }

    /**
     * Highlight info through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_info`, delegating to `highlights.info`. Arguments follow the reference signature: `highlight_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public highlightInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'info', args)
    }

    /**
     * Highlight info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_info_v1`, delegating to `highlights.info`. Arguments follow the reference signature: `highlight_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public highlightInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'info', args)
    }

    /**
     * Highlight remove stories through the igrafy coordinator layer.
     *
     * Compatibility alias for `highlight_remove_stories`, delegating to `mediaExtras.highlightRemoveStories`. Arguments follow the reference signature: `highlight_pk: str`, `removed_media_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `highlightRemoveStories`.
     */
    public highlightRemoveStories(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'highlightRemoveStories', args)
    }

    /**
     * Igtv configure through the igrafy coordinator layer.
     *
     * Compatibility alias for `igtv_configure`, delegating to `mediaUpload.igtvConfigure`. Arguments follow the reference signature: `upload_id: str`, `thumbnail: Path`, `width: int`, `height: int`, `duration: int`, `title: str`, `caption: str`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `igtvConfigure`.
     */
    public igtvConfigure(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'igtvConfigure', args)
    }

    /**
     * Igtv download through the igrafy coordinator layer.
     *
     * Compatibility alias for `igtv_download`, delegating to `mediaExtras.videoDownloadByUrl`. Arguments follow the reference signature: `media_pk: int`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoDownloadByUrl`.
     */
    public igtvDownload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'videoDownloadByUrl', args)
    }

    /**
     * Igtv download by url through the igrafy coordinator layer.
     *
     * Compatibility alias for `igtv_download_by_url`, delegating to `mediaExtras.videoDownloadByUrl`. Arguments follow the reference signature: `url: str`, `filename: str`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoDownloadByUrl`.
     */
    public igtvDownloadByUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'videoDownloadByUrl', args)
    }

    /**
     * Igtv upload through the igrafy coordinator layer.
     *
     * Compatibility alias for `igtv_upload`, delegating to `mediaUpload.igtvUpload`. Arguments follow the reference signature: `path: Path`, `title: str`, `caption: str`, `thumbnail: Path`, `usertags: List[Usertag]`, `location: Location`, `configure_timeout: int`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `igtvUpload`.
     */
    public igtvUpload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'igtvUpload', args)
    }

    /**
     * Get insights for account
     *
     * Compatibility alias for `insights_account`, delegating to `insights.account`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `account`.
     */
    public insightsAccount(...args: unknown[]): Promise<unknown> {
        return this.invoke('insights', 'account', args)
    }

    /**
     * Insights media through the igrafy coordinator layer.
     *
     * Compatibility alias for `insights_media`, delegating to `insights.media`. Arguments follow the reference signature: `media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `media`.
     */
    public insightsMedia(...args: unknown[]): Promise<unknown> {
        return this.invoke('insights', 'media', args)
    }

    /**
     * Insights media feed all through the igrafy coordinator layer.
     *
     * Compatibility alias for `insights_media_feed_all`, delegating to `insights.media`. Arguments follow the reference signature: `post_type: POST_TYPE`, `time_frame: TIME_FRAME`, `data_ordering: DATA_ORDERING`, `count: int`, `sleep: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `media`.
     */
    public insightsMediaFeedAll(...args: unknown[]): Promise<unknown> {
        return this.invoke('insights', 'media', args)
    }

    /**
     * Updating your Notes last seen
     *
     * Compatibility alias for `last_seen_update_note`, delegating to `notes.updateLastSeen`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `updateLastSeen`.
     */
    public lastSeenUpdateNote(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'updateLastSeen', args)
    }

    /**
     * Liked medias through the igrafy coordinator layer.
     *
     * Compatibility alias for `liked_medias`, delegating to `collections.liked`. Arguments follow the reference signature: `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `liked`.
     */
    public likedMedias(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'liked', args)
    }

    /**
     * Build correct location data
     *
     * Compatibility alias for `location_build`, delegating to `misc.locationBuild`. Arguments follow the reference signature: `location: Location`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationBuild`.
     */
    public locationBuild(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'locationBuild', args)
    }

    /**
     * Location complete through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_complete`, delegating to `discovery.locationInfo`. Arguments follow the reference signature: `location: Location`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationInfo`.
     */
    public locationComplete(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationInfo', args)
    }

    /**
     * Location feed through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_feed`, delegating to `insights.feed`. Arguments follow the reference signature: `location_id`, `count`, `end_cursor`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `feed`.
     */
    public locationFeed(...args: unknown[]): Promise<unknown> {
        return this.invoke('insights', 'feed', args)
    }

    /**
     * Get guides by location_pk
     *
     * Compatibility alias for `location_guides_v1`, delegating to `users.guides`. Arguments follow the reference signature: `location_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `guides`.
     */
    public locationGuidesV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'guides', args)
    }

    /**
     * Location info through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_info`, delegating to `discovery.locationInfo`. Arguments follow the reference signature: `location_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationInfo`.
     */
    public locationInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationInfo', args)
    }

    /**
     * Location info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_info_v1`, delegating to `discovery.locationInfo`. Arguments follow the reference signature: `location_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationInfo`.
     */
    public locationInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationInfo', args)
    }

    /**
     * Location medias recent through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_medias_recent`, delegating to `discovery.locationMedias`. Arguments follow the reference signature: `location_pk: int`, `amount: int`, `sleep: float`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationMedias`.
     */
    public locationMediasRecent(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationMedias', args)
    }

    /**
     * Location medias recent v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_medias_recent_v1`, delegating to `discovery.locationMedias`. Arguments follow the reference signature: `location_pk: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationMedias`.
     */
    public locationMediasRecentV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationMedias', args)
    }

    /**
     * Location medias top through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_medias_top`, delegating to `discovery.locationMedias`. Arguments follow the reference signature: `location_pk: int`, `amount: int`, `sleep: float`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationMedias`.
     */
    public locationMediasTop(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationMedias', args)
    }

    /**
     * Location medias top v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_medias_top_v1`, delegating to `discovery.locationMedias`. Arguments follow the reference signature: `location_pk: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationMedias`.
     */
    public locationMediasTopV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationMedias', args)
    }

    /**
     * Location medias v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_medias_v1`, delegating to `collections.medias`. Arguments follow the reference signature: `location_pk: int`, `amount: int`, `tab_key: LocationTab`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public locationMediasV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * Location medias v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_medias_v1_chunk`, delegating to `discovery.locationMedias`. Arguments follow the reference signature: `location_pk: int`, `max_amount: int`, `tab_key: LocationTab`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationMedias`.
     */
    public locationMediasV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationMedias', args)
    }

    /**
     * Location search through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_search`, delegating to `discovery.locationSearch`. Arguments follow the reference signature: `lat: float`, `lng: float`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationSearch`.
     */
    public locationSearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationSearch', args)
    }

    /**
     * Location search name through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_search_name`, delegating to `discovery.locationSearchName`. Arguments follow the reference signature: `name: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationSearchName`.
     */
    public locationSearchName(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationSearchName', args)
    }

    /**
     * Location search pk through the igrafy coordinator layer.
     *
     * Compatibility alias for `location_search_pk`, delegating to `discovery.locationSearch`. Arguments follow the reference signature: `location_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `locationSearch`.
     */
    public locationSearchPk(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'locationSearch', args)
    }

    /**
     * Login through the igrafy coordinator layer.
     *
     * Compatibility alias for `login`, delegating to `auth.login`. Arguments follow the reference signature: `username: Union[str, None]`, `password: Union[str, None]`, `relogin: bool`, `verification_code: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `login`.
     */
    public login(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'login', args)
    }

    /**
     * Login by sessionid through the igrafy coordinator layer.
     *
     * Compatibility alias for `login_by_sessionid`, delegating to `auth.loginBySessionId`. Arguments follow the reference signature: `sessionid: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `loginBySessionId`.
     */
    public loginBySessionid(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'loginBySessionId', args)
    }

    /**
     * Emulation mobile app behaivor after login
     *
     * Compatibility alias for `login_flow`, delegating to `auth.login`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `login`.
     */
    public loginFlow(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'login', args)
    }

    /**
     * Login legacy through the igrafy coordinator layer.
     *
     * Compatibility alias for `login_legacy`, delegating to `auth.login`. Arguments follow the reference signature: `username: Union[str, None]`, `password: Union[str, None]`, `relogin: bool`, `verification_code: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `login`.
     */
    public loginLegacy(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'login', args)
    }

    /**
     * Logout through the igrafy coordinator layer.
     *
     * Compatibility alias for `logout`, delegating to `auth.logout`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `logout`.
     */
    public logout(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'logout', args)
    }

    /**
     * Media archive through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_archive`, delegating to `posts.archive`. Arguments follow the reference signature: `media_id: str`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `archive`.
     */
    public mediaArchive(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'archive', args)
    }

    /**
     * Media check offensive comment through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_check_offensive_comment`, delegating to `comments.checkOffensive`. Arguments follow the reference signature: `media_id: str`, `text: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkOffensive`.
     */
    public mediaCheckOffensiveComment(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'checkOffensive', args)
    }

    /**
     * Media check offensive comment v2 through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_check_offensive_comment_v2`, delegating to `comments.checkOffensive`. Arguments follow the reference signature: `media_id: str`, `comment: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `checkOffensive`.
     */
    public mediaCheckOffensiveCommentV2(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'checkOffensive', args)
    }

    /**
     * Media comment through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comment`, delegating to `misc.commentInfo`. Arguments follow the reference signature: `media_id: str`, `text: str`, `replied_to_comment_id: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `commentInfo`.
     */
    public mediaComment(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'commentInfo', args)
    }

    /**
     * Media comment infos through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comment_infos`, delegating to `misc.commentInfos`. Arguments follow the reference signature: `media_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `commentInfos`.
     */
    public mediaCommentInfos(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'commentInfos', args)
    }

    /**
     * Media comment replies through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comment_replies`, delegating to `comments.replies`. Arguments follow the reference signature: `media_id: str`, `comment_id: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `replies`.
     */
    public mediaCommentReplies(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'replies', args)
    }

    /**
     * Media comment replies chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comment_replies_chunk`, delegating to `comments.replies`. Arguments follow the reference signature: `media_id: str`, `comment_id: str`, `max_amount: int`, `min_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `replies`.
     */
    public mediaCommentRepliesChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'replies', args)
    }

    /**
     * Media comments through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments`, delegating to `comments.list`. Arguments follow the reference signature: `media_id: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaComments(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_chunk`, delegating to `comments.list`. Arguments follow the reference signature: `media_id: str`, `max_amount: int`, `min_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_gql`, delegating to `comments.list`. Arguments follow the reference signature: `media_pk: str`, `amount: int`, `max_requests: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_gql_chunk`, delegating to `comments.list`. Arguments follow the reference signature: `media_pk: str`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Get public GraphQL comments by media shortcode.
     *
     * Compatibility alias for `media_comments_public_gql`, delegating to `comments.list`. Arguments follow the reference signature: `code: str`, `amount: int`, `max_requests: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsPublicGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Get one public GraphQL comments page by media shortcode.
     *
     * Compatibility alias for `media_comments_public_gql_chunk`, delegating to `comments.list`. Arguments follow the reference signature: `code: str`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsPublicGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments threaded gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_threaded_gql`, delegating to `comments.list`. Arguments follow the reference signature: `media_pk: str`, `comment_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsThreadedGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments threaded gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_threaded_gql_chunk`, delegating to `comments.list`. Arguments follow the reference signature: `media_pk: str`, `comment_pk: str`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsThreadedGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_v1`, delegating to `comments.list`. Arguments follow the reference signature: `media_id: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media comments v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_comments_v1_chunk`, delegating to `comments.list`. Arguments follow the reference signature: `media_id: str`, `min_id: str`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaCommentsV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media configure to cutout sticker through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_configure_to_cutout_sticker`, delegating to `message.sendCutoutSticker`. Arguments follow the reference signature: `upload_id: str`, `source_type: str`, `manual_box: List[float]`, `use_ai_detection: bool`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendCutoutSticker`.
     */
    public mediaConfigureToCutoutSticker(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendCutoutSticker', args)
    }

    /**
     * Media create livestream through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_create_livestream`, delegating to `mediaExtras.createLivestream`. Arguments follow the reference signature: `title`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `createLivestream`.
     */
    public mediaCreateLivestream(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'createLivestream', args)
    }

    /**
     * Media delete through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_delete`, delegating to `posts.delete`. Arguments follow the reference signature: `media_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `delete`.
     */
    public mediaDelete(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'delete', args)
    }

    /**
     * Media edit through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_edit`, delegating to `posts.edit`. Arguments follow the reference signature: `media_id: str`, `caption: str`, `title: str`, `usertags: List[Usertag]`, `location: Location`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `edit`.
     */
    public mediaEdit(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'edit', args)
    }

    /**
     * Media end livestream through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_end_livestream`, delegating to `mediaExtras.endLivestream`. Arguments follow the reference signature: `broadcast_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `endLivestream`.
     */
    public mediaEndLivestream(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'endLivestream', args)
    }

    /**
     * Media get livestream comments through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_get_livestream_comments`, delegating to `mediaExtras.livestreamComments`. Arguments follow the reference signature: `broadcast_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `livestreamComments`.
     */
    public mediaGetLivestreamComments(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'livestreamComments', args)
    }

    /**
     * Media get livestream info through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_get_livestream_info`, delegating to `mediaExtras.livestreamInfo`. Arguments follow the reference signature: `broadcast_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `livestreamInfo`.
     */
    public mediaGetLivestreamInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'livestreamInfo', args)
    }

    /**
     * Media get livestream viewers through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_get_livestream_viewers`, delegating to `mediaExtras.livestreamViewers`. Arguments follow the reference signature: `broadcast_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `livestreamViewers`.
     */
    public mediaGetLivestreamViewers(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'livestreamViewers', args)
    }

    /**
     * Media id through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_id`, delegating to `posts.idFromPk`. Arguments follow the reference signature: `media_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `idFromPk`.
     */
    public mediaId(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'idFromPk', args)
    }

    /**
     * Media info through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_info`, delegating to `posts.info`. Arguments follow the reference signature: `media_pk: str`, `use_cache: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public mediaInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'info', args)
    }

    /**
     * Media info gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_info_gql`, delegating to `posts.info`. Arguments follow the reference signature: `media_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public mediaInfoGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'info', args)
    }

    /**
     * Media info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_info_v1`, delegating to `posts.info`. Arguments follow the reference signature: `media_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public mediaInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'info', args)
    }

    /**
     * Media info v2 through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_info_v2`, delegating to `posts.info`. Arguments follow the reference signature: `media_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public mediaInfoV2(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'info', args)
    }

    /**
     * Media like through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_like`, delegating to `posts.like`. Arguments follow the reference signature: `media_id: str`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `like`.
     */
    public mediaLike(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'like', args)
    }

    /**
     * Get user's likers
     *
     * Compatibility alias for `media_likers`, delegating to `posts.likers`. Arguments follow the reference signature: `media_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public mediaLikers(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'likers', args)
    }

    /**
     * Media likers gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_likers_gql`, delegating to `posts.likers`. Arguments follow the reference signature: `media_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public mediaLikersGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'likers', args)
    }

    /**
     * Media likers gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_likers_gql_chunk`, delegating to `posts.likers`. Arguments follow the reference signature: `media_pk: str`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public mediaLikersGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'likers', args)
    }

    /**
     * Media link reel through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_link_reel`, delegating to `mediaExtras.linkReel`. Arguments follow the reference signature: `media_id: str`, `target_media_id: str`, `link_name: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `linkReel`.
     */
    public mediaLinkReel(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'linkReel', args)
    }

    /**
     * Media note create through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_note_create`, delegating to `notes.create`. Arguments follow the reference signature: `media_id: str`, `text: str`, `audience: int`, `note_style: int`, `extra_data: Optional[Dict]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `create`.
     */
    public mediaNoteCreate(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'create', args)
    }

    /**
     * Media note delete through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_note_delete`, delegating to `posts.delete`. Arguments follow the reference signature: `note_id: str`, `extra_data: Optional[Dict]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `delete`.
     */
    public mediaNoteDelete(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'delete', args)
    }

    /**
     * Media oembed through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_oembed`, delegating to `posts.oembed`. Arguments follow the reference signature: `url: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `oembed`.
     */
    public mediaOembed(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'oembed', args)
    }

    /**
     * Media pin through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_pin`, delegating to `posts.pin`. Arguments follow the reference signature: `media_pk: str`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pin`.
     */
    public mediaPin(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'pin', args)
    }

    /**
     * Media pk from url through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_pk_from_url`, delegating to `posts.pkFromUrl`. Arguments follow the reference signature: `url: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pkFromUrl`.
     */
    public mediaPkFromUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'pkFromUrl', args)
    }

    /**
     * Media save through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_save`, delegating to `posts.save`. Arguments follow the reference signature: `media_id: str`, `collection_pk: int`, `revert: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `save`.
     */
    public mediaSave(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'save', args)
    }

    /**
     * Media search through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_search`, delegating to `discovery.mediaSearch`. Arguments follow the reference signature: `query: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `mediaSearch`.
     */
    public mediaSearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'mediaSearch', args)
    }

    /**
     * Return media from the first page of mobile Top search.
     *
     * Compatibility alias for `media_search_top_gql`, delegating to `discovery.mediaSearch`. Arguments follow the reference signature: `query: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `mediaSearch`.
     */
    public mediaSearchTopGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'mediaSearch', args)
    }

    /**
     * Return one page of mobile Top search media and the cursor for the next page.
     *
     * Compatibility alias for `media_search_top_gql_chunk`, delegating to `discovery.mediaSearch`. Arguments follow the reference signature: `query: str`, `cursor: Optional[_TopSerpCursor]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `mediaSearch`.
     */
    public mediaSearchTopGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'mediaSearch', args)
    }

    /**
     * Mark a media as seen
     *
     * Compatibility alias for `media_seen`, delegating to `posts.seen`. Arguments follow the reference signature: `media_ids: List[str]`, `skipped_media_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `seen`.
     */
    public mediaSeen(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'seen', args)
    }

    /**
     * Get Android's connected Facebook destination service cache.
     *
     * Compatibility alias for `media_share_to_fb_connected_services_config`, delegating to `mediaExtras.shareToFbConfig`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToFbConfig`.
     */
    public mediaShareToFbConnectedServicesConfig(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToFbConfig', args)
    }

    /**
     * Media share to fb destination through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_fb_destination`, delegating to `mediaExtras.shareToFbDestinations`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`, `destination_id: Optional[str]`, `destination_type: Optional[FbDestinationType]`, `validation_bypass: Optional[List[str]]`, `use_unified_config: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToFbDestinations`.
     */
    public mediaShareToFbDestination(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToFbDestinations', args)
    }

    /**
     * Media share to fb extra data through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_fb_extra_data`, delegating to `mediaExtras.shareToFbExtraData`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`, `destination_id: Optional[str]`, `destination_type: Optional[FbDestinationType]`, `validation_bypass: Optional[List[str]]`, `attempt_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToFbExtraData`.
     */
    public mediaShareToFbExtraData(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToFbExtraData', args)
    }

    /**
     * Media share to fb unified config through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_fb_unified_config`, delegating to `mediaExtras.shareToFbUnifiedConfig`. Arguments follow the reference signature: `crosspost_app_surface_list: Optional[List[Dict[str, str]]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToFbUnifiedConfig`.
     */
    public mediaShareToFbUnifiedConfig(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToFbUnifiedConfig', args)
    }

    /**
     * Media share to fb unified destination through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_fb_unified_destination`, delegating to `mediaExtras.shareToFbDestinations`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToFbDestinations`.
     */
    public mediaShareToFbUnifiedDestination(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToFbDestinations', args)
    }

    /**
     * Media share to story through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_story`, delegating to `misc.shareToStory`. Arguments follow the reference signature: `media_id: str`, `background: Path | None`, `caption: str`, `x: float`, `y: float`, `width: float`, `height: float`, `rotation: float`, `extra_data: Optional[Dict[str, str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToStory`.
     */
    public mediaShareToStory(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'shareToStory', args)
    }

    /**
     * Get the Threads profile linked to the current Instagram account.
     *
     * Compatibility alias for `media_share_to_threads_config`, delegating to `mediaExtras.shareToThreadsConfig`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToThreadsConfig`.
     */
    public mediaShareToThreadsConfig(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToThreadsConfig', args)
    }

    /**
     * Media share to threads destination through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_threads_destination`, delegating to `mediaExtras.shareToThreadsDestinations`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`, `destination_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToThreadsDestinations`.
     */
    public mediaShareToThreadsDestination(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToThreadsDestinations', args)
    }

    /**
     * Media share to threads extra data through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_share_to_threads_extra_data`, delegating to `mediaExtras.shareToThreadsExtraData`. Arguments follow the reference signature: `config: Optional[Dict[str, object]]`, `destination_id: Optional[str]`, `validation_bypass: Optional[List[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `shareToThreadsExtraData`.
     */
    public mediaShareToThreadsExtraData(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'shareToThreadsExtraData', args)
    }

    /**
     * Media start livestream through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_start_livestream`, delegating to `mediaExtras.startLivestream`. Arguments follow the reference signature: `broadcast_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `startLivestream`.
     */
    public mediaStartLivestream(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'startLivestream', args)
    }

    /**
     * Media stream comments v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_stream_comments_v1_chunk`, delegating to `comments.list`. Arguments follow the reference signature: `media_id: str`, `min_id: str`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `list`.
     */
    public mediaStreamCommentsV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('comments', 'list', args)
    }

    /**
     * Media template v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_template_v1`, delegating to `mediaExtras.templateMedia`. Arguments follow the reference signature: `media_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `templateMedia`.
     */
    public mediaTemplateV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'templateMedia', args)
    }

    /**
     * Media unarchive through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_unarchive`, delegating to `posts.unarchive`. Arguments follow the reference signature: `media_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unarchive`.
     */
    public mediaUnarchive(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'unarchive', args)
    }

    /**
     * Media unlike through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_unlike`, delegating to `posts.unlike`. Arguments follow the reference signature: `media_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unlike`.
     */
    public mediaUnlike(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'unlike', args)
    }

    /**
     * Pin post to user profile
     *
     * Compatibility alias for `media_unpin`, delegating to `posts.unpin`. Arguments follow the reference signature: `media_pk`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unpin`.
     */
    public mediaUnpin(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'unpin', args)
    }

    /**
     * Media unsave through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_unsave`, delegating to `posts.unsave`. Arguments follow the reference signature: `media_id: str`, `collection_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unsave`.
     */
    public mediaUnsave(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'unsave', args)
    }

    /**
     * Media upload status through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_upload_status`, delegating to `posts.uploadStatus`. Arguments follow the reference signature: `post_client_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `uploadStatus`.
     */
    public mediaUploadStatus(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'uploadStatus', args)
    }

    /**
     * Media user through the igrafy coordinator layer.
     *
     * Compatibility alias for `media_user`, delegating to `mediaExtras.mediaUser`. Arguments follow the reference signature: `media_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `mediaUser`.
     */
    public mediaUser(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'mediaUser', args)
    }

    /**
     * Music bookmark through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_bookmark`, delegating to `posts.save`. Arguments follow the reference signature: `original_audio_id: str`, `surface_requested_from: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `save`.
     */
    public musicBookmark(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'save', args)
    }

    /**
     * Music bookmarked through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_bookmarked`, delegating to `mediaExtras.musicBookmarked`. Arguments follow the reference signature: `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicBookmarked`.
     */
    public musicBookmarked(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'musicBookmarked', args)
    }

    /**
     * Music clips audio browser through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_clips_audio_browser`, delegating to `notes.musicBrowser`. Arguments follow the reference signature: `product: MUSIC_PRODUCT`, `browse_session_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicBrowser`.
     */
    public musicClipsAudioBrowser(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'musicBrowser', args)
    }

    /**
     * Music in feed audio browser through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_in_feed_audio_browser`, delegating to `notes.musicBrowser`. Arguments follow the reference signature: `browse_session_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicBrowser`.
     */
    public musicInFeedAudioBrowser(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'musicBrowser', args)
    }

    /**
     * Music keyword search through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_keyword_search`, delegating to `discovery.musicSearch`. Arguments follow the reference signature: `query: str`, `product: MUSIC_PRODUCT`, `num_keywords: int`, `search_session_id: str`, `browse_session_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicSearch`.
     */
    public musicKeywordSearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'musicSearch', args)
    }

    /**
     * Music search v2 through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_search_v2`, delegating to `discovery.musicSearch`. Arguments follow the reference signature: `query: str`, `product: MUSIC_PRODUCT`, `from_typeahead: bool`, `search_session_id: Optional[str]`, `browse_session_id: Optional[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicSearch`.
     */
    public musicSearchV2(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'musicSearch', args)
    }

    /**
     * Music top trends through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_top_trends`, delegating to `discovery.musicTopTrends`. Arguments follow the reference signature: `product: MUSIC_PRODUCT`, `page_size: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicTopTrends`.
     */
    public musicTopTrends(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'musicTopTrends', args)
    }

    /**
     * Music trending through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_trending`, delegating to `discovery.musicTrending`. Arguments follow the reference signature: `product: MUSIC_PRODUCT`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicTrending`.
     */
    public musicTrending(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'musicTrending', args)
    }

    /**
     * Music verify original audio title through the igrafy coordinator layer.
     *
     * Compatibility alias for `music_verify_original_audio_title`, delegating to `mediaExtras.verifyOriginalAudioTitle`. Arguments follow the reference signature: `original_audio_name: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `verifyOriginalAudioTitle`.
     */
    public musicVerifyOriginalAudioTitle(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'verifyOriginalAudioTitle', args)
    }

    /**
     * Mute posts from follow through the igrafy coordinator layer.
     *
     * Compatibility alias for `mute_posts_from_follow`, delegating to `users.mutePosts`. Arguments follow the reference signature: `user_id: str`, `revert: bool`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `mutePosts`.
     */
    public mutePostsFromFollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'mutePosts', [...args, false])
    }

    /**
     * Mute stories from follow through the igrafy coordinator layer.
     *
     * Compatibility alias for `mute_stories_from_follow`, delegating to `users.muteStories`. Arguments follow the reference signature: `user_id: str`, `revert: bool`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `muteStories`.
     */
    public muteStoriesFromFollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'muteStories', [...args, false])
    }

    /**
     * Returns bool
     *
     * Compatibility alias for `new_feed_exist`, delegating to `misc.newFeedExist`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `newFeedExist`.
     */
    public newFeedExist(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'newFeedExist', args)
    }

    /**
     * Get old and new stories as is
     *
     * Compatibility alias for `news_inbox_v1`, delegating to `account.newsInbox`. Arguments follow the reference signature: `mark_as_seen: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `newsInbox`.
     */
    public newsInboxV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'newsInbox', args)
    }

    /**
     * Retrieve music candidates for Instagram Notes.
     *
     * Compatibility alias for `notes_music_browser`, delegating to `notes.musicBrowser`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `musicBrowser`.
     */
    public notesMusicBrowser(...args: unknown[]): Promise<unknown> {
        return this.invoke('notes', 'musicBrowser', args)
    }

    /**
     * Manage Announcements Notification Settings
     *
     * Compatibility alias for `notification_announcements`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationAnnouncements(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['announcements', ...args])
    }

    /**
     * Manage Comment Likes Notification Settings
     *
     * Compatibility alias for `notification_comment_likes`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationCommentLikes(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['comment_likes', ...args])
    }

    /**
     * Manage Comments Notification Settings
     *
     * Compatibility alias for `notification_comments`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationComments(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['comments', ...args])
    }

    /**
     * Manage Connection Notification Settings
     *
     * Compatibility alias for `notification_connection`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationConnection(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['connection', ...args])
    }

    /**
     * Manage Direct Group Requests Notification Settings
     *
     * Compatibility alias for `notification_direct_group_requests`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationDirectGroupRequests(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['direct_group_requests', ...args])
    }

    /**
     * Manage Direct Share Activity Notification Settings
     *
     * Compatibility alias for `notification_direct_share_activity`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationDirectShareActivity(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['direct_share_activity', ...args])
    }

    /**
     * Disable All Notification
     *
     * Compatibility alias for `notification_disable`, delegating to `notifications.disableAll`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `disableAll`.
     */
    public notificationDisable(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'disableAll', args)
    }

    /**
     * Manage Felix Upload Result Notification Settings
     *
     * Compatibility alias for `notification_felix_upload_result`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationFelixUploadResult(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['felix_upload_result', ...args])
    }

    /**
     * Manage First Post Notification Settings
     *
     * Compatibility alias for `notification_first_post`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationFirstPost(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['first_post', ...args])
    }

    /**
     * Manage Follow Request Accepted Notification Settings
     *
     * Compatibility alias for `notification_follow_request_accepted`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationFollowRequestAccepted(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['follow_request_accepted', ...args])
    }

    /**
     * Manage Fundraiser Creator Notification Settings
     *
     * Compatibility alias for `notification_fundraiser_creator`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationFundraiserCreator(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['fundraiser_creator', ...args])
    }

    /**
     * Manage Fundraiser Supporter Notification Settings
     *
     * Compatibility alias for `notification_fundraiser_supporter`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationFundraiserSupporter(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['fundraiser_supporter', ...args])
    }

    /**
     * Manage Like And Comment On Photo User Tagged Settings
     *
     * Compatibility alias for `notification_like_and_comment_on_photo_user_tagged`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationLikeAndCommentOnPhotoUserTagged(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', [
            'like_and_comment_on_photo_user_tagged',
            ...args
        ])
    }

    /**
     * Manage Likes Notification Settings
     *
     * Compatibility alias for `notification_likes`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationLikes(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['likes', ...args])
    }

    /**
     * Manage Live Broadcast Notification Settings
     *
     * Compatibility alias for `notification_live_broadcast`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationLiveBroadcast(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['live_broadcast', ...args])
    }

    /**
     * Manage Login Notification Settings
     *
     * Compatibility alias for `notification_login`, delegating to `auth.login`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `login`.
     */
    public notificationLogin(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'login', ['login', ...args])
    }

    /**
     * Manage Mute All Notification Settings
     *
     * Compatibility alias for `notification_mute_all`, delegating to `notifications.muteAll`. Arguments follow the reference signature: `setting_value: MUTE_ALL`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `muteAll`.
     */
    public notificationMuteAll(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'muteAll', ['mute_all', ...args])
    }

    /**
     * Manage New Follower Notification Settings
     *
     * Compatibility alias for `notification_new_follower`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationNewFollower(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['new_follower', ...args])
    }

    /**
     * Manage Pending Direct Share Notification Settings
     *
     * Compatibility alias for `notification_pending_direct_share`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationPendingDirectShare(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['pending_direct_share', ...args])
    }

    /**
     * Manage Notification Reminders Settings
     *
     * Compatibility alias for `notification_reminders`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationReminders(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['reminders', ...args])
    }

    /**
     * Manage Report Updated Notification Settings
     *
     * Compatibility alias for `notification_report_updated`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationReportUpdated(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['report_updated', ...args])
    }

    /**
     * Manage Rooms Notification Settings
     *
     * Compatibility alias for `notification_rooms`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationRooms(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['rooms', ...args])
    }

    /**
     * Notification settings through the igrafy coordinator layer.
     *
     * Compatibility alias for `notification_settings`, delegating to `notifications.settings`. Arguments follow the reference signature: `content_type: NotificationContentType`, `setting_value: NotificationSettingValue`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `settings`.
     */
    public notificationSettings(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'settings', ['settings', ...args])
    }

    /**
     * Manage Tagged In Bio Notification Settings
     *
     * Compatibility alias for `notification_tagged_in_bio`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationTaggedInBio(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['tagged_in_bio', ...args])
    }

    /**
     * Manage User Tagged NotificationSettings
     *
     * Compatibility alias for `notification_user_tagged`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationUserTagged(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['user_tagged', ...args])
    }

    /**
     * Manage Video Call Notification Settings
     *
     * Compatibility alias for `notification_video_call`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationVideoCall(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['video_call', ...args])
    }

    /**
     * Manage View Count Notification Settings
     *
     * Compatibility alias for `notification_view_count`, delegating to `notifications.set`. Arguments follow the reference signature: `setting_value: SETTING_VALUE`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `set`.
     */
    public notificationViewCount(...args: unknown[]): Promise<unknown> {
        return this.invoke('notifications', 'set', ['view_count', ...args])
    }

    /**
     * One tap app login through the igrafy coordinator layer.
     *
     * Compatibility alias for `one_tap_app_login`, delegating to `authFlow.oneTapAppLogin`. Arguments follow the reference signature: `user_id: str`, `nonce: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `oneTapAppLogin`.
     */
    public oneTapAppLogin(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'oneTapAppLogin', args)
    }

    /**
     * Password encrypt through the igrafy coordinator layer.
     *
     * Compatibility alias for `password_encrypt`, delegating to `authFlow.passwordEncrypt`. Arguments follow the reference signature: `password`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `passwordEncrypt`.
     */
    public passwordEncrypt(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'passwordEncrypt', args)
    }

    /**
     * Password publickeys through the igrafy coordinator layer.
     *
     * Compatibility alias for `password_publickeys`, delegating to `authFlow.passwordPublicKeys`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `passwordPublicKeys`.
     */
    public passwordPublickeys(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'passwordPublicKeys', args)
    }

    /**
     * Photo configure through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_configure`, delegating to `mediaUpload.photoConfigure`. Arguments follow the reference signature: `upload_id: str`, `width: int`, `height: int`, `caption: str`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, object]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoConfigure`.
     */
    public photoConfigure(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'photoConfigure', args)
    }

    /**
     * Photo configure to story through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_configure_to_story`, delegating to `mediaUpload.photoConfigureToStory`. Arguments follow the reference signature: `upload_id: str`, `width: int`, `height: int`, `caption: str`, `mentions: List[StoryMention]`, `locations: List[StoryLocation]`, `links: List[StoryLink]`, `hashtags: List[StoryHashtag]`, `stickers: List[StorySticker]`, `medias: List[StoryMedia]`, `polls: List[StoryPoll]`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoConfigureToStory`.
     */
    public photoConfigureToStory(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'photoConfigureToStory', args)
    }

    /**
     * Photo download through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_download`, delegating to `mediaUpload.download`. Arguments follow the reference signature: `media_pk: Union[int, str]`, `folder: Path`, `overwrite: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `download`.
     */
    public photoDownload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'download', args)
    }

    /**
     * Photo download by url through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_download_by_url`, delegating to `mediaExtras.photoDownloadByUrl`. Arguments follow the reference signature: `url: str`, `filename: str`, `folder: Path`, `overwrite: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoDownloadByUrl`.
     */
    public photoDownloadByUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'photoDownloadByUrl', args)
    }

    /**
     * Download photo using URL
     *
     * Compatibility alias for `photo_download_by_url_origin`, delegating to `mediaExtras.photoDownloadByUrl`. Arguments follow the reference signature: `url: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoDownloadByUrl`.
     */
    public photoDownloadByUrlOrigin(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'photoDownloadByUrl', args)
    }

    /**
     * Photo rupload through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_rupload`, delegating to `mediaUpload.photoUpload`. Arguments follow the reference signature: `path: Path`, `upload_id: str`, `to_album: bool`, `for_story: bool`, `resize_mode: StoryResizeMode`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoUpload`.
     */
    public photoRupload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'photoUpload', args)
    }

    /**
     * Photo upload through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_upload`, delegating to `mediaUpload.photoUpload`. Arguments follow the reference signature: `path: Path`, `caption: str`, `upload_id: str`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, object]`, `schedule_at: Optional[Union[int, datetime]]`, `coauthor_user_ids: Optional[List[Union[int, str]]]`, `share_to_facebook: bool`, `share_to_threads: bool`, `fb_destination_id: Optional[str]`, `fb_destination_type: Optional[FbDestinationType]`, `fb_validation_bypass: Optional[List[str]]`, `threads_destination_id: Optional[str]`, `threads_validation_bypass: Optional[List[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoUpload`.
     */
    public photoUpload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'photoUpload', args)
    }

    /**
     * Photo upload to cutout sticker through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_upload_to_cutout_sticker`, delegating to `message.sendCutoutSticker`. Arguments follow the reference signature: `path: Path`, `bypass_ai: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendCutoutSticker`.
     */
    public photoUploadToCutoutSticker(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendCutoutSticker', args)
    }

    /**
     * Photo upload to story through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_upload_to_story`, delegating to `mediaUpload.photoUploadToStory`. Arguments follow the reference signature: `path: Path`, `caption: str`, `upload_id: str`, `mentions: List[StoryMention]`, `locations: List[StoryLocation]`, `links: List[StoryLink]`, `hashtags: List[StoryHashtag]`, `stickers: List[StorySticker]`, `medias: List[StoryMedia]`, `polls: List[StoryPoll]`, `extra_data: Dict[str, str]`, `resize_mode: StoryResizeMode`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoUploadToStory`.
     */
    public photoUploadToStory(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'photoUploadToStory', args)
    }

    /**
     * Photo upload to story with music through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_upload_to_story_with_music`, delegating to `musicUpload.photoUploadToStoryWithMusic`. Arguments follow the reference signature: `path: Path`, `caption: str`, `track: Union[Track, Dict]`, `thumbnail: Optional[Path]`, `mentions: List[StoryMention]`, `locations: List[StoryLocation]`, `links: List[StoryLink]`, `hashtags: List[StoryHashtag]`, `stickers: List[StorySticker]`, `medias: List[StoryMedia]`, `polls: List[StoryPoll]`, `extra_data: Dict[str, object]`, `duration: float`, `audio_asset_start_time: Optional[int]`, `overlap_duration: Optional[int]`, `original_volume: float`, `music_volume: float`, `product: str`, `alacorn_session_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoUploadToStoryWithMusic`.
     */
    public photoUploadToStoryWithMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'photoUploadToStoryWithMusic', args)
    }

    /**
     * Photo upload with music through the igrafy coordinator layer.
     *
     * Compatibility alias for `photo_upload_with_music`, delegating to `musicUpload.photoUploadWithMusic`. Arguments follow the reference signature: `path: Path`, `caption: str`, `track: Union[Track, Dict]`, `upload_id: str`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, object]`, `audio_asset_start_time: Optional[int]`, `overlap_duration: int`, `browse_session_id: Optional[str]`, `alacorn_session_id: Optional[str]`, `schedule_at: Optional[Union[int, datetime]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `photoUploadWithMusic`.
     */
    public photoUploadWithMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'photoUploadWithMusic', args)
    }

    /**
     * Emulation mobile app behavior before login
     *
     * Compatibility alias for `pre_login_flow`, delegating to `authExtra.preLoginFlow`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `preLoginFlow`.
     */
    public preLoginFlow(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'preLoginFlow', args)
    }

    /**
     * Private graphql clips profile through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_clips_profile`, delegating to `relationships.clipsProfile`. Arguments follow the reference signature: `target_user_id: str`, `client_doc_id: str`, `priority: str`, `initial_stream_count: int`, `page_size: int`, `no_of_medias_in_each_chunk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `clipsProfile`.
     */
    public privateGraphqlClipsProfile(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'clipsProfile', args)
    }

    /**
     * Private graphql followers list through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_followers_list`, delegating to `relationships.followersList`. Arguments follow the reference signature: `user_id: str`, `rank_token: str`, `client_doc_id: str`, `max_id: Optional[Union[str, int]]`, `priority: Optional[str]`, `order: Optional[FOLLOWERS_ORDER]`, `exclude_field_is_favorite: Optional[bool]`, `exclude_unused_fields: Optional[bool]`, `skip_preview_hashtags: bool`, `skip_hashtag_count: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followersList`.
     */
    public privateGraphqlFollowersList(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'followersList', args)
    }

    /**
     * Private graphql following list through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_following_list`, delegating to `relationships.followingList`. Arguments follow the reference signature: `user_id: str`, `rank_token: str`, `client_doc_id: str`, `max_id: Optional[Union[str, int]]`, `priority: Optional[str]`, `order: Optional[FOLLOWERS_ORDER]`, `exclude_field_is_favorite: Optional[bool]`, `exclude_unused_fields: Optional[bool]`, `skip_preview_hashtags: bool`, `skip_hashtag_count: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followingList`.
     */
    public privateGraphqlFollowingList(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'followingList', args)
    }

    /**
     * Private graphql inbox tray for user through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_inbox_tray_for_user`, delegating to `relationships.inboxTrayForUser`. Arguments follow the reference signature: `user_id: str`, `client_doc_id: str`, `priority: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `inboxTrayForUser`.
     */
    public privateGraphqlInboxTrayForUser(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'inboxTrayForUser', args)
    }

    /**
     * Private graphql memories pog through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_memories_pog`, delegating to `misc.memoriesPog`. Arguments follow the reference signature: `client_doc_id: str`, `direct_region_hint: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `memoriesPog`.
     */
    public privateGraphqlMemoriesPog(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'memoriesPog', args)
    }

    /**
     * Private graphql query request through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_query_request`, delegating to `graphql.queryRequest`. Arguments follow the reference signature: `friendly_name: str`, `root_field_name: str`, `variables: dict`, `client_doc_id: str`, `priority: str`, `extra_headers: dict`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `queryRequest`.
     */
    public privateGraphqlQueryRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('graphql', 'queryRequest', args)
    }

    /**
     * Private graphql realtime region hint through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_realtime_region_hint`, delegating to `misc.realtimeRegionHint`. Arguments follow the reference signature: `client_doc_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `realtimeRegionHint`.
     */
    public privateGraphqlRealtimeRegionHint(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'realtimeRegionHint', args)
    }

    /**
     * POST raw form data to the private mobile GraphQL endpoint.
     *
     * Compatibility alias for `private_graphql_request`, delegating to `publicApi.graphqlRequest`. Arguments follow the reference signature: `data: dict`, `headers: dict`, `domain: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `graphqlRequest`.
     */
    public privateGraphqlRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'graphqlRequest', args)
    }

    /**
     * Private-side GetTopAudioTrendsEligibleCategories GraphQL query.
     *
     * Compatibility alias for `private_graphql_top_audio_trends_eligible_categories`, delegating to `misc.topAudioTrendsEligibleCategories`. Arguments follow the reference signature: `client_doc_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `topAudioTrendsEligibleCategories`.
     */
    public privateGraphqlTopAudioTrendsEligibleCategories(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'topAudioTrendsEligibleCategories', args)
    }

    /**
     * Private-side UpdateInboxTrayLastSeenTimestamp GraphQL mutation.
     *
     * Compatibility alias for `private_graphql_update_inbox_tray_last_seen`, delegating to `misc.updateInboxTrayLastSeen`. Arguments follow the reference signature: `client_doc_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `updateInboxTrayLastSeen`.
     */
    public privateGraphqlUpdateInboxTrayLastSeen(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'updateInboxTrayLastSeen', args)
    }

    /**
     * Private graphql www request through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_graphql_www_request`, delegating to `graphql.wwwRequest`. Arguments follow the reference signature: `friendly_name: str`, `variables: Optional[dict]`, `client_doc_id: Optional[str]`, `domain: str`, `extra_headers: Optional[dict]`, `purpose: Optional[str]`, `follow_redirects: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `wwwRequest`.
     */
    public privateGraphqlWwwRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('graphql', 'wwwRequest', args)
    }

    /**
     * Private request through the igrafy coordinator layer.
     *
     * Compatibility alias for `private_request`, delegating to `graphql.privateRequest`. Arguments follow the reference signature: `endpoint`, `data`, `params`, `login`, `with_signature`, `headers`, `extra_sig`, `domain: str | None`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `privateRequest`.
     */
    public privateRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('graphql', 'privateRequest', args)
    }

    /**
     * Profile related info through the igrafy coordinator layer.
     *
     * Compatibility alias for `profile_related_info`, delegating to `users.relatedProfiles`. Arguments follow the reference signature: `profile_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `relatedProfiles`.
     */
    public profileRelatedInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'relatedProfiles', args)
    }

    /**
     * Public doc id graphql request through the igrafy coordinator layer.
     *
     * Compatibility alias for `public_doc_id_graphql_request`, delegating to `publicApi.docIdGraphqlRequest`. Arguments follow the reference signature: `doc_id: str`, `variables: Dict[str, Any]`, `referer: Optional[str]`, `headers: Optional[Dict[str, str]]`, `url: Optional[str]`, `include_lsd: bool`, `include_fb_dtsg: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `docIdGraphqlRequest`.
     */
    public publicDocIdGraphqlRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'docIdGraphqlRequest', args)
    }

    /**
     * Public graphql request through the igrafy coordinator layer.
     *
     * Compatibility alias for `public_graphql_request`, delegating to `publicApi.graphqlRequest`. Arguments follow the reference signature: `variables`, `query_hash`, `query_id`, `data`, `params`, `headers`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `graphqlRequest`.
     */
    public publicGraphqlRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'graphqlRequest', args)
    }

    /**
     * Public head through the igrafy coordinator layer.
     *
     * Compatibility alias for `public_head`, delegating to `publicApi.head`. Arguments follow the reference signature: `url: str`, `follow_redirects: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `head`.
     */
    public publicHead(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'head', args)
    }

    /**
     * Public request through the igrafy coordinator layer.
     *
     * Compatibility alias for `public_request`, delegating to `publicApi.request`. Arguments follow the reference signature: `url`, `data`, `params`, `headers`, `update_headers`, `return_json`, `retries_count`, `retries_timeout`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `request`.
     */
    public publicRequest(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'request', args)
    }

    /**
     * Realtime connect through the igrafy coordinator layer.
     *
     * Compatibility alias for `realtime_connect`, delegating to `realtime.connect`. Arguments follow the reference signature: `transport`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `connect`.
     */
    public realtimeConnect(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'connect', args)
    }

    /**
     * Realtime disconnect through the igrafy coordinator layer.
     *
     * Compatibility alias for `realtime_disconnect`, delegating to `realtime.disconnect`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `disconnect`.
     */
    public realtimeDisconnect(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'disconnect', args)
    }

    /**
     * Realtime ping through the igrafy coordinator layer.
     *
     * Compatibility alias for `realtime_ping`, delegating to `realtime.ping`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `ping`.
     */
    public realtimePing(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'ping', args)
    }

    /**
     * Realtime read once through the igrafy coordinator layer.
     *
     * Compatibility alias for `realtime_read_once`, delegating to `realtime.readOnce`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `readOnce`.
     */
    public realtimeReadOnce(...args: unknown[]): Promise<unknown> {
        return this.invoke('realtime', 'readOnce', args)
    }

    /**
     * Reels through the igrafy coordinator layer.
     *
     * Compatibility alias for `reels`, delegating to `posts.timelineReels`. Arguments follow the reference signature: `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `timelineReels`.
     */
    public reels(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'timelineReels', args)
    }

    /**
     * Reels timeline media through the igrafy coordinator layer.
     *
     * Compatibility alias for `reels_timeline_media`, delegating to `posts.friendsReels`. Arguments follow the reference signature: `collection_pk: str`, `amount: int`, `last_media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `friendsReels`.
     */
    public reelsTimelineMedia(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'friendsReels', args)
    }

    /**
     * Relogin helper
     *
     * Compatibility alias for `relogin`, delegating to `auth.login`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `login`.
     */
    public relogin(...args: unknown[]): Promise<unknown> {
        return this.invoke('auth', 'login', args)
    }

    /**
     * Remove bio links through the igrafy coordinator layer.
     *
     * Compatibility alias for `remove_bio_links`, delegating to `account.removeBioLinks`. Arguments follow the reference signature: `link_ids: list`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `removeBioLinks`.
     */
    public removeBioLinks(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'removeBioLinks', args)
    }

    /**
     * Report media in explore page. This is equivalent to the "not interested" button
     *
     * Compatibility alias for `report_explore_media`, delegating to `discovery.reportExploreMedia`. Arguments follow the reference signature: `media_pk: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `reportExploreMedia`.
     */
    public reportExploreMedia(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'reportExploreMedia', args)
    }

    /**
     * Send a password reset link or code.
     *
     * Compatibility alias for `reset_password`, delegating to `authFlow.resetPassword`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `resetPassword`.
     */
    public resetPassword(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'resetPassword', args)
    }

    /**
     * Search followers through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_followers`, delegating to `relationships.searchFollowers`. Arguments follow the reference signature: `user_id: str`, `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchFollowers`.
     */
    public searchFollowers(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'searchFollowers', args)
    }

    /**
     * Search followers v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_followers_v1`, delegating to `relationships.searchFollowers`. Arguments follow the reference signature: `user_id: str`, `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchFollowers`.
     */
    public searchFollowersV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'searchFollowers', args)
    }

    /**
     * Search following through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_following`, delegating to `relationships.searchFollowing`. Arguments follow the reference signature: `user_id: str`, `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchFollowing`.
     */
    public searchFollowing(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'searchFollowing', args)
    }

    /**
     * Search following v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_following_v1`, delegating to `relationships.searchFollowing`. Arguments follow the reference signature: `user_id: str`, `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchFollowing`.
     */
    public searchFollowingV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'searchFollowing', args)
    }

    /**
     * Search hashtags through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_hashtags`, delegating to `discovery.searchHashtags`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchHashtags`.
     */
    public searchHashtags(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'searchHashtags', args)
    }

    /**
     * Search music through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_music`, delegating to `discovery.searchMusic`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchMusic`.
     */
    public searchMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'searchMusic', args)
    }

    /**
     * Search users through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_users`, delegating to `discovery.searchUsers`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchUsers`.
     */
    public searchUsers(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'searchUsers', args)
    }

    /**
     * Search users v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `search_users_v1`, delegating to `discovery.searchUsers`. Arguments follow the reference signature: `query: str`, `count: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchUsers`.
     */
    public searchUsersV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'searchUsers', args)
    }

    /**
     * Send confirmation code to new email address
     *
     * Compatibility alias for `send_confirm_email`, delegating to `account.sendConfirmEmail`. Arguments follow the reference signature: `email: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendConfirmEmail`.
     */
    public sendConfirmEmail(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'sendConfirmEmail', args)
    }

    /**
     * Send confirmation code to new phone number
     *
     * Compatibility alias for `send_confirm_phone_number`, delegating to `account.confirmPhone`. Arguments follow the reference signature: `phone_number: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `confirmPhone`.
     */
    public sendConfirmPhoneNumber(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'confirmPhone', args)
    }

    /**
     * Send password reset through the igrafy coordinator layer.
     *
     * Compatibility alias for `send_password_reset`, delegating to `authExtra.forgotPassword`. Arguments follow the reference signature: `identifier: str`, `recaptcha_challenge_field: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `forgotPassword`.
     */
    public sendPasswordReset(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'forgotPassword', args)
    }

    /**
     * Send signup sms code through the igrafy coordinator layer.
     *
     * Compatibility alias for `send_signup_sms_code`, delegating to `authExtra.sendSignupCode`. Arguments follow the reference signature: `phone_number: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendSignupCode`.
     */
    public sendSignupSmsCode(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'sendSignupCode', args)
    }

    /**
     * Send request to receive code to email
     *
     * Compatibility alias for `send_verify_email`, delegating to `signupFlow.sendVerifyEmail`. Arguments follow the reference signature: `email`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendVerifyEmail`.
     */
    public sendVerifyEmail(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'sendVerifyEmail', args)
    }

    /**
     * Set contact point prefill through the igrafy coordinator layer.
     *
     * Compatibility alias for `set_contact_point_prefill`, delegating to `authExtra.preLoginFlow`. Arguments follow the reference signature: `usage: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `preLoginFlow`.
     */
    public setContactPointPrefill(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'preLoginFlow', args)
    }

    /**
     * Set external url through the igrafy coordinator layer.
     *
     * Compatibility alias for `set_external_url`, delegating to `account.setExternalUrl`. Arguments follow the reference signature: `external_url`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `setExternalUrl`.
     */
    public setExternalUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('account', 'setExternalUrl', args)
    }

    /**
     * Signup through the igrafy coordinator layer.
     *
     * Compatibility alias for `signup`, delegating to `authExtra.signup`. Arguments follow the reference signature: `username: str`, `password: str`, `email: str`, `phone_number: str`, `full_name: str`, `year: int`, `month: int`, `day: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `signup`.
     */
    public signup(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'signup', args)
    }

    /**
     * Signup caa email through the igrafy coordinator layer.
     *
     * Compatibility alias for `signup_caa_email`, delegating to `signupFlow.signupCaaEmail`. Arguments follow the reference signature: `username: str`, `password: str`, `email: str`, `full_name: str`, `year: Optional[int]`, `month: Optional[int]`, `day: Optional[int]`, `attempts: int`, `wait_seconds: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `signupCaaEmail`.
     */
    public signupCaaEmail(...args: unknown[]): Promise<unknown> {
        return this.invoke('signupFlow', 'signupCaaEmail', args)
    }

    /**
     * Small Delay
     *
     * Compatibility alias for `small_delay`, delegating to `musicUpload.smallDelay`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `smallDelay`.
     */
    public smallDelay(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'smallDelay', args)
    }

    /**
     * Get fundraiser info.
     *
     * Compatibility alias for `standalone_fundraiser_info_v1`, delegating to `misc.standaloneFundraiserInfo`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `standaloneFundraiserInfo`.
     */
    public standaloneFundraiserInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'standaloneFundraiserInfo', args)
    }

    /**
     * Getting a sticker tray from Instagram
     *
     * Compatibility alias for `sticker_tray`, delegating to `message.stickerTray`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `stickerTray`.
     */
    public stickerTray(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'stickerTray', args)
    }

    /**
     * Story delete through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_delete`, delegating to `stories.delete`. Arguments follow the reference signature: `story_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `delete`.
     */
    public storyDelete(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'delete', args)
    }

    /**
     * Download story media by media_type
     *
     * Compatibility alias for `story_download`, delegating to `stories.download`. Arguments follow the reference signature: `story_pk: str`, `filename: str`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `download`.
     */
    public storyDownload(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'download', args)
    }

    /**
     * Story download by url through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_download_by_url`, delegating to `stories.download`. Arguments follow the reference signature: `url: str`, `filename: str`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `download`.
     */
    public storyDownloadByUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'download', args)
    }

    /**
     * Story info through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_info`, delegating to `stories.info`. Arguments follow the reference signature: `story_pk: str`, `use_cache: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public storyInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'info', args)
    }

    /**
     * Story info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_info_v1`, delegating to `stories.info`. Arguments follow the reference signature: `story_pk: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public storyInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'info', args)
    }

    /**
     * Story like through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_like`, delegating to `stories.like`. Arguments follow the reference signature: `story_id: str`, `revert: bool`, `mark_seen: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `like`.
     */
    public storyLike(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'like', args)
    }

    /**
     * Story likers through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_likers`, delegating to `stories.likers`. Arguments follow the reference signature: `story_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public storyLikers(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'likers', args)
    }

    /**
     * Story likers chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_likers_chunk`, delegating to `stories.likers`. Arguments follow the reference signature: `story_pk: str`, `max_amount: int`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `likers`.
     */
    public storyLikersChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'likers', args)
    }

    /**
     * Story poll vote through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_poll_vote`, delegating to `stories.pollVote`. Arguments follow the reference signature: `story_id: str`, `poll_id: str`, `vote: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pollVote`.
     */
    public storyPollVote(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'pollVote', args)
    }

    /**
     * Story seen through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_seen`, delegating to `stories.seen`. Arguments follow the reference signature: `story_pks: List[str]`, `skipped_story_pks: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `seen`.
     */
    public storySeen(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'seen', args)
    }

    /**
     * Story unlike through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_unlike`, delegating to `stories.unlike`. Arguments follow the reference signature: `story_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unlike`.
     */
    public storyUnlike(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'unlike', args)
    }

    /**
     * Story viewers through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_viewers`, delegating to `stories.viewers`. Arguments follow the reference signature: `story_pk: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `viewers`.
     */
    public storyViewers(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'viewers', args)
    }

    /**
     * Story viewers chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `story_viewers_chunk`, delegating to `stories.viewers`. Arguments follow the reference signature: `story_pk: str`, `max_amount: int`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `viewers`.
     */
    public storyViewersChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'viewers', args)
    }

    /**
     * Sync device features through the igrafy coordinator layer.
     *
     * Compatibility alias for `sync_device_features`, delegating to `authFlow.syncDeviceFeatures`. Arguments follow the reference signature: `login: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `syncDeviceFeatures`.
     */
    public syncDeviceFeatures(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'syncDeviceFeatures', args)
    }

    /**
     * Sync launcher through the igrafy coordinator layer.
     *
     * Compatibility alias for `sync_launcher`, delegating to `authExtra.preLoginFlow`. Arguments follow the reference signature: `login: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `preLoginFlow`.
     */
    public syncLauncher(...args: unknown[]): Promise<unknown> {
        return this.invoke('authExtra', 'preLoginFlow', args)
    }

    /**
     * Anonymous IG search request
     *
     * Compatibility alias for `top_search`, delegating to `publicApi.topSearch`. Arguments follow the reference signature: `query`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `topSearch`.
     */
    public topSearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('publicApi', 'topSearch', args)
    }

    /**
     * Disable TOTP 2FA
     *
     * Compatibility alias for `totp_disable`, delegating to `authFlow.totpDisable`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `totpDisable`.
     */
    public totpDisable(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'totpDisable', args)
    }

    /**
     * Totp enable through the igrafy coordinator layer.
     *
     * Compatibility alias for `totp_enable`, delegating to `authFlow.totpEnable`. Arguments follow the reference signature: `verification_code: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `totpEnable`.
     */
    public totpEnable(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'totpEnable', args)
    }

    /**
     * Generate 2FA TOTP seed
     *
     * Compatibility alias for `totp_generate_seed`, delegating to `authFlow.totpGenerateSeed`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `totpGenerateSeed`.
     */
    public totpGenerateSeed(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'totpGenerateSeed', args)
    }

    /**
     * Track download by url through the igrafy coordinator layer.
     *
     * Compatibility alias for `track_download_by_url`, delegating to `mediaExtras.trackDownloadByUrl`. Arguments follow the reference signature: `url: str`, `filename: str`, `folder: Path`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `trackDownloadByUrl`.
     */
    public trackDownloadByUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'trackDownloadByUrl', args)
    }

    /**
     * Track info by canonical id through the igrafy coordinator layer.
     *
     * Compatibility alias for `track_info_by_canonical_id`, delegating to `discovery.trackInfo`. Arguments follow the reference signature: `music_canonical_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `trackInfo`.
     */
    public trackInfoByCanonicalId(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'trackInfo', args)
    }

    /**
     * Track info by id through the igrafy coordinator layer.
     *
     * Compatibility alias for `track_info_by_id`, delegating to `discovery.trackInfo`. Arguments follow the reference signature: `track_id: str`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `trackInfo`.
     */
    public trackInfoById(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'trackInfo', args)
    }

    /**
     * Track stream info by id through the igrafy coordinator layer.
     *
     * Compatibility alias for `track_stream_info_by_id`, delegating to `discovery.trackInfo`. Arguments follow the reference signature: `track_id: str`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `trackInfo`.
     */
    public trackStreamInfoById(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'trackInfo', args)
    }

    /**
     * Unmute posts from follow through the igrafy coordinator layer.
     *
     * Compatibility alias for `unmute_posts_from_follow`, delegating to `users.mutePosts`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `mutePosts`.
     */
    public unmutePostsFromFollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'mutePosts', [...args, true])
    }

    /**
     * Unmute stories from follow through the igrafy coordinator layer.
     *
     * Compatibility alias for `unmute_stories_from_follow`, delegating to `users.muteStories`. Arguments follow the reference signature: `user_id: str`. Mode flags are supplied automatically.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `muteStories`.
     */
    public unmuteStoriesFromFollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'muteStories', [...args, true])
    }

    /**
     * Register the local USDID public key with Instagram.
     *
     * Compatibility alias for `usdid_register`, delegating to `authFlow.usdidRegister`. Arguments follow the reference signature: `client_doc_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usdidRegister`.
     */
    public usdidRegister(...args: unknown[]): Promise<unknown> {
        return this.invoke('authFlow', 'usdidRegister', args)
    }

    /**
     * User about v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_about_v1`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public userAboutV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * User block through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_block`, delegating to `users.block`. Arguments follow the reference signature: `user_id: str`, `surface: UserBlockSurface`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `block`.
     */
    public userBlock(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'block', args)
    }

    /**
     * User clips through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_clips`, delegating to `posts.userClips`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userClips`.
     */
    public userClips(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userClips', args)
    }

    /**
     * Get a page of user's clip (reels) by Private Mobile API.
     *
     * Compatibility alias for `user_clips_chunk_v1`, delegating to `posts.userClips`. Arguments follow the reference signature: `user_id: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userClips`.
     */
    public userClipsChunkV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userClips', args)
    }

    /**
     * User clips paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_clips_paginated_v1`, delegating to `posts.userClips`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userClips`.
     */
    public userClipsPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userClips', args)
    }

    /**
     * User clips v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_clips_v1`, delegating to `posts.userClips`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userClips`.
     */
    public userClipsV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userClips', args)
    }

    /**
     * Follow a user
     *
     * Compatibility alias for `user_follow`, delegating to `users.follow`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `follow`.
     */
    public userFollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'follow', args)
    }

    /**
     * User followers through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers`, delegating to `users.followers`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `order: Optional[FOLLOWERS_ORDER]`, `use_cache: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followers`.
     */
    public userFollowers(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followers', args)
    }

    /**
     * User followers gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers_gql`, delegating to `users.followers`. Arguments follow the reference signature: `user_id: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followers`.
     */
    public userFollowersGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followers', args)
    }

    /**
     * User followers gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers_gql_chunk`, delegating to `users.followers`. Arguments follow the reference signature: `user_id: str`, `max_amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followers`.
     */
    public userFollowersGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followers', args)
    }

    /**
     * User followers private gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers_private_gql`, delegating to `relationships.privateFollowers`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `rank_token: Optional[str]`, `order: Optional[FOLLOWERS_ORDER]`, `priority: str`, `i"`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `privateFollowers`.
     */
    public userFollowersPrivateGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'privateFollowers', args)
    }

    /**
     * User followers private gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers_private_gql_chunk`, delegating to `relationships.privateFollowers`. Arguments follow the reference signature: `user_id: str`, `max_amount: int`, `max_id: Optional[Union[str, int]]`, `rank_token: Optional[str]`, `order: Optional[FOLLOWERS_ORDER]`, `priority: str`, `i"`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `privateFollowers`.
     */
    public userFollowersPrivateGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'privateFollowers', args)
    }

    /**
     * User followers v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers_v1`, delegating to `users.followers`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `order: Optional[FOLLOWERS_ORDER]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followers`.
     */
    public userFollowersV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followers', args)
    }

    /**
     * User followers v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_followers_v1_chunk`, delegating to `users.followers`. Arguments follow the reference signature: `user_id: str`, `max_amount: int`, `max_id: str`, `order: Optional[FOLLOWERS_ORDER]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followers`.
     */
    public userFollowersV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followers', args)
    }

    /**
     * User following through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following`, delegating to `users.following`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `use_cache: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `following`.
     */
    public userFollowing(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'following', args)
    }

    /**
     * User following gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following_gql`, delegating to `users.following`. Arguments follow the reference signature: `user_id: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `following`.
     */
    public userFollowingGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'following', args)
    }

    /**
     * User following gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following_gql_chunk`, delegating to `users.following`. Arguments follow the reference signature: `user_id: str`, `max_amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `following`.
     */
    public userFollowingGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'following', args)
    }

    /**
     * User following private gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following_private_gql`, delegating to `relationships.privateFollowing`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `rank_token: Optional[str]`, `order: Optional[FOLLOWERS_ORDER]`, `priority: str`, `i"`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `privateFollowing`.
     */
    public userFollowingPrivateGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'privateFollowing', args)
    }

    /**
     * User following private gql chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following_private_gql_chunk`, delegating to `relationships.privateFollowing`. Arguments follow the reference signature: `user_id: str`, `max_amount: int`, `max_id: Optional[Union[str, int]]`, `rank_token: Optional[str]`, `order: Optional[FOLLOWERS_ORDER]`, `priority: str`, `i"`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `privateFollowing`.
     */
    public userFollowingPrivateGqlChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'privateFollowing', args)
    }

    /**
     * User following v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following_v1`, delegating to `users.following`. Arguments follow the reference signature: `user_id: str`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `following`.
     */
    public userFollowingV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'following', args)
    }

    /**
     * User following v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_following_v1_chunk`, delegating to `users.following`. Arguments follow the reference signature: `user_id: str`, `max_amount: int`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `following`.
     */
    public userFollowingV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'following', args)
    }

    /**
     * Approve a pending incoming follow request
     *
     * Compatibility alias for `user_follow_request_approve`, delegating to `users.approveRequest`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `approveRequest`.
     */
    public userFollowRequestApprove(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'approveRequest', args)
    }

    /**
     * Decline a pending incoming follow request
     *
     * Compatibility alias for `user_follow_request_decline`, delegating to `users.declineRequest`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `declineRequest`.
     */
    public userFollowRequestDecline(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'declineRequest', args)
    }

    /**
     * User follow requests through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_follow_requests`, delegating to `users.followRequests`. Arguments follow the reference signature: `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followRequests`.
     */
    public userFollowRequests(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followRequests', args)
    }

    /**
     * Approve pending incoming follow requests
     *
     * Compatibility alias for `user_follow_requests_approve`, delegating to `users.approveRequest`. Arguments follow the reference signature: `user_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `approveRequest`.
     */
    public userFollowRequestsApprove(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'approveRequest', args)
    }

    /**
     * User follow requests chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_follow_requests_chunk`, delegating to `users.followRequests`. Arguments follow the reference signature: `max_amount: int`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `followRequests`.
     */
    public userFollowRequestsChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'followRequests', args)
    }

    /**
     * Decline pending incoming follow requests
     *
     * Compatibility alias for `user_follow_requests_decline`, delegating to `users.declineRequest`. Arguments follow the reference signature: `user_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `declineRequest`.
     */
    public userFollowRequestsDecline(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'declineRequest', args)
    }

    /**
     * User friendships v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_friendships_v1`, delegating to `relationships.friendships`. Arguments follow the reference signature: `user_ids: List[str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `friendships`.
     */
    public userFriendshipsV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'friendships', args)
    }

    /**
     * User friendship v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_friendship_v1`, delegating to `relationships.friendship`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `friendship`.
     */
    public userFriendshipV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'friendship', args)
    }

    /**
     * Get guides by user_id
     *
     * Compatibility alias for `user_guides_v1`, delegating to `users.guides`. Arguments follow the reference signature: `user_id: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `guides`.
     */
    public userGuidesV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'guides', args)
    }

    /**
     * User highlights through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_highlights`, delegating to `highlights.userHighlights`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userHighlights`.
     */
    public userHighlights(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'userHighlights', args)
    }

    /**
     * User highlights v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_highlights_v1`, delegating to `highlights.userHighlights`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userHighlights`.
     */
    public userHighlightsV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('highlights', 'userHighlights', args)
    }

    /**
     * User id from username through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_id_from_username`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userIdFromUsername(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * User info through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public userInfo(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * User info by username through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_by_username`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userInfoByUsername(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * User info by username gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_by_username_gql`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userInfoByUsernameGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * User info by username v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_by_username_v1`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userInfoByUsernameV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * User info by username v2 gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_by_username_v2_gql`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userInfoByUsernameV2Gql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * User info gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_gql`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public userInfoGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * User info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_v1`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`, `from_module: INFO_FROM_MODULE`, `is_app_start: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public userInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * User info v2 gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_info_v2_gql`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public userInfoV2Gql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * User medias through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_medias`, delegating to `posts.userMedias`. Arguments follow the reference signature: `user_id: int`, `amount: int`, `sleep: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userMedias`.
     */
    public userMedias(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userMedias', args)
    }

    /**
     * User medias chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_medias_chunk`, delegating to `collections.medias`. Arguments follow the reference signature: `user_id: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public userMediasChunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * User medias chunk gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_medias_chunk_gql`, delegating to `posts.userMedias`. Arguments follow the reference signature: `user_id: int`, `sleep: int`, `end_cursor`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userMedias`.
     */
    public userMediasChunkGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userMedias', args)
    }

    /**
     * Get a page of user's media by Private Mobile API.
     *
     * Compatibility alias for `user_medias_chunk_v1`, delegating to `posts.userMedias`. Arguments follow the reference signature: `user_id: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userMedias`.
     */
    public userMediasChunkV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userMedias', args)
    }

    /**
     * User medias gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_medias_gql`, delegating to `posts.userMedias`. Arguments follow the reference signature: `user_id: int`, `amount: int`, `sleep: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userMedias`.
     */
    public userMediasGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userMedias', args)
    }

    /**
     * Get a page of user's media.
     *
     * Compatibility alias for `user_medias_paginated`, delegating to `posts.userMedias`. Arguments follow the reference signature: `user_id: Union[str, int]`, `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userMedias`.
     */
    public userMediasPaginated(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userMedias', args)
    }

    /**
     * Get a page of a user's media via the private-first GraphQL path.
     *
     * Compatibility alias for `user_medias_paginated_gql`, delegating to `posts.userMedias`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `sleep: int`, `end_cursor`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userMedias`.
     */
    public userMediasPaginatedGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userMedias', args)
    }

    /**
     * User medias paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_medias_paginated_v1`, delegating to `collections.medias`. Arguments follow the reference signature: `user_id: Union[str, int]`, `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public userMediasPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * User medias v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_medias_v1`, delegating to `collections.medias`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `medias`.
     */
    public userMediasV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('collections', 'medias', args)
    }

    /**
     * Username from user id through the igrafy coordinator layer.
     *
     * Compatibility alias for `username_from_user_id`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public usernameFromUserId(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * Username from user id gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `username_from_user_id_gql`, delegating to `users.info`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `info`.
     */
    public usernameFromUserIdGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'info', args)
    }

    /**
     * Get a pinned medias
     *
     * Compatibility alias for `user_pinned_medias`, delegating to `mediaExtras.pinnedMedias`. Arguments follow the reference signature: `user_id`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `pinnedMedias`.
     */
    public userPinnedMedias(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'pinnedMedias', args)
    }

    /**
     * User related profiles gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_related_profiles_gql`, delegating to `users.relatedProfiles`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `relatedProfiles`.
     */
    public userRelatedProfilesGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'relatedProfiles', args)
    }

    /**
     * Remove a follower
     *
     * Compatibility alias for `user_remove_follower`, delegating to `users.removeFollower`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `removeFollower`.
     */
    public userRemoveFollower(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'removeFollower', args)
    }

    /**
     * User report through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_report`, delegating to `relationships.report`. Arguments follow the reference signature: `user_id: str`, `reason: USER_REPORT_REASON`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `report`.
     */
    public userReport(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'report', args)
    }

    /**
     * User short gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_short_gql`, delegating to `misc.userShortGql`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userShortGql`.
     */
    public userShortGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('misc', 'userShortGql', args)
    }

    /**
     * Users stories gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `users_stories_gql`, delegating to `stories.userStories`. Arguments follow the reference signature: `user_ids: List[str]`, `amount: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userStories`.
     */
    public usersStoriesGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'userStories', args)
    }

    /**
     * User stories through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stories`, delegating to `stories.userStories`. Arguments follow the reference signature: `user_id: str`, `amount: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userStories`.
     */
    public userStories(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'userStories', args)
    }

    /**
     * User stories gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stories_gql`, delegating to `stories.userStories`. Arguments follow the reference signature: `user_id: str`, `amount: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userStories`.
     */
    public userStoriesGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'userStories', args)
    }

    /**
     * User stories v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stories_v1`, delegating to `stories.userStories`. Arguments follow the reference signature: `user_id: str`, `amount: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userStories`.
     */
    public userStoriesV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'userStories', args)
    }

    /**
     * Get a user's stories through the modern web GraphQL API.
     *
     * Compatibility alias for `user_stories_web`, delegating to `stories.userStories`. Arguments follow the reference signature: `user_id: str`, `amount: Optional[int]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userStories`.
     */
    public userStoriesWeb(...args: unknown[]): Promise<unknown> {
        return this.invoke('stories', 'userStories', args)
    }

    /**
     * User stream by id flat through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stream_by_id_flat`, delegating to `relationships.profileStream`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `profileStream`.
     */
    public userStreamByIdFlat(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'profileStream', args)
    }

    /**
     * User stream by id v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stream_by_id_v1`, delegating to `relationships.profileStream`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `profileStream`.
     */
    public userStreamByIdV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'profileStream', args)
    }

    /**
     * User stream by username flat through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stream_by_username_flat`, delegating to `relationships.profileStream`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `profileStream`.
     */
    public userStreamByUsernameFlat(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'profileStream', args)
    }

    /**
     * User stream by username v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_stream_by_username_v1`, delegating to `relationships.profileStream`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `profileStream`.
     */
    public userStreamByUsernameV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('relationships', 'profileStream', args)
    }

    /**
     * User suggested profiles through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_suggested_profiles`, delegating to `users.suggested`. Arguments follow the reference signature: `user_id: str`, `expand_suggestion: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `suggested`.
     */
    public userSuggestedProfiles(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'suggested', args)
    }

    /**
     * Usertag medias through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMedias(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * Usertag medias gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias_gql`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: int`, `amount: int`, `sleep: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMediasGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * Usertag medias paginated through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias_paginated`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMediasPaginated(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * Usertag medias paginated gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias_paginated_gql`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `sleep: int`, `end_cursor`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMediasPaginatedGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * Usertag medias paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias_paginated_v1`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMediasPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * Usertag medias v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias_v1`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMediasV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * Usertag medias v1 chunk through the igrafy coordinator layer.
     *
     * Compatibility alias for `usertag_medias_v1_chunk`, delegating to `posts.usertagMedias`. Arguments follow the reference signature: `user_id: int`, `max_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `usertagMedias`.
     */
    public usertagMediasV1Chunk(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'usertagMedias', args)
    }

    /**
     * User unblock through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_unblock`, delegating to `users.unblock`. Arguments follow the reference signature: `user_id: str`, `surface: UserBlockSurface`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unblock`.
     */
    public userUnblock(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'unblock', args)
    }

    /**
     * Unfollow a user
     *
     * Compatibility alias for `user_unfollow`, delegating to `users.unfollow`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `unfollow`.
     */
    public userUnfollow(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'unfollow', args)
    }

    /**
     * Get a page of user's video by Private Mobile API.
     *
     * Compatibility alias for `user_videos_chunk_v1`, delegating to `posts.userVideos`. Arguments follow the reference signature: `user_id: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userVideos`.
     */
    public userVideosChunkV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userVideos', args)
    }

    /**
     * User videos paginated v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_videos_paginated_v1`, delegating to `posts.userVideos`. Arguments follow the reference signature: `user_id: str`, `amount: int`, `end_cursor: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userVideos`.
     */
    public userVideosPaginatedV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userVideos', args)
    }

    /**
     * User videos v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_videos_v1`, delegating to `posts.userVideos`. Arguments follow the reference signature: `user_id: int`, `amount: int`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `userVideos`.
     */
    public userVideosV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('posts', 'userVideos', args)
    }

    /**
     * User web profile info gql through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_web_profile_info_gql`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `user_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userWebProfileInfoGql(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * User web profile info v1 through the igrafy coordinator layer.
     *
     * Compatibility alias for `user_web_profile_info_v1`, delegating to `users.infoByUsername`. Arguments follow the reference signature: `username: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `infoByUsername`.
     */
    public userWebProfileInfoV1(...args: unknown[]): Promise<unknown> {
        return this.invoke('users', 'infoByUsername', args)
    }

    /**
     * Very small delay
     *
     * Compatibility alias for `very_small_delay`, delegating to `musicUpload.verySmallDelay`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `verySmallDelay`.
     */
    public verySmallDelay(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'verySmallDelay', args)
    }

    /**
     * Video configure through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_configure`, delegating to `mediaUpload.videoConfigure`. Arguments follow the reference signature: `upload_id: str`, `width: int`, `height: int`, `duration: int`, `thumbnail: Path`, `caption: str`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, Any]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoConfigure`.
     */
    public videoConfigure(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'videoConfigure', args)
    }

    /**
     * Video configure to story through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_configure_to_story`, delegating to `mediaUpload.videoConfigureToStory`. Arguments follow the reference signature: `upload_id: str`, `width: int`, `height: int`, `duration: int`, `thumbnail: Path`, `caption: str`, `mentions: List[StoryMention]`, `locations: List[StoryLocation]`, `links: List[StoryLink]`, `hashtags: List[StoryHashtag]`, `stickers: List[StorySticker]`, `medias: List[StoryMedia]`, `polls: List[StoryPoll]`, `thread_ids: List[int]`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoConfigureToStory`.
     */
    public videoConfigureToStory(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'videoConfigureToStory', args)
    }

    /**
     * Video download through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_download`, delegating to `mediaUpload.download`. Arguments follow the reference signature: `media_pk: int`, `folder: Path`, `overwrite: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `download`.
     */
    public videoDownload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'download', args)
    }

    /**
     * Video download by url through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_download_by_url`, delegating to `mediaExtras.videoDownloadByUrl`. Arguments follow the reference signature: `url: str`, `filename: str`, `folder: Path`, `overwrite: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoDownloadByUrl`.
     */
    public videoDownloadByUrl(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'videoDownloadByUrl', args)
    }

    /**
     * Video download by url origin through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_download_by_url_origin`, delegating to `mediaExtras.videoDownloadByUrl`. Arguments follow the reference signature: `url: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoDownloadByUrl`.
     */
    public videoDownloadByUrlOrigin(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'videoDownloadByUrl', args)
    }

    /**
     * Video refresh resources through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_refresh_resources`, delegating to `mediaExtras.refreshVideoResources`. Arguments follow the reference signature: `media_id: str`, `should_fetch_all_language_variants: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `refreshVideoResources`.
     */
    public videoRefreshResources(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaExtras', 'refreshVideoResources', args)
    }

    /**
     * Video rupload through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_rupload`, delegating to `mediaUpload.videoUpload`. Arguments follow the reference signature: `path: Path`, `thumbnail: Path`, `to_album: bool`, `to_story: bool`, `to_direct: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoUpload`.
     */
    public videoRupload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'videoUpload', args)
    }

    /**
     * Video upload through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_upload`, delegating to `mediaUpload.videoUpload`. Arguments follow the reference signature: `path: Path`, `caption: str`, `thumbnail: Path`, `usertags: List[Usertag]`, `location: Location`, `extra_data: Dict[str, Any]`, `schedule_at: Optional[Union[int, datetime]]`, `coauthor_user_ids: Optional[List[Union[int, str]]]`, `share_to_facebook: bool`, `share_to_threads: bool`, `fb_destination_id: Optional[str]`, `fb_destination_type: Optional[FbDestinationType]`, `fb_validation_bypass: Optional[List[str]]`, `threads_destination_id: Optional[str]`, `threads_validation_bypass: Optional[List[str]]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoUpload`.
     */
    public videoUpload(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'videoUpload', args)
    }

    /**
     * Video upload to cutout sticker through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_upload_to_cutout_sticker`, delegating to `musicUpload.videoUploadToCutoutSticker`. Arguments follow the reference signature: `path: Path`, `bypass_ai: bool`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoUploadToCutoutSticker`.
     */
    public videoUploadToCutoutSticker(...args: unknown[]): Promise<unknown> {
        return this.invoke('musicUpload', 'videoUploadToCutoutSticker', args)
    }

    /**
     * Video upload to direct through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_upload_to_direct`, delegating to `message.sendVideoFromFile`. Arguments follow the reference signature: `path: Path`, `caption: str`, `thumbnail: Path`, `mentions: List[StoryMention]`, `medias: List[StoryMedia]`, `thread_ids: List[int]`, `extra_data: Dict[str, str]`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `sendVideoFromFile`.
     */
    public videoUploadToDirect(...args: unknown[]): Promise<unknown> {
        return this.invoke('message', 'sendVideoFromFile', args)
    }

    /**
     * Video upload to story through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_upload_to_story`, delegating to `mediaUpload.videoUploadToStory`. Arguments follow the reference signature: `path: Path`, `caption: str`, `thumbnail: Path`, `mentions: List[StoryMention]`, `locations: List[StoryLocation]`, `links: List[StoryLink]`, `hashtags: List[StoryHashtag]`, `stickers: List[StorySticker]`, `medias: List[StoryMedia]`, `polls: List[StoryPoll]`, `extra_data: Dict[str, str]`, `resize_mode: StoryResizeMode`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoUploadToStory`.
     */
    public videoUploadToStory(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'videoUploadToStory', args)
    }

    /**
     * Video upload to story with music through the igrafy coordinator layer.
     *
     * Compatibility alias for `video_upload_to_story_with_music`, delegating to `mediaUpload.videoUploadToStory`. Arguments follow the reference signature: `path: Path`, `caption: str`, `track: Union[Track, Dict]`, `thumbnail: Optional[Path]`, `mentions: List[StoryMention]`, `locations: List[StoryLocation]`, `links: List[StoryLink]`, `hashtags: List[StoryHashtag]`, `stickers: List[StorySticker]`, `medias: List[StoryMedia]`, `polls: List[StoryPoll]`, `extra_data: Dict[str, Any]`, `audio_asset_start_time: Optional[int]`, `overlap_duration: Optional[int]`, `original_volume: float`, `music_volume: float`, `product: str`, `alacorn_session_id: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `videoUploadToStory`.
     */
    public videoUploadToStoryWithMusic(...args: unknown[]): Promise<unknown> {
        return this.invoke('mediaUpload', 'videoUploadToStory', args)
    }

    /**
     * Web search topsearch through the igrafy coordinator layer.
     *
     * Compatibility alias for `web_search_topsearch`, delegating to `discovery.topSearch`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `topSearch`.
     */
    public webSearchTopsearch(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'topSearch', args)
    }

    /**
     * Web search topsearch hashtags through the igrafy coordinator layer.
     *
     * Compatibility alias for `web_search_topsearch_hashtags`, delegating to `discovery.searchHashtags`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchHashtags`.
     */
    public webSearchTopsearchHashtags(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'searchHashtags', args)
    }

    /**
     * Return account results from Instagram's web search on a saved session.
     *
     * Compatibility alias for `web_search_users`, delegating to `discovery.searchUsers`. Arguments follow the reference signature: `query: str`.
     *
     * @param args Positional arguments in the reference order.
     * @returns The raw result produced by `searchUsers`.
     */
    public webSearchUsers(...args: unknown[]): Promise<unknown> {
        return this.invoke('discovery', 'searchUsers', args)
    }
}
