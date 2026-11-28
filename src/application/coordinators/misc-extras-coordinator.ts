import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import { compactJson } from '../../shared/utils.js'
import {
    asJsonRecord,
    get,
    mediaIdToPk,
    paginate,
    post,
    postWithDefaults,
    type JsonRecord
} from './content-shared.js'

/** Dependencies for the small account, collection, search and GraphQL helpers. */
export interface MiscExtrasCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

interface ProfessionalConversionOptions {
    readonly toAccountType?: 2 | 3
    readonly categoryId?: string | number
    readonly shouldShowCategory?: boolean
    readonly shouldShowPublicContacts?: boolean
    readonly entryPoint?: string
    readonly creatorDestinationMigration?: boolean
    readonly extraData?: JsonRecord
}

type ProfessionalTargetOptions = Omit<ProfessionalConversionOptions, 'toAccountType'>

const COLLECTION_TYPES = '["ALL_MEDIA_AUTO_COLLECTION","PRODUCT_AUTO_COLLECTION","MEDIA"]'
const DEFAULT_CATEGORY_ID = '2347428775505624'
const AI_LABEL_DOC_ID = '85502578717429613610069073956'
const AI_LABEL_FRIENDLY_NAME = 'AIGMUpdateAccountLabelVisibilityMutation'
const USER_PROFILE_DOC_ID = '28036671149327607'
const PRIVATE_GRAPHQL_URL = 'https://i.instagram.com/graphql/query'
const PUBLIC_GRAPHQL_URL = 'https://www.instagram.com/graphql/query/'
const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded; charset=UTF-8'

const flag = (value: boolean): '1' | '0' => (value ? '1' : '0')

const textFlag = (value: boolean): 'true' | 'false' => (value ? 'true' : 'false')

/** Fields shared by the form-encoded GraphQL queries and mutations. */
const graphQlFields = (friendlyName: string, variables: JsonRecord, docId: string): JsonRecord => ({
    method: 'post',
    pretty: 'false',
    format: 'json',
    server_timestamps: 'true',
    locale: 'user',
    fb_api_req_friendly_name: friendlyName,
    enable_canonical_naming: 'true',
    enable_canonical_variable_overrides: 'true',
    enable_canonical_naming_ambiguous_type_prefixing: 'true',
    variables: compactJson(variables),
    client_doc_id: docId
})

const graphQlHeaders = (
    friendlyName: string,
    rootField: string,
    docId: string,
    priority?: string,
    extraHeaders: Readonly<Record<string, string>> = {}
): Record<string, string> => ({
    'Content-Type': FORM_CONTENT_TYPE,
    'X-FB-Friendly-Name': friendlyName,
    'X-Root-Field-Name': rootField,
    'X-Client-Doc-Id': docId,
    ...(priority ? { Priority: priority } : {}),
    ...extraHeaders
})

/** Submit a doc-id query on the authenticated mobile GraphQL surface. */
const privateGraphQl = (
    deps: MiscExtrasCoordinatorDependencies,
    friendlyName: string,
    rootField: string,
    variables: JsonRecord,
    docId: string,
    priority?: string,
    extraHeaders: Readonly<Record<string, string>> = {}
): Promise<JsonRecord> =>
    post(deps.api, 'graphql/query', graphQlFields(friendlyName, variables, docId), {
        url: PRIVATE_GRAPHQL_URL,
        signed: false,
        headers: graphQlHeaders(friendlyName, rootField, docId, priority, extraHeaders)
    })

const typeahead = (
    api: PrivateApiPort,
    endpoint: string,
    query: string,
    count: number
): Promise<JsonRecord> => {
    const params: Record<string, string | number> = {
        search_surface: 'typeahead_search_page',
        query,
        context: 'blended'
    }
    if (count) params.count = count
    return get(api, endpoint, params)
}

/** Miscellaneous REST, search and GraphQL helpers with raw JSON results. */
export class MiscExtrasCoordinator {
    public constructor(private readonly deps: MiscExtrasCoordinatorDependencies) {}

    private accountInfo(): Promise<JsonRecord> {
        return get(this.deps.api, 'accounts/current_user/', { edit: 'true' }).then((response) =>
            asJsonRecord(response.user ?? response)
        )
    }

    /** Toggle the AI-generated content label and return the refreshed account. */
    public async setAiInfo(enabled: boolean): Promise<JsonRecord> {
        await post(
            this.deps.api,
            'graphql/query',
            graphQlFields(AI_LABEL_FRIENDLY_NAME, { is_enabled: enabled }, AI_LABEL_DOC_ID),
            {
                url: PRIVATE_GRAPHQL_URL,
                signed: false,
                headers: {
                    'Content-Type': FORM_CONTENT_TYPE,
                    'X-FB-Friendly-Name': AI_LABEL_FRIENDLY_NAME,
                    'X-Client-Doc-Id': AI_LABEL_DOC_ID
                }
            }
        )
        return this.accountInfo()
    }

    private convert(options: ProfessionalConversionOptions): Promise<JsonRecord> {
        const data: JsonRecord = {
            entry_point: options.entryPoint ?? 'setting',
            creator_destination_migration: textFlag(options.creatorDestinationMigration ?? false),
            to_account_type: String(options.toAccountType ?? 3),
            category_id: String(options.categoryId ?? DEFAULT_CATEGORY_ID),
            should_show_category: flag(options.shouldShowCategory ?? true),
            should_show_public_contacts: flag(options.shouldShowPublicContacts ?? false),
            ...(options.extraData ?? {})
        }
        return postWithDefaults(this.deps, 'business/account/convert_account/', data).then(() =>
            this.accountInfo()
        )
    }

    public convertToProfessional(options: ProfessionalConversionOptions = {}): Promise<JsonRecord> {
        return this.convert(options)
    }

    public convertToBusiness(options: ProfessionalTargetOptions = {}): Promise<JsonRecord> {
        return this.convert({ ...options, toAccountType: 2 })
    }

    public convertToCreator(options: ProfessionalTargetOptions = {}): Promise<JsonRecord> {
        return this.convert({ ...options, toAccountType: 3 })
    }

    /** Resolve a collection by name, then page through its media. */
    public async collectionMediasByName(name: string, amount?: number): Promise<JsonRecord[]> {
        const collections = await paginate(
            async (maxId) =>
                get(this.deps.api, 'collections/list/', {
                    collection_types: COLLECTION_TYPES,
                    max_id: maxId ?? ''
                }),
            undefined,
            ['items'],
            ['next_max_id', 'max_id']
        )
        const found = collections.find((item) => item.name === name)
        const id = found?.collection_id ?? found?.pk ?? found?.id
        if (id === undefined) throw new Error(`Collection not found: ${name}`)
        return this.collectionMediasV1(String(id), amount)
    }

    /** Page through a numeric collection, liked media or saved posts. */
    public async collectionMediasV1(
        collectionId: string | number,
        amount?: number
    ): Promise<JsonRecord[]> {
        const id = String(collectionId)
        const endpoint = /^\d+$/.test(id)
            ? `feed/collection/${id}/`
            : id.toLowerCase() === 'liked'
              ? 'feed/liked/'
              : 'feed/saved/posts/'
        const items = await paginate(
            async (maxId) =>
                get(this.deps.api, endpoint, {
                    include_igtv_preview: 'false',
                    max_id: maxId ?? ''
                }),
            amount,
            ['items'],
            ['next_max_id', 'max_id']
        )
        return items.map((item) => asJsonRecord(item.media ?? item))
    }

    public async commentInfo(
        mediaId: string | number,
        commentId: string | number
    ): Promise<JsonRecord> {
        const response = await get(
            this.deps.api,
            `media/${mediaIdToPk(mediaId)}/comment/${String(commentId)}/info/`
        )
        return asJsonRecord(response.comment ?? response)
    }

    /** Bulk comment digest for a media id and any related ids. */
    public commentInfos(
        mediaId: string | number,
        commentIds: ReadonlyArray<string | number>
    ): Promise<JsonRecord> {
        const mediaIds = [mediaId, ...commentIds].map(String)
        return get(this.deps.api, 'media/comment_infos/', {
            can_support_carousel_mentions: 'false',
            media_ids: mediaIds.join(',')
        })
    }

    /** Media metadata shown when an explore item is opened. */
    public async explorePageMediaInfo(mediaPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, '/v1/discover/media_metadata/', {
            media_id: mediaIdToPk(mediaPk)
        })
        return asJsonRecord(response.media_or_ad ?? response)
    }

    /** Build the location sticker payload from a location info response. */
    public async locationBuild(locationPk: string | number): Promise<JsonRecord> {
        const response = await get(this.deps.api, `locations/${String(locationPk)}/location_info/`)
        const built: JsonRecord = {}
        for (const key of [
            'name',
            'address',
            'lat',
            'lng',
            'external_source',
            'facebook_places_id'
        ]) {
            if (response[key] !== undefined) built[key] = response[key]
        }
        if (built.external_source === undefined && response.facebook_places_id !== undefined) {
            built.external_source = 'facebook_places'
        }
        if (built.facebook_places_id === undefined && response.external_id !== undefined) {
            built.facebook_places_id = response.external_id
        }
        return built
    }

    /** Share an existing feed media item to the story surface. */
    public shareToStory(mediaId: string | number): Promise<JsonRecord> {
        const id = mediaIdToPk(mediaId)
        return postWithDefaults(this.deps, `media/${id}/share_to_story/`, {
            media_id: id,
            container_module: 'reel_feed_timeline'
        })
    }

    /** Compact user record from the web profile GraphQL document. */
    public async userShortGql(userId: string | number): Promise<JsonRecord> {
        const id = String(userId)
        const headers: Record<string, string> = {
            'Content-Type': FORM_CONTENT_TYPE,
            Referer: `https://www.instagram.com/${id}/`
        }
        const csrfToken = this.deps.session.cookies.csrftoken
        if (csrfToken) headers['X-CSRFToken'] = csrfToken
        const response = await post(
            this.deps.api,
            'graphql/query',
            {
                variables: compactJson({
                    enable_integrity_filters: true,
                    id,
                    render_surface: 'PROFILE',
                    __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
                    __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
                    __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
                    __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: false,
                    __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: false
                }),
                doc_id: USER_PROFILE_DOC_ID,
                server_timestamps: 'true'
            },
            { url: PUBLIC_GRAPHQL_URL, signed: false, headers }
        )
        return asJsonRecord(asJsonRecord(response.data).user)
    }

    public async newFeedExist(): Promise<boolean> {
        const response = await get(this.deps.api, 'feed/new_feed_posts_exist/')
        return response.new_feed_posts_exist === true
    }

    public standaloneFundraiserInfo(fundraiserId: string | number): Promise<JsonRecord> {
        return get(this.deps.api, `fundraiser/${String(fundraiserId)}/standalone_fundraiser_info/`)
    }

    public memoriesPog(): Promise<JsonRecord> {
        return privateGraphQl(
            this.deps,
            'MemoriesPogQuery',
            'xdt_get_story_memories_pog',
            { request: { user_id: 0 } },
            '4160563056814166588457451196'
        )
    }

    public realtimeRegionHint(): Promise<JsonRecord> {
        return privateGraphQl(
            this.deps,
            'IGRealtimeRegionHintQuery',
            'xdt_igd_msg_region',
            {},
            '52232106018313849661757113193',
            'u=3, i'
        )
    }

    public topAudioTrendsEligibleCategories(): Promise<JsonRecord> {
        return privateGraphQl(
            this.deps,
            'GetTopAudioTrendsEligibleCategories',
            'xdt_top_audio_trends_eligible_tabs',
            {},
            '10243243298540497152200027985'
        )
    }

    public updateInboxTrayLastSeen(): Promise<JsonRecord> {
        return privateGraphQl(
            this.deps,
            'UpdateInboxTrayLastSeenTimestamp',
            '__typename',
            {},
            '41048505499858972910914091441'
        )
    }

    public typeahead(query: string, amount = 30): Promise<JsonRecord> {
        return typeahead(this.deps.api, 'fbsearch/keyword_typeahead/', query, amount)
    }

    public typeaheadStream(query: string, amount = 30): Promise<JsonRecord> {
        return typeahead(this.deps.api, 'fbsearch/typeahead_stream/', query, amount)
    }
}
