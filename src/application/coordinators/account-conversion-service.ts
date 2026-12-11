import { GraphQlClient } from '@infra/http/graphql-client.js'
import {
    asJsonRecord,
    get,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export type ProfessionalAccountType = 2 | 3

export interface ProfessionalConversionOptions {
    readonly toAccountType?: ProfessionalAccountType
    readonly categoryId?: string | number
    readonly shouldShowCategory?: boolean
    readonly shouldShowPublicContacts?: boolean
    readonly entryPoint?: string
    readonly creatorDestinationMigration?: boolean
    readonly extraData?: Record<string, unknown>
}

export type ProfessionalTargetOptions = Omit<ProfessionalConversionOptions, 'toAccountType'>

const AI_LABEL_DOC_ID = '85502578717429613610069073956'
const AI_LABEL_FRIENDLY_NAME = 'AIGMUpdateAccountLabelVisibilityMutation'
const DEFAULT_CATEGORY_ID = '2347428775505624'

/**
 * Single owner of the account conversion flows (`setAiInfo` and
 * `convertToProfessional`/`convertToBusiness`/`convertToCreator`), previously
 * duplicated between `AccountCoordinator` and `MiscExtrasCoordinator`.
 *
 * The AI-label mutation goes through the shared `GraphQlClient` on the
 * authenticated mobile GraphQL surface
 * (`https://i.instagram.com/graphql/query`); the professional conversion
 * posts to `business/account/convert_account/`. Both flows refresh the
 * account with `accounts/current_user/` afterwards.
 */
export class AccountConversionService {
    private readonly graphql: GraphQlClient

    public constructor(private readonly deps: ContentCoordinatorDependencies) {
        this.graphql = new GraphQlClient(deps.api)
    }

    public accountInfo(): Promise<JsonRecord> {
        return get(this.deps.api, 'accounts/current_user/', { edit: 'true' }).then((response) =>
            asJsonRecord(response.user ?? response)
        )
    }

    /** Toggle the AI-generated content label and return the refreshed account. */
    public async setAiInfo(enabled: boolean): Promise<JsonRecord> {
        await this.graphql.mutation(
            AI_LABEL_FRIENDLY_NAME,
            { is_enabled: enabled },
            AI_LABEL_DOC_ID
        )
        return this.accountInfo()
    }

    public async convertToProfessional(
        options: ProfessionalConversionOptions = {}
    ): Promise<JsonRecord> {
        const toAccountType = options.toAccountType ?? 3
        if (toAccountType !== 2 && toAccountType !== 3) {
            throw new Error('toAccountType must be 2 (business) or 3 (creator)')
        }
        const data: JsonRecord = {
            entry_point: options.entryPoint ?? 'setting',
            creator_destination_migration: options.creatorDestinationMigration ? 'true' : 'false',
            to_account_type: String(toAccountType),
            category_id: String(options.categoryId ?? DEFAULT_CATEGORY_ID),
            should_show_category: options.shouldShowCategory === false ? '0' : '1',
            should_show_public_contacts: options.shouldShowPublicContacts ? '1' : '0',
            ...(options.extraData ?? {})
        }
        await postWithDefaults(this.deps, 'business/account/convert_account/', data)
        return this.accountInfo()
    }

    public convertToBusiness(options: ProfessionalTargetOptions = {}): Promise<JsonRecord> {
        return this.convertToProfessional({ ...options, toAccountType: 2 })
    }

    public convertToCreator(options: ProfessionalTargetOptions = {}): Promise<JsonRecord> {
        return this.convertToProfessional({ ...options, toAccountType: 3 })
    }
}
