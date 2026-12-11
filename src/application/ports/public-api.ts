import type { DocIdGraphQlRequestOptions } from '@infra/http/public-api.js'

export type { DocIdGraphQlRequestOptions } from '@infra/http/public-api.js'

/**
 * Minimal web GraphQL surface used by content coordinators.
 *
 * Coordinators only ever call `docIdGraphqlRequest` on the web API; depending
 * on this port instead of the concrete `PublicApi` class keeps them testable
 * with a plain stub and removes the `as never` casts from their tests.
 */
export interface PublicApiPort {
    docIdGraphqlRequest(
        docId: string,
        variables: Record<string, unknown>,
        options?: DocIdGraphQlRequestOptions
    ): Promise<Record<string, unknown>>
}
