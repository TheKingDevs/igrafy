import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asRecord, compactJson } from '@utils/json.js'
import type { JsonRecord } from '@utils/record.js'

/** Authenticated mobile GraphQL endpoint used by the private API surface. */
export const PRIVATE_GRAPHQL_URL = 'https://i.instagram.com/graphql/query'

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded; charset=UTF-8'

/** Options for a doc-id GraphQL query or mutation on the private surface. */
export interface GraphQlDocQueryOptions {
    readonly friendlyName: string
    /** `X-Root-Field-Name` header; omitted for mutations such as `setAiInfo`. */
    readonly rootField?: string
    readonly variables?: Record<string, unknown>
    readonly docId: string
    readonly priority?: string
    readonly extraHeaders?: Readonly<Record<string, string>>
}

/** Build the canonical field set used by Instagram's GraphQL endpoints. */
const graphQlFields = (
    friendlyName: string,
    variables: Record<string, unknown> | undefined,
    docId: string
): JsonRecord => ({
    method: 'post',
    pretty: 'false',
    format: 'json',
    server_timestamps: 'true',
    locale: 'user',
    fb_api_req_friendly_name: friendlyName,
    enable_canonical_naming: 'true',
    enable_canonical_variable_overrides: 'true',
    enable_canonical_naming_ambiguous_type_prefixing: 'true',
    variables: compactJson(variables ?? {}),
    client_doc_id: docId
})

/**
 * Doc-id GraphQL client for the authenticated mobile surface.
 *
 * Unlike `GraphQlApi` in `./graphql-api.js`, this client only needs a
 * `PrivateApiPort` (no `RequestContext`), so coordinators can share it
 * instead of rebuilding the form fields and headers per call.
 */
export class GraphQlClient {
    public constructor(private readonly api: PrivateApiPort) {}

    /**
     * Submit a doc-id query (or mutation, when `rootField` is omitted) to
     * `https://i.instagram.com/graphql/query` through the private API.
     */
    public async docQuery(options: GraphQlDocQueryOptions): Promise<JsonRecord> {
        const headers: Record<string, string> = {
            'Content-Type': FORM_CONTENT_TYPE,
            'X-FB-Friendly-Name': options.friendlyName,
            ...(options.rootField ? { 'X-Root-Field-Name': options.rootField } : {}),
            'X-Client-Doc-Id': options.docId,
            ...(options.priority ? { Priority: options.priority } : {}),
            ...(options.extraHeaders ?? {})
        }
        const response = await this.api.request('graphql/query', {
            method: 'POST',
            url: PRIVATE_GRAPHQL_URL,
            signed: false,
            headers,
            data: graphQlFields(options.friendlyName, options.variables, options.docId)
        })
        return asRecord(response)
    }

    /** Submit a doc-id mutation (a doc query without a root field header). */
    public async mutation(
        friendlyName: string,
        variables: Record<string, unknown>,
        docId: string
    ): Promise<JsonRecord> {
        return this.docQuery({ friendlyName, variables, docId })
    }
}
