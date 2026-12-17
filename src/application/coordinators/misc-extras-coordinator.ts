import { CollectionNotFound } from '@domain/errors.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { withDefaultData } from '@application/ports/private-api.js'
import {
    AccountConversionService,
    type ProfessionalConversionOptions,
    type ProfessionalTargetOptions
} from './account-conversion-service.js'
import { GraphQlHelpersCoordinator } from './graphql-helpers-coordinator.js'
import { ExploreCoordinator } from './content-explore.js'
import { FundraiserCoordinator } from './content-fundraiser.js'
import {
    asJsonRecord,
    get,
    mediaIdToPk,
    paginate,
    postWithDefaults,
    type JsonRecord
} from './content-shared.js'

/** Dependencies for the small account, collection, search and GraphQL helpers. */
export interface MiscExtrasCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

const COLLECTION_TYPES = '["ALL_MEDIA_AUTO_COLLECTION","PRODUCT_AUTO_COLLECTION","MEDIA"]'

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

/**
 * Miscellaneous REST, search and GraphQL helpers with raw JSON results.
 *
 * @deprecated Prefer the domain homes: `GraphQlHelpersCoordinator`
 * (`client.graphqlHelpers`) for the GraphQL helpers,
 * `AccountConversionService` for account conversion,
 * `ExploreCoordinator` for the explore helpers and `FundraiserCoordinator`
 * for fundraiser info. This class is kept as a facade so `client.misc.*`
 * keeps working; the remaining REST helpers (collections, comments,
 * location, typeahead) still live here pending a dedicated home.
 */
export class MiscExtrasCoordinator {
    private readonly conversion: AccountConversionService
    private readonly graphqlHelpers: GraphQlHelpersCoordinator
    private readonly explore: ExploreCoordinator
    private readonly fundraiser: FundraiserCoordinator

    public constructor(private readonly deps: MiscExtrasCoordinatorDependencies) {
        this.conversion = new AccountConversionService(deps)
        this.graphqlHelpers = new GraphQlHelpersCoordinator(deps)
        this.explore = new ExploreCoordinator(deps)
        this.fundraiser = new FundraiserCoordinator(deps)
    }

    /** Toggle the AI-generated content label and return the refreshed account. */
    public setAiInfo(enabled: boolean): Promise<JsonRecord> {
        return this.conversion.setAiInfo(enabled)
    }

    /** Boosts the profile-contextual-feed experiment (`qe/expose/`). */
    public expose(): Promise<JsonRecord> {
        const { api, session } = this.deps
        return api.request(
            'qe/expose/',
            withDefaultData(
                {
                    id: session.uuids.uuid,
                    experiment: 'ig_android_profile_contextual_feed'
                },
                session.uuids.uuid,
                session.uuids.androidDeviceId
            )
        )
    }

    public convertToProfessional(options: ProfessionalConversionOptions = {}): Promise<JsonRecord> {
        return this.conversion.convertToProfessional(options)
    }

    public convertToBusiness(options: ProfessionalTargetOptions = {}): Promise<JsonRecord> {
        return this.conversion.convertToBusiness(options)
    }

    public convertToCreator(options: ProfessionalTargetOptions = {}): Promise<JsonRecord> {
        return this.conversion.convertToCreator(options)
    }

    /** Compact user record from the web profile GraphQL document. */
    public userShortGql(userId: string | number): Promise<JsonRecord> {
        return this.graphqlHelpers.userShortGql(userId)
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
        if (id === undefined) throw new CollectionNotFound(`Collection not found: ${name}`)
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

    /**
     * Media metadata shown when an explore item is opened.
     *
     * @deprecated Use {@link ExploreCoordinator.explorePageMediaInfo} instead.
     */
    public explorePageMediaInfo(mediaPk: string | number): Promise<JsonRecord> {
        return this.explore.explorePageMediaInfo(mediaPk)
    }

    /**
     * Build the location sticker payload from a location pk or a location
     * record. A supplied `external_id_source`/`external_source` (including
     * `meta_places`) is preserved as `external_source`; the
     * `facebook_places` source is only inferred from an explicit
     * `facebook_places_id` when no source was supplied at all.
     */
    public async locationBuild(location: string | number | JsonRecord): Promise<JsonRecord> {
        let record: JsonRecord
        if (typeof location === 'object') {
            record = { ...location }
            const pk = record.pk ?? record.id
            if (pk !== undefined && !record.external_id && !record.facebook_places_id) {
                const response = await get(this.deps.api, `locations/${String(pk)}/location_info/`)
                const nested = asJsonRecord(response.location)
                record = { ...record, ...(Object.keys(nested).length ? nested : response) }
            }
        } else {
            const response = await get(
                this.deps.api,
                `locations/${String(location)}/location_info/`
            )
            const nested = asJsonRecord(response.location)
            record = Object.keys(nested).length > 0 ? nested : response
        }
        const built: JsonRecord = {}
        for (const key of ['name', 'address', 'lat', 'lng']) {
            if (record[key] !== undefined) built[key] = record[key]
        }
        const suppliedSource = record.external_id_source ?? record.external_source
        if (suppliedSource !== undefined && suppliedSource !== null && suppliedSource !== '') {
            built.external_source = suppliedSource
        } else if (record.facebook_places_id !== undefined && !record.external_id) {
            built.external_source = 'facebook_places'
        }
        const facebookPlacesId = record.facebook_places_id ?? record.external_id
        if (facebookPlacesId !== undefined) built.facebook_places_id = facebookPlacesId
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

    public async newFeedExist(): Promise<boolean> {
        const response = await get(this.deps.api, 'feed/new_feed_posts_exist/')
        return response.new_feed_posts_exist === true
    }

    /**
     * @deprecated Use {@link FundraiserCoordinator.standaloneFundraiserInfo} instead.
     */
    public standaloneFundraiserInfo(fundraiserId: string | number): Promise<JsonRecord> {
        return this.fundraiser.standaloneFundraiserInfo(fundraiserId)
    }

    public memoriesPog(): Promise<JsonRecord> {
        return this.graphqlHelpers.memoriesPog()
    }

    public realtimeRegionHint(): Promise<JsonRecord> {
        return this.graphqlHelpers.realtimeRegionHint()
    }

    public topAudioTrendsEligibleCategories(): Promise<JsonRecord> {
        return this.graphqlHelpers.topAudioTrendsEligibleCategories()
    }

    public updateInboxTrayLastSeen(): Promise<JsonRecord> {
        return this.graphqlHelpers.updateInboxTrayLastSeen()
    }

    public typeahead(query: string, amount = 30): Promise<JsonRecord> {
        return typeahead(this.deps.api, 'fbsearch/keyword_typeahead/', query, amount)
    }

    public typeaheadStream(query: string, amount = 30): Promise<JsonRecord> {
        return typeahead(this.deps.api, 'fbsearch/typeahead_stream/', query, amount)
    }
}
