/**
 * Canonical Instagram and Facebook hosts, origins and URLs used by the library.
 *
 * Keep every hard-coded platform address here so a host change is a one-file
 * edit. Do not import from `url-guard.ts` in this module: `url-guard.ts` builds
 * its allowlist from these constants.
 */

export const INSTAGRAM_WWW_HOST = 'www.instagram.com'
export const INSTAGRAM_PRIVATE_HOST = 'i.instagram.com'
export const INSTAGRAM_WEB_HOST = 'b.i.instagram.com'
export const INSTAGRAM_API_HOST = 'api.instagram.com'
export const INSTAGRAM_GRAPH_HOST = 'graph.instagram.com'
export const INSTAGRAM_GRAPH_FACEBOOK_HOST = 'graph.facebook.com'
export const INSTAGRAM_SHORT_HOST = 'ig.me'
export const FACEBOOK_SHORT_HOST = 'fb.me'
export const FACEBOOK_RUPLOAD_HOST = 'rupload.facebook.com'
export const FACEBOOK_MQTT_HOST = 'edge-mqtt.facebook.com'
export const FACEBOOK_MQTT_MINI_HOST = 'mqtt-mini.facebook.com'

export const INSTAGRAM_WWW_ORIGIN = `https://${INSTAGRAM_WWW_HOST}`
export const INSTAGRAM_WWW_URL = `${INSTAGRAM_WWW_ORIGIN}/`
export const INSTAGRAM_LOGIN_URL = `${INSTAGRAM_WWW_ORIGIN}/accounts/login/`
export const INSTAGRAM_PRIVATE_ORIGIN = `https://${INSTAGRAM_PRIVATE_HOST}`
export const INSTAGRAM_PRIVATE_GRAPHQL_URL = `${INSTAGRAM_PRIVATE_ORIGIN}/graphql/query`
export const INSTAGRAM_WEB_GRAPHQL_URL = `https://${INSTAGRAM_WEB_HOST}/graphql_www`
export const INSTAGRAM_PUBLIC_GRAPHQL_URL = `${INSTAGRAM_WWW_ORIGIN}/graphql/query/`
export const INSTAGRAM_PUBLIC_DOC_ID_GRAPHQL_URL = `${INSTAGRAM_WWW_ORIGIN}/api/graphql`
export const INSTAGRAM_PRIVATE_DOC_ID_GRAPHQL_URL = `${INSTAGRAM_PRIVATE_ORIGIN}/api/graphql`
export const INSTAGRAM_TOP_SEARCH_URL = `${INSTAGRAM_WWW_ORIGIN}/web/search/topsearch/`
export const FACEBOOK_RUPLOAD_ORIGIN = `https://${FACEBOOK_RUPLOAD_HOST}`

/** Build a GraphQL endpoint URL for the private API host. */
export const instagramPrivateGraphqlUrl = (host: string = INSTAGRAM_PRIVATE_HOST): string =>
    `https://${host}/graphql/query`

/** Build a GraphQL endpoint URL for the web API host. */
export const instagramWebGraphqlUrl = (host: string = INSTAGRAM_WEB_HOST): string =>
    `https://${host}/graphql_www`

/** Build the `api/graphql` endpoint URL for a given host. */
export const instagramApiGraphqlUrl = (host: string = INSTAGRAM_PRIVATE_HOST): string =>
    `https://${host}/api/graphql`

/** Build an HTTPS origin from a bare host. */
export const instagramOrigin = (host: string): string => `https://${host}`

/** Build a media upload URL on the private API host (`rupload_igphoto`/`rupload_igvideo`). */
export const instagramRuploadUrl = (
    kind: 'photo' | 'video',
    entityName: string,
    host: string = INSTAGRAM_PRIVATE_HOST
): string => `https://${host}/rupload_ig${kind}/${entityName}`

/** Build a media upload URL on the Facebook rupload host. */
export const facebookRuploadUrl = (kindPath: string, entityName: string): string =>
    `${FACEBOOK_RUPLOAD_ORIGIN}/${kindPath}/${entityName}`

/** Platform hosts accepted by the low-level transport and URL guard. */
export const INSTAGRAM_ALLOWED_HOSTS = Object.freeze([
    'instagram.com',
    INSTAGRAM_WWW_HOST,
    INSTAGRAM_PRIVATE_HOST,
    INSTAGRAM_WEB_HOST,
    INSTAGRAM_API_HOST,
    INSTAGRAM_GRAPH_HOST,
    INSTAGRAM_GRAPH_FACEBOOK_HOST,
    INSTAGRAM_SHORT_HOST,
    FACEBOOK_SHORT_HOST
])

const normalizeHostValue = (host: string): string =>
    host.toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '')

/** Whether a host belongs to Instagram (including authenticated subdomains). */
export const isInstagramHost = (host: string): boolean => {
    const value = normalizeHostValue(host)
    return value === 'instagram.com' || value.endsWith('.instagram.com')
}

/** Whether credentials (cookies, CSRF and authorization) may be sent to a host. */
export const isInstagramCredentialHost = isInstagramHost

/** Build a canonical profile URL for a username. */
export const instagramProfileUrl = (username: string): string =>
    `${INSTAGRAM_WWW_ORIGIN}/${encodeURIComponent(username)}/`

/** Build a canonical post/reel code URL. */
export const instagramPostUrl = (code: string): string =>
    `${INSTAGRAM_WWW_ORIGIN}/p/${encodeURIComponent(code)}/`

/** Build a same-origin referer for a path on the public web host. */
export const instagramReferer = (path = '/'): string =>
    `${INSTAGRAM_WWW_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`
