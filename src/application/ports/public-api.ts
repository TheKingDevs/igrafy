import type { DocIdGraphQlRequestOptions, PublicRequestOptions } from '@infra/http/public-api.js'

export type { DocIdGraphQlRequestOptions, PublicRequestOptions } from '@infra/http/public-api.js'

/**
 * Minimal web surface used by content coordinators.
 *
 * Coordinators call the doc-id GraphQL route and, for the www REST routes
 * that only exist on the web surface, the plain web request helper after
 * `ensureWebSession()` mints the web cookies. Depending on this port
 * instead of the concrete `PublicApi` class keeps them testable with a
 * plain stub. The web request members are optional so existing stubs
 * keep working; coordinators fall back to the private transport when
 * they are absent.
 */
export interface PublicApiPort {
    docIdGraphqlRequest(
        docId: string,
        variables: Record<string, unknown>,
        options?: DocIdGraphQlRequestOptions
    ): Promise<Record<string, unknown>>
    /** Plain www request with browser headers and scoped cookies. */
    request?(url: string, options?: PublicRequestOptions): Promise<Record<string, unknown>>
    /** Mint the web cookies (csrftoken/mid/ig_did) when missing. */
    ensureWebSession?(): Promise<boolean>
}
