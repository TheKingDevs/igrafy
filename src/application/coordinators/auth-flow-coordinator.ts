import {
    createHash,
    createPrivateKey,
    createPublicKey,
    generateKeyPairSync,
    randomUUID,
    sign
} from 'node:crypto'
import type { Logger } from '@application/ports/logger.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { CaptchaChallengeRequired, ChallengeError, InstagramError } from '@domain/errors.js'
import type { SessionData } from '@domain/types/session.js'
import type { RequestContext } from '@infra/http/private-api.js'
import {
    encryptPassword as encryptPasswordWithApi,
    passwordPublicKeys as readPasswordPublicKeys
} from '@infra/auth/password.js'
import { INSTAGRAM_WEB_GRAPHQL_URL, INSTAGRAM_WEB_HOST } from '@shared/instagram-links.js'
import { asRecord, isRecord, type JsonRecord } from '@utils/record.js'

/** Verification channels supported by the Bloks two-step flow. */
export type TwoFactorMethod = 'sms' | 'totp' | 'backup'

/** Dependencies required by the authentication-flow coordinator. */
export interface AuthFlowCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly context: RequestContext
    readonly session: SessionData
    readonly logger?: Logger
}

/** RSA public key values used by the password envelope. */
export interface PasswordPublicKeys {
    readonly keyId: number
    readonly publicKey: string
}

/** Opaque Bloks contexts chaining the CAA profile-code screens. */
export interface CaaTwoFactorContexts {
    readonly entry?: string
    readonly codeEntry?: string
    readonly submit?: string
}

/** Second-factor channels offered by the CAA challenge picker. */
export type CaaTwoFactorMethod = 'EMAIL' | 'SMS' | 'AFAD'

/** Screens the CAA second-factor flow can present. */
export type CaaTwoFactorScreen =
    | 'challenge_picker'
    | 'code_entry'
    | 'approve_from_another_device'
    | 'approval_denied'
    | 'approval_expired'
    | 'approval_challenge'
    | 'approval_screen_changed'
    | 'unavailable'

/**
 * Closed name of one second-factor navigation step after the credentials
 * request. Diagnostic only: it names the step, never an endpoint, payload
 * or context value, so a bare HTTP status can be attributed exactly.
 */
export type CaaTwoFactorStep =
    | 'entrypoint'
    | 'code_entry'
    | 'try_another_way'
    | 'challenge_picker'
    | 'challenge_picker_async'
    | 'approve_from_another_device'
    | 'approve_poll'
    | 'code_entry_async'

/**
 * Closed name of the navigation gate that stopped the second-factor flow
 * because the screen that should carry the next context or parameter map
 * did not. Diagnostic only: it names what was missing, never a value.
 */
export type CaaTwoFactorGate =
    | 'entry_context'
    | 'code_entry_context'
    | 'submit_context'
    | 'picker_params'
    | 'picker_async_params'
    | 'approval_poll_action'
    | 'direct_approval_only'

/**
 * Presence-only flags describing the screen where navigation stopped:
 * which second-factor anchors, parameter maps and `context_data`
 * literals it carried. Booleans only — no anchor payload, context value
 * or server text is retained, so the flags are safe to surface in login
 * diagnostics.
 */
export interface CaaTwoFactorPresence {
    readonly code_entry_anchor_present: boolean
    readonly code_entry_async_anchor_present: boolean
    readonly challenge_picker_anchor_present: boolean
    readonly approve_anchor_present: boolean
    readonly param_map_present: boolean
    readonly context_data_literal_present: boolean
}

/** Closed outcome of waiting for a number-matching approval. */
export type CaaApprovalPollOutcome =
    | 'pending'
    | 'approved'
    | 'denied'
    | 'expired'
    | 'challenge'
    | 'screen_changed'
    | 'poll_action_missing'
    | 'poll_action_ambiguous'
    | 'timeout'
    | 'rejected'

/**
 * Closed kind of the async action an approval screen embeds for checking
 * the approval. Diagnostic only: it classifies the action the screen
 * itself carried, never its endpoint, parameters or context value.
 */
export type CaaApprovalPollActionKind =
    | 'approve_async'
    | 'approve_poll'
    | 'approve_continue'
    | 'two_step_async'
    | 'continue_async'
    | 'none'
    | 'ambiguous'

/**
 * Closed suffix class of the async action an approval screen embeds.
 * Finer than {@link CaaApprovalPollActionKind}: it distinguishes a
 * timer/refresh-style action and the two async naming shapes screens
 * use (`name_async` versus `name.async`) from a generic async action,
 * without ever retaining the action id itself. A stem outside the
 * allow-list collapses to the generic class of its naming shape.
 */
export type CaaApprovalPollActionSuffix =
    | 'approve_device_async'
    | 'number_match_async'
    | 'poll_async'
    | 'check_async'
    | 'status_async'
    | 'wait_async'
    | 'continue_async'
    | 'timer_async'
    | 'refresh_async'
    | 'reload_async'
    | 'fetch_async'
    | 'update_async'
    | 'navigation_async'
    | 'generic_dot_async'
    | 'generic_underscore_async'
    | 'generic_async'
    | 'none'
    | 'ambiguous'

/**
 * Presence-only flags for the parameters chained to the approval
 * screen's async action, by known key. Booleans only — no parameter
 * value is retained. `expression_params_present` says at least one
 * chained value was a client-side expression instead of a literal, so
 * the request the real client would send cannot be reproduced from
 * literals alone.
 */
export interface CaaApprovalPollParamPresence {
    readonly context_data_present: boolean
    readonly screen_id_present: boolean
    readonly aac_present: boolean
    readonly device_id_present: boolean
    readonly expression_params_present: boolean
}

/**
 * Presence-only flags describing an approval screen: which anchors and
 * action shapes it carried. Booleans only — no payload value, context or
 * server text is retained.
 */
export interface CaaApprovalScreenPresence {
    readonly approve_anchor_present: boolean
    readonly number_match_present: boolean
    readonly async_action_present: boolean
    readonly poll_action_present: boolean
    readonly continue_action_present: boolean
    readonly timer_present: boolean
    readonly challenge_anchor_present: boolean
    readonly login_payload_present: boolean
    readonly param_map_present: boolean
    readonly context_data_literal_present: boolean
}

/**
 * Sanitized diagnostic for the number-matching approval wait: the closed
 * outcome and step, how many poll requests ran, whether a usable async
 * action is retained for polling (and its closed kind), whether the
 * latest screen's best candidate was itself usable or ambiguous, the
 * closed kinds of that screen's candidates, how many candidate and
 * async actions it carried, whether it refreshed the action parameters,
 * and presence flags of that screen. No endpoint, parameter or context
 * value is included, so it is safe to surface in login diagnostics.
 */
export interface CaaApprovalPollDiagnostic {
    readonly outcome: CaaApprovalPollOutcome
    readonly step: CaaTwoFactorStep
    readonly polls: number
    readonly action_present: boolean
    readonly action_kind: CaaApprovalPollActionKind
    readonly action_suffix: CaaApprovalPollActionSuffix
    readonly candidate_count: number
    readonly candidate_usable: boolean
    readonly ambiguous: boolean
    readonly candidate_kinds: readonly CaaApprovalPollActionKind[]
    readonly async_action_count: number
    readonly params_refreshed: boolean
    readonly presence: CaaApprovalScreenPresence
    readonly param_presence: CaaApprovalPollParamPresence
}

/** Methods advertised by the challenge picker before a choice is made. */
export interface CaaTwoFactorOptions {
    readonly screen: CaaTwoFactorScreen
    readonly methods: readonly CaaTwoFactorMethod[]
    readonly reason?: string
    /** Step that stopped navigation, when the server rejected it. */
    readonly step?: CaaTwoFactorStep
    /** HTTP status of the rejected navigation step, when there was one. */
    readonly http_status?: number
    /** Whether a second-factor context was issued; never its value. */
    readonly context_present?: boolean
    /** Gate that stopped navigation for missing context/params, when any. */
    readonly gate?: CaaTwoFactorGate
    /** Presence flags of the screen where navigation stopped, when any. */
    readonly presence?: CaaTwoFactorPresence
}

/**
 * Outcome of picking a second factor. `number_match` carries the number the
 * login device must show while the user taps the matching one on the device
 * that received the approval notification.
 */
export interface CaaTwoFactorSelection extends CaaTwoFactorOptions {
    readonly method: CaaTwoFactorMethod | ''
    readonly number_match: string
    readonly context: string
    readonly logged_in: boolean
    /** Approval-wait diagnostic; present only for the AFAD selection. */
    readonly approval_poll?: CaaApprovalPollDiagnostic
}

/** Outcome of submitting the code for the selected second factor. */
export type CaaTwoFactorSubmitResult = JsonRecord & {
    readonly logged_in: boolean
    readonly reason: string
    readonly screen?: CaaTwoFactorScreen
    readonly methods?: readonly CaaTwoFactorMethod[]
    readonly method?: CaaTwoFactorMethod | ''
    readonly gate?: CaaTwoFactorGate
    readonly presence?: CaaTwoFactorPresence
    readonly context_present?: boolean
    readonly step?: CaaTwoFactorStep
    readonly http_status?: number
    readonly result?: JsonRecord
}

/** Options accepted while waiting for a number-matching approval. */
export interface CaaTwoFactorApprovalOptions {
    readonly timeoutMs?: number
    readonly intervalMs?: number
}

/**
 * Sanitized outcome of the pre-password device-identity registration.
 *
 * Only allow-listed scalars are retained: whether registration was attempted
 * in this process, whether it succeeded, and — when the server rejected it —
 * the numeric GraphQL error code (for example `4789001`), a short validated
 * error type, or the HTTP status. The raw error message, the device identity
 * and its key material are never copied into this object, so it is safe to
 * surface in login diagnostics. It lives in memory only and is not persisted
 * with the session.
 */
export interface UsdidRegistrationOutcome {
    readonly attempted: boolean
    readonly registered: boolean
    readonly alreadyRegistered?: boolean
    readonly graphqlErrorCode?: number
    readonly errorType?: string
    readonly httpStatus?: number
}

/** Preflight stage that stopped a CAA login before credentials were sent. */
export type CaaPreflightStage = 'usdid' | 'aac' | 'attestation'

/**
 * Sanitized name of the CAA step most recently attempted. Diagnostic
 * only: it names the step, never a payload, token or server message, so
 * a bare HTTP status (for example a 404 that may mask a challenge) can
 * be attributed to the exact request that produced it.
 */
export type CaaStage = 'usdid' | 'process' | 'attestation' | 'oauth' | 'send' | 'two_factor'

/** Persisted device-identity settings; contains private key material. */
export interface UsdidSettings {
    readonly usdid?: string
    readonly kid?: string
    readonly private_key?: string
    readonly registered?: boolean
}

const ERROR_TYPE_PATTERN = /^[a-z0-9_.-]{1,64}$/

/**
 * Extract the allow-listed diagnostic fields from a GraphQL `errors` array.
 * The first entry carrying a numeric code wins; messages are never retained.
 */
const usdidErrorFields = (
    response: JsonRecord
): Pick<UsdidRegistrationOutcome, 'graphqlErrorCode' | 'errorType'> => {
    const errors = Array.isArray(response.errors) ? response.errors : []
    for (const entry of errors) {
        if (!isRecord(entry)) continue
        const rawCode = entry.code
        const code =
            typeof rawCode === 'number'
                ? rawCode
                : typeof rawCode === 'string' && /^\d+$/.test(rawCode)
                  ? Number(rawCode)
                  : undefined
        const rawType = entry.error_type ?? entry.errorType
        const errorType =
            typeof rawType === 'string' && ERROR_TYPE_PATTERN.test(rawType) ? rawType : undefined
        if (code !== undefined && Number.isFinite(code)) {
            return { graphqlErrorCode: code, ...(errorType ? { errorType } : {}) }
        }
        if (errorType) return { errorType }
    }
    return {}
}

const CAA_TWO_FACTOR_METHODS: readonly CaaTwoFactorMethod[] = ['EMAIL', 'SMS', 'AFAD']

const CAA_APP_ID = '567067343352427'
const CAA_DOMAIN = INSTAGRAM_WEB_HOST
const CAA_PROCESS_ENDPOINT =
    'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/'
const USDID_DOC_ID = '124930351917786857261002920888'
const OFFLINE_EXPERIMENT_GROUP = 'caa_iteration_v3_perf_ig_4'
const AP_2SV_ENTRYPOINT = 'com.bloks.www.ap.two_step_verification.entrypoint_async'
const AP_2SV_CODE_ENTRY = 'com.bloks.www.ap.two_step_verification.code_entry'
const AP_2SV_CODE_ENTRY_ASYNC = AP_2SV_CODE_ENTRY + '_async'
const AP_2SV_CHALLENGE_PICKER = 'com.bloks.www.ap.two_step_verification.challenge_picker'
const AP_2SV_CHALLENGE_PICKER_ASYNC =
    'com.bloks.www.bloks.ap.two_step_verification.challenge_picker.async'
const AP_2SV_APPROVE_DEVICE = 'com.bloks.www.ap.two_step_verification.approve_from_another_device'
const AAC_KEY = 'CAA_ACCOUNT_ACCESS_CONTEXT:aac'

const compact = (value: unknown): string => JSON.stringify(value)

const parseJson = (text: string): unknown => {
    try {
        return JSON.parse(text) as unknown
    } catch {
        return null
    }
}

const readString = (source: JsonRecord, key: string): string => {
    const value = source[key]
    return typeof value === 'string' ? value : ''
}

const readSessionString = (session: SessionData, keys: readonly string[]): string => {
    for (const key of keys) {
        const value = readString(session as JsonRecord, key)
        if (value) return value
    }
    return ''
}

const collectStrings = (value: unknown, output: string[] = []): string[] => {
    if (typeof value === 'string') {
        output.push(value)
    } else if (Array.isArray(value)) {
        for (const item of value) collectStrings(item, output)
    } else if (isRecord(value)) {
        for (const item of Object.values(value)) collectStrings(item, output)
    }
    return output
}

const findStringKey = (value: unknown, key: string): string => {
    if (isRecord(value)) {
        const own = readString(value, key)
        if (own) return own
        for (const child of Object.values(value)) {
            const found = findStringKey(child, key)
            if (found) return found
        }
    } else if (Array.isArray(value)) {
        for (const child of value) {
            const found = findStringKey(child, key)
            if (found) return found
        }
    }
    return ''
}

const firstJsonString = (text: string): string => {
    const match = /"(?:\\.|[^"\\])*"/.exec(text)
    if (!match) return ''
    const parsed = parseJson(match[0])
    return typeof parsed === 'string' ? parsed : ''
}

/** Return one balanced Bloks expression while respecting quoted strings. */
const parenthesizedExpression = (value: string, start: number): string => {
    let depth = 0
    let inString = false
    let escaped = false
    for (let index = start; index < value.length; index += 1) {
        const character = value[index] ?? ''
        if (inString) {
            if (escaped) escaped = false
            else if (character === '\\') escaped = true
            else if (character === '"') inString = false
            continue
        }
        if (character === '"') inString = true
        else if (character === '(') depth += 1
        else if (character === ')') {
            depth -= 1
            if (depth === 0) return value.slice(start, index + 1)
        }
    }
    return ''
}

/** Read direct operands without flattening nested expressions or scalars. */
const expressionItems = (value: string): string[] => {
    if (!value.startsWith('(') || !value.endsWith(')')) return []
    const items: string[] = []
    let index = 1
    while (index < value.length - 1) {
        const character = value[index] ?? ''
        if (/\s/.test(character)) {
            index += 1
            continue
        }
        if (character === '(') {
            const item = parenthesizedExpression(value, index)
            if (!item) return []
            items.push(item)
            index += item.length
            continue
        }
        if (character === '"') {
            let end = index + 1
            let escaped = false
            while (end < value.length) {
                const current = value[end] ?? ''
                if (escaped) escaped = false
                else if (current === '\\') escaped = true
                else if (current === '"') {
                    end += 1
                    break
                }
                end += 1
            }
            items.push(value.slice(index, end))
            index = end
            continue
        }
        const atom = /^[^()\s"]+/.exec(value.slice(index))
        if (!atom) return []
        items.push(atom[0])
        index += atom[0].length
    }
    return items
}

/**
 * Decode one bare atom of a static parameter map. Numbers, booleans and
 * null keep their type: sending them as the strings `"1"`/`"true"`/
 * `"null"` corrupts the request the screen described. Any other atom
 * (a symbol the client would resolve) stays raw text.
 */
const decodeParamAtom = (raw: string): unknown => {
    if (raw === 'true') return true
    if (raw === 'false') return false
    if (raw === 'null') return null
    if (/^-?\d+$/.test(raw)) {
        const value = Number(raw)
        return Number.isSafeInteger(value) ? value : raw
    }
    if (/^-?\d+\.\d+$/.test(raw)) {
        const value = Number(raw)
        return Number.isFinite(value) ? value : raw
    }
    return raw
}

/** One static parameter map: literal values decoded, expressions kept raw. */
const parseParamMap = (expression: string): JsonRecord | undefined => {
    const items = expressionItems(expression)
    if (items.length !== 3 || items[0] !== 'f4i') return undefined
    const keys = expressionItems(items[1] ?? '')
    const values = expressionItems(items[2] ?? '')
    if (keys[0] !== 'dkc' || values[0] !== 'dkc' || keys.length !== values.length) {
        return undefined
    }
    const map: JsonRecord = {}
    for (let index = 1; index < keys.length; index += 1) {
        const rawKey = keys[index] ?? ''
        if (!rawKey.startsWith('"')) continue
        const key = parseJson(rawKey)
        if (typeof key !== 'string') continue
        const rawValue = values[index] ?? ''
        map[key] = rawValue.startsWith('"') ? parseJson(rawValue) : decodeParamAtom(rawValue)
    }
    return map
}

/** Any Bloks app reference; used to stop one app borrowing another's map. */
const APP_REFERENCE = /(?<![_a-zA-Z0-9])com\.(?:bloks|instagram)\.[_a-zA-Z0-9.]+/g

/**
 * Static parameter-map expressions chained to an exact Bloks app id.
 *
 * The app id must appear as an exact quoted literal and every map is
 * read from the segment between that anchor and the next app reference:
 * a screen program carries many actions, and a map past another app
 * reference belongs to a different action. Borrowing it sends a foreign
 * context to the next screen, which the server answers with a bare 404.
 * All maps in the segment count, not only the first: the action's own
 * parameters may sit in a later map of the same segment.
 */
const chainedParamMaps = (result: JsonRecord, appId: string): JsonRecord[] => {
    const maps: JsonRecord[] = []
    const anchor = compact(appId)
    for (const text of collectStrings(result)) {
        let cursor = 0
        for (;;) {
            const found = text.indexOf(anchor, cursor)
            if (found < 0) break
            cursor = found + anchor.length
            APP_REFERENCE.lastIndex = cursor
            const nextApp = APP_REFERENCE.exec(text)
            const segmentEnd = nextApp ? nextApp.index : text.length
            let mapCursor = cursor
            for (;;) {
                const mapStart = text.indexOf('(f4i', mapCursor)
                if (mapStart < 0 || mapStart >= segmentEnd) break
                const expression = parenthesizedExpression(text, mapStart)
                const map = expression ? parseParamMap(expression) : undefined
                if (map) maps.push(map)
                mapCursor = mapStart + '(f4i'.length
            }
        }
    }
    return maps
}

/**
 * Find a literal `context_data` inside one chained parameter map,
 * descending recursively through nested maps and through string values
 * that carry a nested map or a JSON object (a `server_params` may arrive
 * in either encoding). Only structure inside the map is followed — free
 * text is never scanned — so a context belonging to another action can
 * never be borrowed from here.
 */
const contextInValue = (value: unknown, depth = 0): string => {
    if (depth > 6) return ''
    if (isRecord(value)) {
        const direct = value.context_data
        if (typeof direct === 'string' && direct) return direct
        const nested = contextInValue(value.server_params, depth + 1)
        if (nested) return nested
        for (const [key, child] of Object.entries(value)) {
            if (key === 'context_data' || key === 'server_params') continue
            const found = contextInValue(child, depth + 1)
            if (found) return found
        }
        return ''
    }
    if (Array.isArray(value)) {
        for (const child of value) {
            const found = contextInValue(child, depth + 1)
            if (found) return found
        }
        return ''
    }
    if (typeof value === 'string') {
        const trimmed = value.trim()
        if (trimmed.startsWith('(f4i')) {
            const map = parseParamMap(trimmed)
            return map ? contextInValue(map, depth + 1) : ''
        }
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            const parsed = parseJson(trimmed)
            return isRecord(parsed) || Array.isArray(parsed)
                ? contextInValue(parsed, depth + 1)
                : ''
        }
    }
    return ''
}

/**
 * Read a context value chained to an exact Bloks app id.
 *
 * Only the target app's own static parameter maps count — every map in
 * the segment after the exact anchor, searched recursively through
 * nested maps and JSON-encoded `server_params` — and only a literal
 * string value is a context. A `context_data` found anywhere else in
 * the payload belongs to another action and must never be sent to this
 * screen. Structured JSON that pairs the exact app id with a sibling
 * `context_data`, `server_params` or `client_input_params` is accepted
 * as a fallback for non-program payloads.
 */
const extractContextData = (result: JsonRecord, appId: string): string => {
    for (const map of chainedParamMaps(result, appId)) {
        const context = contextInValue(map)
        if (context) return context
    }
    return chainedJsonContext(result, appId)
}

/**
 * Fallback: JSON pairing the exact app id with its own parameters.
 *
 * The pairing must be structural: one record carries the exact app id
 * as a direct value and, as siblings, a literal `context_data` or a
 * `server_params`/`client_input_params` value (record, static map or
 * JSON string) holding one. A context nested under some other record
 * is never borrowed, however close it sits in the payload. JSON text
 * is decoded and searched the same way, so an encoded action object
 * counts exactly like its structured form.
 */
const chainedJsonContext = (value: unknown, appId: string, depth = 0): string => {
    if (depth > 8) return ''
    if (isRecord(value)) {
        if (Object.values(value).some((entry) => entry === appId)) {
            const direct = value.context_data
            if (typeof direct === 'string' && direct) return direct
            for (const key of ['server_params', 'client_input_params'] as const) {
                const context = contextInValue(value[key])
                if (context) return context
            }
        }
        for (const child of Object.values(value)) {
            const found = chainedJsonContext(child, appId, depth + 1)
            if (found) return found
        }
    } else if (Array.isArray(value)) {
        for (const child of value) {
            const found = chainedJsonContext(child, appId, depth + 1)
            if (found) return found
        }
    } else if (typeof value === 'string') {
        const trimmed = value.trim()
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            const parsed = parseJson(trimmed)
            if (isRecord(parsed) || Array.isArray(parsed)) {
                const found = chainedJsonContext(parsed, appId, depth + 1)
                if (found) return found
            }
        }
        const anchor = compact(appId)
        let cursor = 0
        for (;;) {
            const found = value.indexOf(anchor, cursor)
            if (found < 0) break
            cursor = found + anchor.length
            APP_REFERENCE.lastIndex = cursor
            const nextApp = APP_REFERENCE.exec(value)
            const segment = value.slice(cursor, nextApp ? nextApp.index : undefined)
            const match = /"context_data"\s*:\s*("(?:\\.|[^"\\])*")/.exec(segment)
            if (match) {
                const parsed = parseJson(match[1] ?? '')
                if (typeof parsed === 'string' && parsed) return parsed
            }
        }
    }
    return ''
}

/**
 * Unwrap a nested `server_params` value — a nested static map, a JSON
 * string or an already-structured record — into the outer parameter map.
 */
const unwrapServerParams = (map: JsonRecord, depth = 0): JsonRecord => {
    if (depth > 6) return map
    const serverParams: unknown = map.server_params
    let inner: JsonRecord | undefined
    if (isRecord(serverParams)) {
        inner = serverParams
    } else if (typeof serverParams === 'string') {
        const trimmed = serverParams.trim()
        if (trimmed.startsWith('(f4i')) inner = parseParamMap(trimmed)
        else if (trimmed.startsWith('{')) {
            const parsed = parseJson(trimmed)
            if (isRecord(parsed)) inner = parsed
        }
    }
    if (!inner) return map
    const rest: JsonRecord = { ...map }
    delete rest.server_params
    delete rest.client_input_params
    const merged = { ...rest, ...inner }
    return 'server_params' in merged ? unwrapServerParams(merged, depth + 1) : merged
}

/**
 * Read the static parameter maps a screen embeds for a target Bloks app,
 * unwrapping a nested `server_params` map when the outer map carries one.
 */
const extractParamMaps = (result: JsonRecord, appId: string): JsonRecord[] =>
    chainedParamMaps(result, appId).map(unwrapServerParams)

/**
 * Pick the parameter map for a target app: the one matching a screen id
 * when asked, otherwise the first map in the segment that actually
 * carries a `context_data`, falling back to the first map. A segment may
 * hold several maps and the action's own parameters are not always in
 * the first one.
 */
const extractParamMap = (
    result: JsonRecord,
    appId: string,
    screenId?: string
): JsonRecord | undefined => {
    const maps = extractParamMaps(result, appId)
    if (screenId) {
        const byScreen = maps.find((map) => map.INTERNAL_INFRA_screen_id === screenId)
        if (byScreen) return byScreen
    }
    return maps.find((map) => contextInValue(map)) ?? maps[0]
}

/** Read the number the login device must show for number-matching approval. */
const extractNumberMatch = (result: JsonRecord): string => {
    const text = collectStrings(result).join('\n')
    const match = /tap\s+(\d+)\s+to\s+verify/i.exec(text) ?? /tap\s+(\d+)\b/i.exec(text)
    return match?.[1] ?? ''
}

/** Read the second-factor channels advertised by the challenge picker screen. */
const extractTwoFactorMethods = (result: JsonRecord): CaaTwoFactorMethod[] => {
    const text = collectStrings(result).join('\n')
    const found = new Set<CaaTwoFactorMethod>()
    for (const match of text.matchAll(/\bdqa\s+"[^"]*"\s+"([A-Z][A-Z_]+)"/g)) {
        const method = match[1]
        if (CAA_TWO_FACTOR_METHODS.includes(method as CaaTwoFactorMethod)) {
            found.add(method as CaaTwoFactorMethod)
        }
    }
    for (const method of CAA_TWO_FACTOR_METHODS) {
        if (new RegExp(`"initial":\\s*"${method}"`).test(text)) found.add(method)
    }
    return CAA_TWO_FACTOR_METHODS.filter((method) => found.has(method))
}

/**
 * Whether an exact app id appears in a screen program. The character
 * after the id must not extend it, so `code_entry_async` never counts
 * as a `code_entry` anchor.
 */
const anchorPresent = (text: string, appId: string): boolean => {
    let index = text.indexOf(appId)
    while (index >= 0) {
        const after = text[index + appId.length] ?? ''
        if (!/[_a-zA-Z0-9.]/.test(after)) return true
        index = text.indexOf(appId, index + 1)
    }
    return false
}

/** Presence-only flags describing one second-factor screen; no values. */
const twoFactorPresence = (result: JsonRecord): CaaTwoFactorPresence => {
    const text = collectStrings(result).join('\n')
    return {
        code_entry_anchor_present: anchorPresent(text, AP_2SV_CODE_ENTRY),
        code_entry_async_anchor_present: anchorPresent(text, AP_2SV_CODE_ENTRY_ASYNC),
        challenge_picker_anchor_present: anchorPresent(text, AP_2SV_CHALLENGE_PICKER),
        approve_anchor_present: anchorPresent(text, AP_2SV_APPROVE_DEVICE),
        param_map_present: text.includes('(f4i'),
        context_data_literal_present: text.includes('"context_data"')
    }
}

/** Presence flags for a step that never reached a second-factor screen. */
const emptyTwoFactorPresence = (): CaaTwoFactorPresence => ({
    code_entry_anchor_present: false,
    code_entry_async_anchor_present: false,
    challenge_picker_anchor_present: false,
    approve_anchor_present: false,
    param_map_present: false,
    context_data_literal_present: false
})

/**
 * Combine the presence flags of the screens that jointly decide one
 * gate. Selecting a coded channel spans two responses — the selection
 * itself and the code-entry screen it opens — and the submit context
 * may legitimately arrive in either, so a missing-context diagnostic
 * must describe both instead of blaming only the last screen read.
 */
const mergeTwoFactorPresence = (
    first: CaaTwoFactorPresence,
    second: CaaTwoFactorPresence
): CaaTwoFactorPresence => ({
    code_entry_anchor_present: first.code_entry_anchor_present || second.code_entry_anchor_present,
    code_entry_async_anchor_present:
        first.code_entry_async_anchor_present || second.code_entry_async_anchor_present,
    challenge_picker_anchor_present:
        first.challenge_picker_anchor_present || second.challenge_picker_anchor_present,
    approve_anchor_present: first.approve_anchor_present || second.approve_anchor_present,
    param_map_present: first.param_map_present || second.param_map_present,
    context_data_literal_present:
        first.context_data_literal_present || second.context_data_literal_present
})

/**
 * Methods a screen advertises, merged with the ones already known from
 * earlier screens of the same attempt so a later gate never discards
 * them. An approve-from-another-device action on the screen exposes
 * AFAD even when the picker list itself was never reached.
 */
const methodsFrom = (
    result: JsonRecord,
    prior: readonly CaaTwoFactorMethod[] = []
): CaaTwoFactorMethod[] => {
    const found = new Set<CaaTwoFactorMethod>([...prior, ...extractTwoFactorMethods(result)])
    const text = collectStrings(result).join('\n')
    if (anchorPresent(text, AP_2SV_APPROVE_DEVICE)) found.add('AFAD')
    return CAA_TWO_FACTOR_METHODS.filter((method) => found.has(method))
}

/** Remove the duplicated account access context from a parameter map. */
const omitAac = (params: JsonRecord): JsonRecord => {
    const rest = { ...params }
    delete rest.aac
    return rest
}

const delay = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms)
    })

/** One async action extracted from an approval screen, with its own params. */
interface ApprovalPollAction {
    readonly appId: string
    readonly params: JsonRecord
    readonly clientParams: JsonRecord
    readonly kind: CaaApprovalPollActionKind
    readonly suffix: CaaApprovalPollActionSuffix
    readonly paramPresence: CaaApprovalPollParamPresence
    /** False when a chained value is an expression this client cannot evaluate. */
    readonly usable: boolean
    readonly score: number
}

/** Result of scanning one approval screen for a poll/continue action. */
interface ApprovalPollExtraction {
    /** The action to invoke; absent when missing, ambiguous or unusable. */
    readonly action?: ApprovalPollAction
    /** Best candidate found, retained for the diagnostic even if unusable. */
    readonly candidate?: ApprovalPollAction
    readonly ambiguous: boolean
    readonly candidateCount: number
    /** Closed kinds of every candidate, deduplicated in score order. */
    readonly candidateKinds: readonly CaaApprovalPollActionKind[]
    readonly asyncActionCount: number
    readonly presence: CaaApprovalScreenPresence
}

/** Decode a nested parameter value: static map, JSON string or record. */
const nestedRecordValue = (value: unknown): JsonRecord | undefined => {
    if (isRecord(value)) return value
    if (typeof value !== 'string') return undefined
    const trimmed = value.trim()
    if (trimmed.startsWith('(f4i')) return parseParamMap(trimmed)
    if (trimmed.startsWith('{')) {
        const parsed = parseJson(trimmed)
        return isRecord(parsed) ? parsed : undefined
    }
    return undefined
}

/** Whether one chained parameter value is a client-side expression. */
const isExpressionValue = (value: unknown): boolean =>
    typeof value === 'string' && value.trimStart().startsWith('(')

/** Whether a value carries a client-side expression anywhere inside it. */
const containsExpression = (value: unknown, depth = 0): boolean => {
    if (depth > 6) return false
    if (isExpressionValue(value)) return true
    if (Array.isArray(value)) return value.some((child) => containsExpression(child, depth + 1))
    if (isRecord(value)) {
        return Object.values(value).some((child) => containsExpression(child, depth + 1))
    }
    return false
}

/**
 * Parameter keys whose expression value this client can supply itself
 * from the session, mirroring the fields the hand-built second-factor
 * requests already send. An expression under any other key — above
 * all `context_data`, whose value only the screen's data store knows —
 * cannot be evaluated offline: invoking the action without it sends a
 * request the screen never described, which the server answers with a
 * bare 404, so such an action is reported missing instead.
 */
const FILLABLE_CLIENT_PARAM_KEYS: ReadonlySet<string> = new Set([
    'aac',
    'device_id',
    'family_device_id',
    'machine_id',
    'auth_secure_device_id',
    'secure_family_device_id',
    'block_store_machine_id',
    'accounts_list',
    'has_whatsapp_installed',
    'is_whatsapp_installed',
    'cloud_trust_token',
    'network_bssid'
])
const FILLABLE_SERVER_PARAM_KEYS: ReadonlySet<string> = new Set([
    'aac',
    'device_id',
    'family_device_id',
    'machine_id',
    'INTERNAL_INFRA_screen_id',
    'screen_id'
])

/** Whether every expression in a parameter map sits under a fillable key. */
const expressionsFillable = (params: JsonRecord, fillable: ReadonlySet<string>): boolean =>
    Object.entries(params).every(
        ([key, value]) =>
            key === 'client_input_params' ||
            key === 'server_params' ||
            !containsExpression(value) ||
            fillable.has(key)
    )

/** Whether a parameter map carries at least one literal scalar value. */
const hasLiteralValue = (params: JsonRecord): boolean =>
    Object.entries(params).some(
        ([key, value]) =>
            key !== 'client_input_params' &&
            key !== 'server_params' &&
            ((typeof value === 'string' && value.length > 0 && !isExpressionValue(value)) ||
                typeof value === 'number' ||
                typeof value === 'boolean')
    )

/** Presence-only flags for the params chained to one candidate action. */
const approvalParamPresence = (
    serverParams: JsonRecord,
    clientParams: JsonRecord
): CaaApprovalPollParamPresence => {
    const has = (key: string): boolean => key in serverParams || key in clientParams
    return {
        context_data_present: has('context_data'),
        screen_id_present: has('INTERNAL_INFRA_screen_id') || has('screen_id'),
        aac_present: has('aac'),
        device_id_present: has('device_id'),
        expression_params_present:
            Object.values(serverParams).some((value) => containsExpression(value)) ||
            Object.values(clientParams).some((value) => containsExpression(value))
    }
}

/** Every distinct Bloks app id a screen program references, in order. */
const referencedAppIds = (result: JsonRecord): string[] => {
    const ids: string[] = []
    const seen = new Set<string>()
    for (const text of collectStrings(result)) {
        const pattern = new RegExp(APP_REFERENCE.source, 'g')
        for (const match of text.matchAll(pattern)) {
            const id = match[0].replace(/\.+$/, '')
            if (id && !seen.has(id)) {
                seen.add(id)
                ids.push(id)
            }
        }
    }
    return ids
}

/** Presence-only flags describing one approval screen; no values. */
const approvalScreenPresence = (
    result: JsonRecord,
    appIds: readonly string[]
): CaaApprovalScreenPresence => {
    const text = collectStrings(result).join('\n')
    const lower = text.toLowerCase()
    return {
        approve_anchor_present: anchorPresent(text, AP_2SV_APPROVE_DEVICE),
        number_match_present: extractNumberMatch(result) !== '',
        async_action_present: appIds.some((id) => id.includes('async')),
        poll_action_present: appIds.some((id) => /(poll|check|status|wait)/.test(id)),
        continue_action_present: appIds.some((id) => id.includes('continue')),
        timer_present: lower.includes('timer'),
        challenge_anchor_present:
            lower.includes('com.instagram.challenge') || lower.includes('captcha'),
        login_payload_present: text.includes('login_response'),
        param_map_present: text.includes('(f4i'),
        context_data_literal_present: text.includes('"context_data"')
    }
}

/**
 * Actions that must never be polled: navigation to another second
 * factor, dismissing the screen, resending, or restarting the login.
 * Invoking one could cancel or replace the pending approval instead of
 * observing it. The approval screen app itself is excluded for the same
 * reason: re-opening it re-renders the waiting screen and, in live
 * evidence, never reflected an approval made on the other device.
 */
const APPROVAL_POLL_EXCLUSIONS: readonly string[] = [
    'challenge_picker',
    'code_entry',
    'entrypoint',
    'method_picker',
    'try_another',
    'cancel',
    'close',
    'dismiss',
    'help',
    'logout',
    'resend',
    'forgot',
    'recover',
    'send_login',
    'process_client_data',
    'oauth',
    'password'
]

/** Whether an action id is navigation/dismissal rather than a poll. */
const isApprovalNavigation = (appId: string): boolean => {
    if (/(^|[._])back([._]|$)/.test(appId)) return true
    // A navigation action is a user tap, not a poll — unless it belongs
    // to the approval itself, where it may be the continue step.
    return appId.includes('navigation') && !appId.includes('approve')
}

/** Closed kind of one candidate approval action id. */
const approvalActionKind = (appId: string): CaaApprovalPollActionKind => {
    const approve = appId.includes('approve')
    if (approve && /(poll|check|status|wait)/.test(appId)) return 'approve_poll'
    if (approve && appId.includes('continue')) return 'approve_continue'
    if (approve) return 'approve_async'
    if (appId.includes('continue')) return 'continue_async'
    return 'two_step_async'
}

/** Allow-listed stem words for the closed suffix class of an action. */
const APPROVAL_SUFFIX_STEMS: readonly (readonly [string, CaaApprovalPollActionSuffix])[] = [
    ['poll', 'poll_async'],
    ['check', 'check_async'],
    ['status', 'status_async'],
    ['wait', 'wait_async'],
    ['continue', 'continue_async'],
    ['timer', 'timer_async'],
    ['refresh', 'refresh_async'],
    ['reload', 'reload_async'],
    ['fetch', 'fetch_async'],
    ['update', 'update_async'],
    ['navigation', 'navigation_async']
]

/**
 * Closed suffix class of one candidate action id. Only allow-listed
 * stem words are distinguished; anything else collapses to the generic
 * class of its naming shape (`name.async` versus `name_async`), so the
 * diagnostic separates a timer/refresh action from a plain async one
 * without retaining the id.
 */
const approvalActionSuffix = (appId: string): CaaApprovalPollActionSuffix => {
    if (appId.includes('approve_from_another_device')) return 'approve_device_async'
    if (appId.includes('number_match')) return 'number_match_async'
    const segments = appId.split('.')
    const last = segments[segments.length - 1] ?? ''
    const stem =
        last === 'async'
            ? (segments[segments.length - 2] ?? '')
            : last.endsWith('_async')
              ? last.slice(0, -'_async'.length)
              : last
    const words = stem.split('_')
    for (const [word, suffix] of APPROVAL_SUFFIX_STEMS) {
        if (words.includes(word)) return suffix
    }
    if (last === 'async') return 'generic_dot_async'
    if (last.endsWith('_async')) return 'generic_underscore_async'
    return 'generic_async'
}

/**
 * Score one candidate approval action, or reject it. A candidate must
 * belong to the approval/second-factor/login-continuation family and
 * signal an async check (async, poll, continue, check, status, wait or
 * confirm); anything else on the screen is navigation or decoration.
 */
const approvalActionScore = (appId: string): number => {
    if (appId === AP_2SV_APPROVE_DEVICE) return -1
    if (isApprovalNavigation(appId)) return -1
    if (APPROVAL_POLL_EXCLUSIONS.some((part) => appId.includes(part))) return -1
    if (!/(async|poll|continue|check|status|wait|confirm)/.test(appId)) return -1
    const approve = appId.includes('approve') || appId.includes('number_match')
    const twoStep = appId.includes('two_step_verification') || appId.includes('two_factor')
    const loginContinue = appId.includes('caa') && appId.includes('login')
    if (!approve && !twoStep && !loginContinue) return -1
    let score = approve ? 100 : twoStep ? 70 : 50
    if (/(poll|check|status|wait)/.test(appId)) score += 10
    if (appId.includes('continue')) score += 5
    if (appId.includes('async')) score += 5
    return score
}

/**
 * Parameters of one candidate action: the first static map chained to
 * its exact id, unwrapping a `server_params`/`client_input_params`
 * wrapper when present. Only that first map belongs to the action —
 * later maps in the segment describe other components of the screen,
 * and borrowing one (for example the first later map that happens to
 * carry a `context_data`) sends a foreign context the server rejects.
 */
const chainedActionParams = (
    result: JsonRecord,
    appId: string
): { readonly serverParams: JsonRecord; readonly clientParams: JsonRecord } | undefined => {
    const first = chainedParamMaps(result, appId)[0]
    if (!first) return undefined
    return {
        serverParams: unwrapServerParams(first),
        clientParams: nestedRecordValue(first.client_input_params) ?? {}
    }
}

/**
 * Extract the async poll/continue action an approval screen embeds.
 *
 * The action is read from the screen program itself: its app id plus
 * the first parameter map chained to that exact id, so no context is
 * ever borrowed from another action or component. The highest-scoring
 * candidate wins; a tie between distinct actions is reported as
 * ambiguous instead of guessing, because invoking the wrong action
 * could cancel the pending approval. A candidate whose chained values
 * include an expression this client cannot evaluate (see
 * {@link FILLABLE_CLIENT_PARAM_KEYS}) is retained for the diagnostic
 * but never invoked: the caller stops with the named
 * `poll_action_missing` outcome instead of sending a request missing
 * the field the expression would have supplied. No endpoint is
 * invented, and the approval screen is never re-opened as a poll.
 */
const extractApprovalPoll = (result: JsonRecord): ApprovalPollExtraction => {
    const appIds = referencedAppIds(result)
    const presence = approvalScreenPresence(result, appIds)
    const asyncActionCount = appIds.filter((id) => id.includes('async')).length
    const candidates: ApprovalPollAction[] = []
    for (const appId of appIds) {
        const baseScore = approvalActionScore(appId)
        if (baseScore < 0) continue
        const chained = chainedActionParams(result, appId)
        if (!chained) continue
        const { serverParams, clientParams } = chained
        // A candidate whose values are all expressions still counts: it
        // is reported missing with its param presence instead of
        // vanishing from the diagnostic.
        if (
            !hasLiteralValue(serverParams) &&
            !hasLiteralValue(clientParams) &&
            Object.keys(serverParams).length === 0 &&
            Object.keys(clientParams).length === 0
        ) {
            continue
        }
        let score = baseScore
        if (contextInValue(serverParams) || contextInValue(clientParams)) score += 10
        const screenId = serverParams.INTERNAL_INFRA_screen_id
        if (typeof screenId === 'string' && screenId.includes('approve')) score += 5
        candidates.push({
            appId,
            params: serverParams,
            clientParams,
            kind: approvalActionKind(appId),
            suffix: approvalActionSuffix(appId),
            paramPresence: approvalParamPresence(serverParams, clientParams),
            usable:
                expressionsFillable(serverParams, FILLABLE_SERVER_PARAM_KEYS) &&
                expressionsFillable(clientParams, FILLABLE_CLIENT_PARAM_KEYS),
            score
        })
    }
    candidates.sort((left, right) => right.score - left.score)
    const best = candidates[0]
    const ambiguous = Boolean(best && candidates[1] && candidates[1].score === best.score)
    return {
        ...(best && !ambiguous && best.usable ? { action: best } : {}),
        ...(best ? { candidate: best } : {}),
        ambiguous,
        candidateCount: candidates.length,
        candidateKinds: [...new Set(candidates.map((candidate) => candidate.kind))],
        asyncActionCount,
        presence
    }
}

/**
 * Classify one approval-screen response without retaining its text:
 * a named terminal state (denied, expired, challenge), still waiting,
 * or a screen that changed without a session. Terminal markers are
 * checked before the waiting markers because a terminal screen may
 * still carry an approval candidate or anchor in a back/close action.
 *
 * A response that re-embeds an approval-family candidate is still a
 * waiting screen even when that new candidate cannot be invoked (its
 * chained values need client-side expression evaluation, or several
 * candidates tie): the previously retained action keeps polling until
 * approval, a named terminal state or the timeout, instead of the
 * wait stopping after one poll as a changed screen.
 */
const classifyApprovalScreen = (
    result: JsonRecord,
    extraction: ApprovalPollExtraction
): 'denied' | 'expired' | 'challenge' | 'screen_changed' | 'waiting' => {
    const text = collectStrings(result).join('\n').toLowerCase()
    if (/\b(denied|declined|rejected)\b/.test(text) || text.includes('not approved')) {
        return 'denied'
    }
    if (
        /\b(expired|expiry|timeout)\b/.test(text) ||
        text.includes('timed out') ||
        text.includes('no longer valid')
    ) {
        return 'expired'
    }
    if (
        text.includes('challenge_required') ||
        text.includes('checkpoint') ||
        extraction.presence.challenge_anchor_present
    ) {
        return 'challenge'
    }
    const approvalCandidate =
        extraction.candidateKinds.some((kind) => kind.startsWith('approve_')) ||
        extraction.candidate?.suffix === 'approve_device_async'
    if (
        extraction.presence.approve_anchor_present ||
        extraction.presence.number_match_present ||
        extraction.action ||
        approvalCandidate ||
        text.includes('waiting for approval') ||
        text.includes('check your other device')
    ) {
        return 'waiting'
    }
    return 'screen_changed'
}

/** Read the server-issued account access context from a CAA Bloks response. */
const extractAac = (result: JsonRecord): string => {
    const payload = asRecord(asRecord(result.layout).bloks_payload)
    const nodes = Array.isArray(payload.data) ? payload.data : []
    for (const node of nodes) {
        const info = asRecord(asRecord(node).data)
        if (info.key !== AAC_KEY) continue
        if (typeof info.initial === 'string' && info.initial.trim()) return info.initial.trim()
        if (typeof info.initial_lispy === 'string') {
            const value = firstJsonString(info.initial_lispy)
            if (value) return value
        }
    }
    return ''
}

/**
 * Decode an embedded login payload without changing the raw response.
 * A Bloks payload can reference several branches at once (a success
 * action beside a fallback instruction), so every candidate string is
 * examined and the first one carrying extractable session material
 * (authorization header or sessionid cookie) wins; a bare reference
 * with neither never masks a later executable branch. The embedded
 * fields are accepted as JSON strings or already-decoded records, and
 * cookies as a header string, a record or a list of header strings.
 */
const extractLoginPayload = (result: JsonRecord): JsonRecord => {
    let first: JsonRecord | undefined
    for (const text of collectStrings(result)) {
        if (!text.includes('login_response')) continue
        const parsed = parseJson(text)
        if (!isRecord(parsed) || !('login_response' in parsed)) continue
        const login =
            typeof parsed.login_response === 'string'
                ? parseJson(parsed.login_response)
                : parsed.login_response
        const headers =
            typeof parsed.headers === 'string' ? parseJson(parsed.headers) : parsed.headers
        const cookies: JsonRecord = {}
        const cookieParts: string[] = []
        if (typeof parsed.cookies === 'string') cookieParts.push(...parsed.cookies.split(';'))
        if (Array.isArray(parsed.cookies)) {
            for (const entry of parsed.cookies) {
                if (typeof entry === 'string') cookieParts.push(...entry.split(';'))
            }
        }
        if (isRecord(parsed.cookies)) {
            for (const [name, value] of Object.entries(parsed.cookies)) {
                if (typeof value === 'string' && value) cookies[name] = value
            }
        }
        for (const part of cookieParts) {
            const pair = part.trim().replace(/^Set-Cookie:\s*/i, '')
            const separator = pair.indexOf('=')
            if (separator < 1) continue
            const name = pair.slice(0, separator).trim()
            if (name) cookies[name] = pair.slice(separator + 1).trim()
        }
        const candidate: JsonRecord = {
            login_response: isRecord(login) ? login : {},
            headers: isRecord(headers) ? headers : {},
            cookies,
            raw: parsed
        }
        first ??= candidate
        const headerRecord = candidate.headers as JsonRecord
        const hasAuthorization = Object.entries(headerRecord).some(
            ([name, value]) =>
                name.toLowerCase() === 'ig-set-authorization' &&
                typeof value === 'string' &&
                value !== ''
        )
        if (hasAuthorization || typeof cookies.sessionid === 'string') return candidate
    }
    return first ?? {}
}

const parseAuthorization = (header: string): JsonRecord => {
    const encoded = header.slice(header.lastIndexOf(':') + 1).trim()
    const parsed = parseJson(Buffer.from(encoded, 'base64').toString('utf8'))
    return isRecord(parsed) ? parsed : {}
}

const withDefaultData = (session: SessionData, data: JsonRecord = {}): JsonRecord => ({
    _uuid: session.uuids.uuid,
    device_id: session.uuids.androidDeviceId,
    ...data
})

const methodChallenge = (method: TwoFactorMethod): string =>
    method === 'backup' ? 'backup_codes' : method

const normalizeBackupCode = (code: string): string => code.trim().replace(/[\s-]+/g, '')

/** Normalize an 8-digit backup code (strip spaces/dashes); other codes pass through untouched. */
const normalizeVerificationCode = (code: string): string => {
    const normalized = normalizeBackupCode(code)
    return /^\d{8}$/.test(normalized) ? normalized : code
}

const base64Url = (value: Buffer): string => value.toString('base64url')

/** Static device/network signals expected by current CAA login screens. */
const caaDeviceNetworkInfo = (): JsonRecord => ({
    active_subscriptions_info: null,
    default_subscription_info: {
        network_type: null,
        is_data_roaming: 1,
        is_esim: null,
        is_gsm_roaming: 0,
        is_sim_sms_capable: null,
        is_mobile_data_enabled: 1,
        sim_carrier_id: 1,
        sim_carrier_id_name: null,
        sim_state: 5,
        sim_operator: '310260',
        sim_operator_name: 'T-Mobile',
        signal_strength: null,
        group_id_level_1: null,
        network_operator: '310260'
    },
    is_airplane_mode: 0,
    is_active_network_cellular: 0,
    is_device_sms_capable: 1,
    sim_count: 1,
    is_wifi: 1
})

/** The accepted "keystore unavailable" attestation header payload. */
const attestationParams = (nonce: string): string =>
    compact({
        attestation: [
            {
                version: 2,
                type: 'keystore',
                errors: [-1013],
                challenge_nonce: nonce,
                signed_nonce: '',
                key_hash: ''
            }
        ]
    })

const entrypointParams = (
    contextData: string,
    session: SessionData,
    context: RequestContext
): JsonRecord => ({
    client_input_params: {
        auth_secure_device_id: '',
        accounts_list: [],
        has_whatsapp_installed: 0,
        family_device_id: session.uuids.phoneId,
        machine_id: context.mid ?? ''
    },
    server_params: {
        use_open_instead_of_push: 0,
        context_data: contextData,
        INTERNAL__latency_qpl_marker_id: 36707139,
        INTERNAL__latency_qpl_instance_id: Date.now(),
        device_id: session.uuids.uuid,
        use_close_instead_of_back: 0
    }
})

/** High-value authentication and account-security flows sharing one session. */
export class AuthFlowCoordinator {
    /**
     * Ephemeral CAA state. The account access context and waterfall id are
     * issued for one login attempt: they live only in this coordinator,
     * never in the persisted session, and a fresh waterfall is minted for
     * every prepare/process step.
     */
    private caaAac = ''
    private caaWaterfallId = ''
    private lastCaaResult: JsonRecord = {}
    private lastUsdidOutcome?: UsdidRegistrationOutcome
    private lastPreflightStage?: CaaPreflightStage
    private lastStage?: CaaStage
    private lastTwoFactorStep?: CaaTwoFactorStep
    private twoFactorFailure?: { readonly step: CaaTwoFactorStep; readonly httpStatus: number }
    private twoFactorGate?: {
        readonly gate: CaaTwoFactorGate
        readonly presence: CaaTwoFactorPresence
    }
    private twoFactorState: {
        entryContext: string
        pickerParams?: JsonRecord
        /**
         * Approval parameters chained to the approve app by an entrypoint
         * that routes straight to approval, with no code-entry screen and
         * no challenge picker in between.
         */
        directApprovalParams?: JsonRecord
        /** Presence flags of that entrypoint screen, for diagnostics. */
        directApprovalPresence?: CaaTwoFactorPresence
        methods: CaaTwoFactorMethod[]
        selectedMethod: CaaTwoFactorMethod | ''
        submitContext: string
        /** Presence flags of the selection/code-entry screens, for diagnostics. */
        submitPresence?: CaaTwoFactorPresence
        approvalParams?: JsonRecord
        approvalPoll?: ApprovalPollAction
        /** Best candidate on the latest screen, even when not invocable. */
        approvalCandidate?: ApprovalPollAction
        /** Whether that latest candidate itself could be invoked. */
        approvalCandidateUsable?: boolean
        /** Whether the latest screen tied distinct candidate actions. */
        approvalPollAmbiguous?: boolean
        approvalCandidateCount?: number
        /** Closed kinds of the latest screen's candidates. */
        approvalCandidateKinds?: readonly CaaApprovalPollActionKind[]
        approvalAsyncActionCount?: number
        approvalParamsRefreshed?: boolean
        approvalPresence?: CaaApprovalScreenPresence
        numberMatch: string
    } = { entryContext: '', methods: [], selectedMethod: '', submitContext: '', numberMatch: '' }

    public constructor(private readonly deps: AuthFlowCoordinatorDependencies) {}

    /**
     * Sanitized outcome of the most recent device-identity registration in
     * this process, or `undefined` when none ran yet. Returns a frozen copy;
     * see {@link UsdidRegistrationOutcome} for what is (and is not) retained.
     */
    public lastUsdidRegistrationOutcome(): UsdidRegistrationOutcome | undefined {
        return this.lastUsdidOutcome ? Object.freeze({ ...this.lastUsdidOutcome }) : undefined
    }

    /** Stage that stopped the most recent CAA preflight, when it failed. */
    public lastCaaPreflightStage(): CaaPreflightStage | undefined {
        return this.lastPreflightStage
    }

    /** Sanitized name of the CAA step most recently attempted. */
    public lastCaaStage(): CaaStage | undefined {
        return this.lastStage
    }

    /** Closed name of the second-factor step most recently attempted. */
    public lastCaaTwoFactorStep(): CaaTwoFactorStep | undefined {
        return this.lastTwoFactorStep
    }

    /**
     * Presence-only CAA diagnostics: whether the access context, the
     * attestation nonce and the Bloks versioning id exist, never their
     * values. Distinguishes a step that failed for missing preflight
     * material from one the server rejected outright.
     */
    public caaDiagnosticFlags(): {
        readonly aac_present: boolean
        readonly attestation_nonce_present: boolean
        readonly bloks_versioning_id_present: boolean
    } {
        return {
            aac_present: Boolean(this.aac()),
            attestation_nonce_present: Boolean(this.attestationNonce()),
            bloks_versioning_id_present: Boolean(this.bloksVersion())
        }
    }

    /** Open the two-step verification entrypoint for the current context. */
    public twoFactorEntryPoint(deviceId?: string): Promise<JsonRecord> {
        const { session, context } = this.deps
        const device = deviceId || session.uuids.androidDeviceId
        return this.bloksRequest('bloks/apps/com.bloks.www.two_step_verification.entrypoint/', {
            client_input_params: {
                device_id: device,
                is_whatsapp_installed: 0,
                machine_id: context.mid ?? ''
            },
            server_params: {
                should_fallback_to_sms: 0,
                family_device_id: session.uuids.phoneId,
                device_id: device,
                two_step_verification_context: this.twoFactorContext(),
                flow_source: 'two_factor_login'
            }
        })
    }

    /** Open the screen that lists the available second factors. */
    public twoFactorMethodPicker(): Promise<JsonRecord> {
        const { session } = this.deps
        return this.bloksRequest('bloks/apps/com.bloks.www.two_step_verification.method_picker/', {
            client_input_params: { is_whatsapp_installed: 0 },
            server_params: {
                should_fallback_to_sms: 0,
                device_id: session.uuids.androidDeviceId,
                two_step_verification_context: this.twoFactorContext(),
                flow_source: 'two_factor_login'
            }
        })
    }

    /** Select sms, totp or backup codes in the picker. */
    public selectTwoFactorMethod(method: TwoFactorMethod): Promise<JsonRecord> {
        const { session } = this.deps
        return this.bloksRequest(
            'bloks/async_action/com.bloks.www.two_step_verification.method_picker.navigation.async/',
            {
                client_input_params: {
                    selected_method: methodChallenge(method),
                    cloud_trust_token: null,
                    network_bssid: null
                },
                server_params: {
                    should_fallback_to_sms: 0,
                    device_id: session.uuids.androidDeviceId,
                    spectra_reg_login_data: null,
                    two_step_verification_context: this.twoFactorContext(),
                    flow_source: 'two_factor_login'
                }
            }
        )
    }

    /** Submit a TOTP verification code. */
    public enterTotpCode(code: string): Promise<JsonRecord> {
        return this.verifyTwoFactorCode(code, 'totp')
    }

    /** Submit a backup code, ignoring spaces and dashes. */
    public enterBackupCode(code: string): Promise<JsonRecord> {
        return this.verifyTwoFactorCode(code, 'backup')
    }

    /** Submit a second factor to the Bloks verification action. */
    public async verifyTwoFactorCode(code: string, method?: TwoFactorMethod): Promise<JsonRecord> {
        const { session, context } = this.deps
        const inferred: TwoFactorMethod = /^\d{8}$/.test(normalizeBackupCode(code))
            ? 'backup'
            : 'totp'
        const selected = method ?? inferred
        const value = selected === 'backup' ? normalizeBackupCode(code) : code
        const response = await this.bloksRequest(
            'bloks/async_action/com.bloks.www.two_step_verification.verify_code.async/',
            {
                client_input_params: {
                    auth_secure_device_id: '',
                    block_store_machine_id: '',
                    code: value,
                    should_trust_device: 1,
                    family_device_id: session.uuids.phoneId,
                    device_id: session.uuids.androidDeviceId,
                    cloud_trust_token: null,
                    network_bssid: null,
                    machine_id: context.mid ?? ''
                },
                server_params: {
                    should_fallback_to_sms: 0,
                    device_id: session.uuids.androidDeviceId,
                    spectra_reg_login_data: null,
                    challenge: methodChallenge(selected),
                    two_step_verification_context: this.twoFactorContext(),
                    flow_source: 'two_factor_login'
                }
            }
        )
        this.applyLoginResponse(response)
        return response
    }

    /** Open the CAA login homepage and retain its account access context. */
    public caaProcessClientData(data: JsonRecord = {}): Promise<JsonRecord> {
        const { session } = this.deps
        // A new attempt starts here: mint a fresh waterfall and drop any
        // access context from an earlier attempt before asking for a new one.
        this.caaWaterfallId = randomUUID()
        this.caaAac = ''
        this.clearLegacyCaaSessionState(true)
        const waterfallId = this.caaWaterfallId
        return this.bloksRequest(
            CAA_PROCESS_ENDPOINT,
            {
                is_from_logged_out: false,
                logged_out_user: '',
                qpl_join_id: null,
                family_device_id: session.uuids.phoneId,
                device_id: session.uuids.androidDeviceId,
                offline_experiment_group: OFFLINE_EXPERIMENT_GROUP,
                waterfall_id: waterfallId,
                logout_source: '',
                show_internal_settings: false,
                last_auto_login_time: 0,
                disable_auto_login: false,
                qe_device_id: session.uuids.uuid,
                use_auto_login_interstitial: true,
                disable_recursive_auto_login_interstitial: true,
                auto_login_interstitial_experiment_group_name: '',
                is_from_logged_in_switcher: false,
                switcher_logged_in_uid: '',
                account_list: [],
                blocked_uid: [],
                INTERNAL_INFRA_THEME: 'THREE_NEUTRAL_GRAY',
                layered_homepage_experiment_group: 'Deploy: Not in Experiment',
                launched_url: '',
                sim_phone_numbers: [],
                is_from_registration_reminder: false,
                ...data
            },
            { rememberAac: true }
        )
    }

    /** Run the OAuth token preflight that follows the CAA homepage. */
    public async caaOAuthTokenFetch(
        token: string,
        username = this.deps.session.username ?? ''
    ): Promise<JsonRecord> {
        const { session } = this.deps
        if (token) this.caaAac = token
        this.clearLegacyCaaSessionState(true)
        const waterfallId = this.waterfallId()
        return this.bloksRequest(
            'bloks/async_action/com.bloks.www.caa.login.oauth.token.fetch.async/',
            {
                client_input_params: {
                    username_input: username,
                    si_device_param_network_info: caaDeviceNetworkInfo(),
                    aac: token || this.aac(),
                    lois_settings: { lois_token: '' },
                    cloud_trust_token: null,
                    zero_balance_state: '',
                    network_bssid: null
                },
                server_params: {
                    is_from_logged_out: 0,
                    layered_homepage_experiment_group: 'Deploy: Not in Experiment',
                    device_id: session.uuids.androidDeviceId,
                    login_surface: 'login_home',
                    waterfall_id: waterfallId,
                    INTERNAL__latency_qpl_instance_id: Date.now(),
                    is_platform_login: 0,
                    login_entry_point: 'logged_out',
                    INTERNAL__latency_qpl_marker_id: 36707139,
                    family_device_id: session.uuids.phoneId,
                    offline_experiment_group: OFFLINE_EXPERIMENT_GROUP,
                    access_flow_version: 'pre_mt_behavior',
                    is_from_logged_in_switcher: 0,
                    qe_device_id: session.uuids.uuid
                }
            }
        )
    }

    /** Run device registration, client data, attestation and OAuth preflight. */
    public async caaLoginPrepare(email: string): Promise<boolean> {
        this.lastPreflightStage = undefined
        this.lastStage = undefined
        this.lastTwoFactorStep = undefined
        this.twoFactorFailure = undefined
        this.twoFactorGate = undefined
        let usdidOk = true
        if (this.registered()) {
            this.lastUsdidOutcome = {
                attempted: false,
                registered: true,
                alreadyRegistered: true
            }
            // Refresh the signed identity header on every prepare when a
            // key is stored, even though registration itself is skipped.
            this.refreshUsdidHeaderFromSession()
        } else {
            this.lastStage = 'usdid'
            usdidOk = await this.usdidRegister().catch((error: unknown) => {
                this.lastPreflightStage = 'usdid'
                throw error
            })
        }
        // No early return on a rejected registration or a missing access
        // context: attestation always runs, OAuth runs whenever an access
        // context was issued, and readiness is decided only at the end.
        // Each step is named before it runs so a bare HTTP status from
        // any of them is attributable without retaining server text.
        this.lastStage = 'process'
        await this.caaProcessClientData()
        this.setSessionValue('attestationChallengeNonce', '')
        this.setSessionValue('attestationKeyNonce', '')
        this.lastStage = 'attestation'
        await this.requestAttestation()
        if (this.aac()) {
            this.lastStage = 'oauth'
            await this.caaOAuthTokenFetch(this.aac(), email)
        }
        const ready = Boolean(this.aac() && this.attestationNonce())
        if (!ready) {
            this.lastPreflightStage = !usdidOk ? 'usdid' : !this.aac() ? 'aac' : 'attestation'
            if (!usdidOk) {
                const outcome = this.lastUsdidOutcome
                this.deps.logger?.warn('CAA preflight: device registration failed', {
                    ...(outcome?.graphqlErrorCode !== undefined
                        ? { graphqlErrorCode: outcome.graphqlErrorCode }
                        : {}),
                    ...(outcome?.httpStatus !== undefined ? { httpStatus: outcome.httpStatus } : {})
                })
            }
        }
        return ready
    }

    /**
     * Send the CAA credentials request for a contact point.
     *
     * When no account access context is available yet, the preflight
     * (`caaLoginPrepare`) runs first instead of failing: callers such as
     * `login-caa.ts` can send credentials without preparing explicitly.
     *
     * A top-level `clientData.captcha_token` (set by the captcha retry in
     * `login()`) is forwarded into `client_input_params`; an explicit
     * `clientData.client_input_params.captcha_token` override wins.
     */
    public async caaLoginSendRequest(
        email: string,
        options: { readonly password?: string; readonly clientData?: JsonRecord } = {}
    ): Promise<JsonRecord> {
        const { session, context } = this.deps
        if (!this.aac()) {
            const prepared = await this.caaLoginPrepare(email)
            if (!prepared || !this.aac()) {
                throw new Error('CAA login requires a prepared account access context')
            }
        }
        const aac = this.aac()

        const password = options.password ?? ''
        const encrypted = password.startsWith('#PWD_')
            ? password
            : password
              ? await this.passwordEncrypt(password)
              : ''
        const waterfallId = this.waterfallId()
        const inputId = randomUUID().replace(/-/g, '').slice(0, 4) + 'ig'
        const clientOverrides = asRecord(options.clientData?.client_input_params)
        const serverOverrides = asRecord(options.clientData?.server_params)
        const captchaToken =
            typeof options.clientData?.captcha_token === 'string'
                ? options.clientData.captcha_token
                : ''
        const nonce = this.attestationNonce()

        this.lastStage = 'send'
        const response = await this.bloksRequest(
            'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/',
            {
                client_input_params: {
                    blocked_uids: [],
                    aac,
                    sim_phones: [],
                    aymh_accounts: [],
                    network_bssid: null,
                    secure_family_device_id: '',
                    has_granted_read_contacts_permissions: 0,
                    auth_secure_device_id: '',
                    has_whatsapp_installed: 0,
                    si_device_param_network_info: caaDeviceNetworkInfo(),
                    password: encrypted,
                    sso_token_map_json_string: '',
                    block_store_machine_id: '',
                    ig_vetted_device_nonces: null,
                    cloud_trust_token: null,
                    event_flow: 'login_manual',
                    password_contains_non_ascii: String(
                        !Array.from(password).every((char) => char.charCodeAt(0) <= 127)
                    ).toLowerCase(),
                    client_known_key_hash: '',
                    sso_accounts_auth_data: [],
                    encrypted_msisdn: '',
                    has_granted_read_phone_permissions: 0,
                    app_manager_id: '',
                    should_show_nested_nta_from_aymh: 0,
                    device_id: session.uuids.androidDeviceId,
                    zero_balance_state: '',
                    login_attempt_count: 1,
                    machine_id: context.mid ?? '',
                    flash_call_permission_status: {
                        READ_PHONE_STATE: 'DENIED',
                        READ_CALL_LOG: 'DENIED',
                        ANSWER_PHONE_CALLS: 'DENIED'
                    },
                    accounts_list: [],
                    gms_incoming_call_retriever_eligibility: 'eligible',
                    family_device_id: session.uuids.phoneId,
                    fb_ig_device_id: [],
                    device_emails: [],
                    try_num: 1,
                    lois_settings: { lois_token: '' },
                    event_step: 'home_page',
                    headers_infra_flow_id: '',
                    openid_tokens: {},
                    contact_point: email,
                    ...(captchaToken ? { captcha_token: captchaToken } : {}),
                    ...clientOverrides
                },
                server_params: {
                    should_trigger_override_login_2fa_action: 0,
                    is_from_logged_out: 0,
                    should_trigger_override_login_success_action: 0,
                    login_credential_type: 'none',
                    server_login_source: 'login',
                    waterfall_id: waterfallId,
                    two_step_login_type: 'one_step_login',
                    login_source: 'Login',
                    is_platform_login: 0,
                    login_entry_point: 'logged_out',
                    INTERNAL__latency_qpl_marker_id: 36707139,
                    is_from_aymh: 0,
                    offline_experiment_group: OFFLINE_EXPERIMENT_GROUP,
                    is_from_landing_page: 0,
                    left_nav_button_action: 'NONE',
                    password_text_input_id: `${inputId}:82`,
                    is_from_empty_password: 0,
                    is_from_msplit_fallback: 0,
                    ar_event_source: 'login_home_page',
                    qe_device_id: session.uuids.uuid,
                    username_text_input_id: `${inputId}:81`,
                    layered_homepage_experiment_group: 'Deploy: Not in Experiment',
                    device_id: session.uuids.androidDeviceId,
                    login_surface: 'login_home',
                    INTERNAL__latency_qpl_instance_id: Date.now(),
                    reg_flow_source: 'login_home_native_integration_point',
                    is_caa_perf_enabled: 1,
                    credential_type: 'password',
                    is_from_password_entry_page: 0,
                    caller: 'gslr',
                    family_device_id: session.uuids.phoneId,
                    is_from_assistive_id: 0,
                    access_flow_version: 'pre_mt_behavior',
                    is_from_logged_in_switcher: 0,
                    ...serverOverrides
                }
            },
            {
                headers: nonce ? { 'X-IG-Attest-Params': attestationParams(nonce) } : {}
            }
        )
        this.lastCaaResult = response
        return response
    }

    /** Run the complete CAA login and report whether a session was obtained. */
    public async caaLogin(
        username: string,
        password: string,
        clientData: JsonRecord = {}
    ): Promise<JsonRecord> {
        const prepared = await this.caaLoginPrepare(username)
        if (!prepared) {
            return {
                logged_in: false,
                two_step_verification_context: '',
                result: {},
                two_step: {},
                reason: 'CAA preflight did not return account access and attestation data',
                ...(this.lastPreflightStage ? { preflight_stage: this.lastPreflightStage } : {}),
                ...(this.lastStage ? { caa_stage: this.lastStage } : {}),
                ...this.caaDiagnosticFlags(),
                ...(this.lastUsdidOutcome ? { usdid: { ...this.lastUsdidOutcome } } : {})
            }
        }
        const result = await this.caaLoginSendRequest(username, { password, clientData })
        const loggedIn = this.applyLoginResponse(result)
        let twoStep: JsonRecord = {}
        if (!loggedIn && this.needsTwoStep(result)) {
            // The credentials request routed this login to a second
            // factor. Start from clean state so methods or contexts from
            // an earlier attempt can never be reported for this account.
            this.twoFactorState = {
                entryContext: extractContextData(result, AP_2SV_ENTRYPOINT),
                methods: [],
                selectedMethod: '',
                submitContext: '',
                numberMatch: ''
            }
            this.twoFactorFailure = undefined
            this.twoFactorGate = undefined
            const code =
                typeof clientData.verification_code === 'string' ? clientData.verification_code : ''
            const requestedMethod =
                typeof clientData.two_factor_method === 'string'
                    ? clientData.two_factor_method.toUpperCase()
                    : ''
            try {
                if (code) {
                    // An 8-digit code is a backup code: normalize it the
                    // same way the legacy two-factor flow does first.
                    twoStep = await this.caaResolveTwoFactor(normalizeVerificationCode(code))
                } else if (requestedMethod) {
                    const selection = await this.caaSelectTwoFactor(requestedMethod)
                    twoStep = { ...selection }
                } else {
                    const options = await this.caaTwoFactorOptions()
                    twoStep = {
                        logged_in: false,
                        screen: options.screen,
                        methods: options.methods,
                        number_match: '',
                        ...(options.step ? { step: options.step } : {}),
                        ...(options.http_status !== undefined
                            ? { http_status: options.http_status }
                            : {}),
                        ...(options.gate ? { gate: options.gate } : {}),
                        ...(options.presence ? { presence: options.presence } : {}),
                        reason: options.reason ?? 'two-factor method required'
                    }
                }
            } catch (error) {
                // A bare 404 from a navigation step must not mask the
                // second factor the credentials request already asked
                // for: report it as a two-factor outcome naming the
                // step. Challenge and captcha errors keep propagating.
                if (!this.recordTwoFactorFailure(error)) throw error
                twoStep = this.twoFactorFailureOutcome()
            }
            twoStep = {
                required: true,
                context_present: this.twoFactorContextPresent(),
                ...twoStep
            }
        }
        const success = loggedIn || twoStep.logged_in === true
        return {
            logged_in: success,
            two_step_verification_context: loggedIn
                ? ''
                : this.twoFactorContext() || findStringKey(result, 'two_step_verification_context'),
            result,
            two_step: twoStep,
            reason: success ? '' : String(twoStep.reason ?? 'CAA login did not return a session'),
            ...(this.lastStage ? { caa_stage: this.lastStage } : {}),
            ...this.caaDiagnosticFlags(),
            ...(this.lastUsdidOutcome ? { usdid: { ...this.lastUsdidOutcome } } : {})
        }
    }

    /**
     * One second-factor request, named before it runs so the diagnostic
     * stage advances past `send` to the real post-send step.
     */
    private twoFactorRequest(
        step: CaaTwoFactorStep,
        endpoint: string,
        params: JsonRecord
    ): Promise<JsonRecord> {
        this.lastStage = 'two_factor'
        this.lastTwoFactorStep = step
        return this.bloksRequest(endpoint, params)
    }

    /**
     * Stop navigation at a named gate: record which context or parameter
     * map was missing plus presence flags of the screen that should have
     * carried it, and keep the methods already advertised so the outcome
     * still reports what the account offers.
     */
    private closeTwoFactorGate(
        gate: CaaTwoFactorGate,
        screen: JsonRecord,
        methods: readonly CaaTwoFactorMethod[]
    ): false {
        this.twoFactorGate = { gate, presence: twoFactorPresence(screen) }
        this.twoFactorState.methods = [...methods]
        return false
    }

    /** Gate diagnostic for an unavailable outcome; empty when none closed. */
    private twoFactorGateDiagnostic(): {
        readonly gate?: CaaTwoFactorGate
        readonly presence?: CaaTwoFactorPresence
    } {
        return this.twoFactorGate
            ? { gate: this.twoFactorGate.gate, presence: { ...this.twoFactorGate.presence } }
            : {}
    }

    /** Retain what the latest approval screen carried for the poll wait. */
    private rememberApprovalScreen(extraction: ApprovalPollExtraction): void {
        if (extraction.action) {
            this.twoFactorState.approvalPoll = extraction.action
            this.twoFactorState.approvalParamsRefreshed = true
        } else {
            // The latest screen embedded no usable action. Any action
            // retained from an earlier screen stays in use for polling;
            // the diagnostic below still describes this screen's own
            // candidate, so a non-invocable or ambiguous re-embedded
            // candidate is distinguishable from the retained action.
            this.twoFactorState.approvalParamsRefreshed = false
        }
        this.twoFactorState.approvalCandidate = extraction.candidate
        this.twoFactorState.approvalCandidateUsable = Boolean(extraction.action)
        this.twoFactorState.approvalPollAmbiguous = extraction.ambiguous
        this.twoFactorState.approvalCandidateCount = extraction.candidateCount
        this.twoFactorState.approvalCandidateKinds = extraction.candidateKinds
        this.twoFactorState.approvalAsyncActionCount = extraction.asyncActionCount
        this.twoFactorState.approvalPresence = extraction.presence
    }

    /** Sanitized approval-wait diagnostic from the retained screen state. */
    private approvalPollDiagnostic(
        outcome: CaaApprovalPollOutcome,
        step: CaaTwoFactorStep,
        polls: number
    ): CaaApprovalPollDiagnostic {
        const state = this.twoFactorState
        return {
            outcome,
            step,
            polls,
            action_present: Boolean(state.approvalPoll),
            action_kind: state.approvalPoll
                ? state.approvalPoll.kind
                : state.approvalPollAmbiguous
                  ? 'ambiguous'
                  : (state.approvalCandidate?.kind ?? 'none'),
            action_suffix: state.approvalPoll
                ? state.approvalPoll.suffix
                : state.approvalPollAmbiguous
                  ? 'ambiguous'
                  : (state.approvalCandidate?.suffix ?? 'none'),
            candidate_count: state.approvalCandidateCount ?? 0,
            candidate_usable: state.approvalCandidateUsable === true,
            ambiguous: state.approvalPollAmbiguous === true,
            candidate_kinds: [...(state.approvalCandidateKinds ?? [])],
            async_action_count: state.approvalAsyncActionCount ?? 0,
            params_refreshed: state.approvalParamsRefreshed === true,
            param_presence: (state.approvalCandidate ?? state.approvalPoll)?.paramPresence ?? {
                context_data_present: false,
                screen_id_present: false,
                aac_present: false,
                device_id_present: false,
                expression_params_present: false
            },
            presence: state.approvalPresence ?? {
                approve_anchor_present: false,
                number_match_present: false,
                async_action_present: false,
                poll_action_present: false,
                continue_action_present: false,
                timer_present: false,
                challenge_anchor_present: false,
                login_payload_present: false,
                param_map_present: false,
                context_data_literal_present: false
            }
        }
    }

    /** Sanitized unavailable outcome for a closed navigation gate. */
    private twoFactorGateOutcome(): JsonRecord {
        return {
            logged_in: false,
            screen: 'unavailable',
            methods: [...this.twoFactorState.methods],
            number_match: '',
            context_present: this.twoFactorContextPresent(),
            ...this.twoFactorGateDiagnostic(),
            reason: this.twoFactorGate
                ? `two-factor navigation stopped at ${this.twoFactorGate.gate}`
                : 'missing two-step verification contexts'
        }
    }

    /** Whether a second-factor context exists; presence only, never value. */
    private twoFactorContextPresent(): boolean {
        return Boolean(
            this.twoFactorState.entryContext ||
            this.twoFactorContext() ||
            extractContextData(this.lastCaaResult, AP_2SV_ENTRYPOINT)
        )
    }

    /**
     * Record a bare HTTP 404 from second-factor navigation. The server
     * answers an unavailable or mismatched navigation step with a plain
     * 404 that carries no challenge payload; that must not hide the
     * second factor already requested. Typed challenge/captcha errors
     * and every other status are left to propagate untouched.
     */
    private recordTwoFactorFailure(error: unknown): boolean {
        if (
            !(error instanceof InstagramError) ||
            error.status !== 404 ||
            error instanceof ChallengeError ||
            error instanceof CaptchaChallengeRequired
        ) {
            return false
        }
        this.twoFactorFailure = {
            step: this.lastTwoFactorStep ?? 'entrypoint',
            httpStatus: 404
        }
        return true
    }

    /** Sanitized two-factor outcome for a rejected navigation step. */
    private twoFactorFailureOutcome(): JsonRecord {
        const failure = this.twoFactorFailure ?? {
            step: this.lastTwoFactorStep ?? 'entrypoint',
            httpStatus: 404
        }
        return {
            logged_in: false,
            screen: 'unavailable',
            methods: [...this.twoFactorState.methods],
            number_match: '',
            step: failure.step,
            http_status: failure.httpStatus,
            context_present: this.twoFactorContextPresent(),
            ...this.twoFactorGateDiagnostic(),
            reason: `two-factor navigation failed at ${failure.step} (HTTP ${failure.httpStatus})`
        }
    }

    /** Advance the CAA challenge up to the screen that lists the second factors. */
    private async caaPrepareTwoFactor(contexts: CaaTwoFactorContexts = {}): Promise<boolean> {
        try {
            return await this.caaPrepareTwoFactorSteps(contexts)
        } catch (error) {
            if (this.recordTwoFactorFailure(error)) return false
            throw error
        }
    }

    /**
     * Open the challenge picker from its parameter map and retain the
     * async parameters a selection is submitted with. Reached either
     * through the code-entry screen's "try another way" navigation or
     * directly from the entrypoint when it routes straight to the picker.
     */
    private async openChallengePicker(
        entryContext: string,
        pickerParams: JsonRecord,
        priorMethods: readonly CaaTwoFactorMethod[]
    ): Promise<boolean> {
        const pickerResult = await this.twoFactorRequest(
            'challenge_picker',
            `bloks/apps/${AP_2SV_CHALLENGE_PICKER}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: omitAac(pickerParams)
            }
        )
        const methods = methodsFrom(pickerResult, priorMethods)
        const asyncParams = extractParamMap(pickerResult, AP_2SV_CHALLENGE_PICKER_ASYNC)
        if (!asyncParams) {
            return this.closeTwoFactorGate('picker_async_params', pickerResult, methods)
        }

        this.twoFactorState = {
            entryContext,
            pickerParams: asyncParams,
            methods,
            selectedMethod: '',
            submitContext: '',
            numberMatch: ''
        }
        this.twoFactorGate = undefined
        return true
    }

    /**
     * Retain the approval parameters an entrypoint chained directly to
     * the approve app, replacing any picker/code/approval state from an
     * earlier navigation. Only the map in the approve app's own segment
     * counts; a bare anchor retains nothing.
     */
    private retainDirectApproval(
        entryContext: string,
        entryResult: JsonRecord,
        entryMethods: readonly CaaTwoFactorMethod[]
    ): boolean {
        const directApprovalParams = extractParamMap(
            entryResult,
            AP_2SV_APPROVE_DEVICE,
            'approve_from_another_device'
        )
        if (!directApprovalParams) return false
        this.twoFactorState = {
            entryContext,
            directApprovalParams,
            directApprovalPresence: twoFactorPresence(entryResult),
            methods: entryMethods.includes('AFAD') ? [...entryMethods] : [...entryMethods, 'AFAD'],
            selectedMethod: '',
            submitContext: '',
            numberMatch: ''
        }
        return true
    }

    private async caaPrepareTwoFactorSteps(contexts: CaaTwoFactorContexts = {}): Promise<boolean> {
        const { session, context } = this.deps
        this.twoFactorGate = undefined
        // Re-navigating to the picker invalidates any code screen an
        // earlier selection opened: its submit context must never be
        // reused for a channel chosen after this prepare. Direct
        // approval parameters from an earlier entrypoint are likewise
        // dropped up front; only this prepare may retain fresh ones.
        this.twoFactorState.submitContext = ''
        this.twoFactorState.submitPresence = undefined
        this.twoFactorState.directApprovalParams = undefined
        this.twoFactorState.directApprovalPresence = undefined
        const entryContext =
            contexts.entry ||
            this.twoFactorState.entryContext ||
            extractContextData(this.lastCaaResult, AP_2SV_ENTRYPOINT)
        if (!entryContext) {
            return this.closeTwoFactorGate(
                'entry_context',
                this.lastCaaResult,
                methodsFrom(this.lastCaaResult)
            )
        }

        const entryResult = await this.twoFactorRequest(
            'entrypoint',
            `bloks/async_action/${AP_2SV_ENTRYPOINT}/`,
            entrypointParams(entryContext, session, context)
        )
        // Methods the entrypoint already advertises (including an
        // approve-from-another-device action) survive every later gate.
        const entryMethods = methodsFrom(entryResult)
        const codeContext = contexts.codeEntry || extractContextData(entryResult, AP_2SV_CODE_ENTRY)
        if (!codeContext) {
            // Some accounts route straight from the entrypoint to the
            // challenge picker, with no code-entry screen in between.
            const directPickerParams = extractParamMap(entryResult, AP_2SV_CHALLENGE_PICKER)
            if (directPickerParams) {
                return this.openChallengePicker(entryContext, directPickerParams, entryMethods)
            }
            // Other accounts route straight from the entrypoint to
            // approval on another device: no code-entry context and no
            // picker parameters, only the parameter map chained to the
            // approve app itself. Retain exactly that map — a bare
            // approve anchor, or a map chained to another action, still
            // stops at the gate below instead of borrowing parameters.
            if (this.retainDirectApproval(entryContext, entryResult, entryMethods)) {
                this.twoFactorGate = undefined
                return true
            }
            return this.closeTwoFactorGate('code_entry_context', entryResult, entryMethods)
        }

        const codeEntryResult = await this.twoFactorRequest(
            'code_entry',
            `bloks/apps/${AP_2SV_CODE_ENTRY}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: {
                    context_data: codeContext,
                    show_close_button: 0,
                    device_id: session.uuids.uuid,
                    INTERNAL_INFRA_screen_id: 'generic_code_entry',
                    is_dismissable: 1
                }
            }
        )
        const codeEntryMethods = methodsFrom(codeEntryResult, entryMethods)
        const submitContext =
            contexts.submit || extractContextData(codeEntryResult, AP_2SV_CODE_ENTRY_ASYNC)
        if (!submitContext) {
            return this.closeTwoFactorGate('submit_context', codeEntryResult, codeEntryMethods)
        }

        const navigation = await this.twoFactorRequest(
            'try_another_way',
            `bloks/async_action/${AP_2SV_CODE_ENTRY_ASYNC}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: {
                    context_data: submitContext,
                    is_try_another_way: true,
                    device_id: session.uuids.uuid
                }
            }
        )
        const navigationMethods = methodsFrom(navigation, codeEntryMethods)
        const pickerParams = extractParamMap(navigation, AP_2SV_CHALLENGE_PICKER)
        if (!pickerParams) {
            return this.closeTwoFactorGate('picker_params', navigation, navigationMethods)
        }

        return this.openChallengePicker(entryContext, pickerParams, navigationMethods)
    }

    /** List the second-factor channels offered for the pending CAA login. */
    public async caaTwoFactorOptions(
        contexts: CaaTwoFactorContexts = {}
    ): Promise<CaaTwoFactorOptions> {
        if (!(await this.caaPrepareTwoFactor(contexts))) {
            if (this.twoFactorFailure) {
                const outcome = this.twoFactorFailureOutcome()
                return {
                    screen: 'unavailable',
                    methods: [...this.twoFactorState.methods],
                    step: this.twoFactorFailure.step,
                    http_status: this.twoFactorFailure.httpStatus,
                    context_present: this.twoFactorContextPresent(),
                    ...this.twoFactorGateDiagnostic(),
                    reason: String(outcome.reason)
                }
            }
            return {
                screen: 'unavailable',
                methods: [...this.twoFactorState.methods],
                context_present: this.twoFactorContextPresent(),
                ...this.twoFactorGateDiagnostic(),
                reason: this.twoFactorGate
                    ? `two-factor navigation stopped at ${this.twoFactorGate.gate}`
                    : 'missing two-step verification contexts'
            }
        }
        if (this.twoFactorState.directApprovalParams) {
            // The entrypoint routed straight to approval: AFAD is the
            // available channel and selecting it opens the approval
            // screen with the retained parameters. No picker was opened,
            // so do not declare one.
            return {
                screen: 'approve_from_another_device',
                methods: [...this.twoFactorState.methods],
                context_present: this.twoFactorContextPresent(),
                reason: 'two-factor method required'
            }
        }
        return {
            screen: 'challenge_picker',
            methods: this.twoFactorState.methods,
            context_present: this.twoFactorContextPresent()
        }
    }

    /**
     * Pick a second factor. Choosing AFAD ("approve from another device")
     * opens the number-matching screen and returns the number to display.
     */
    public async caaSelectTwoFactor(
        method: CaaTwoFactorMethod | string,
        contexts: CaaTwoFactorContexts = {}
    ): Promise<CaaTwoFactorSelection> {
        try {
            return await this.caaSelectTwoFactorSteps(method, contexts)
        } catch (error) {
            if (!this.recordTwoFactorFailure(error)) throw error
            const outcome = this.twoFactorFailureOutcome()
            const selected = String(method).toUpperCase()
            return {
                screen: 'unavailable',
                methods: [...this.twoFactorState.methods],
                method: CAA_TWO_FACTOR_METHODS.includes(selected as CaaTwoFactorMethod)
                    ? (selected as CaaTwoFactorMethod)
                    : '',
                number_match: '',
                context: '',
                logged_in: false,
                step: this.twoFactorFailure?.step,
                http_status: this.twoFactorFailure?.httpStatus,
                context_present: this.twoFactorContextPresent(),
                ...this.twoFactorGateDiagnostic(),
                reason: String(outcome.reason)
            }
        }
    }

    /**
     * Open the number-matching approval screen from its parameter map.
     * Reached either through the challenge picker selection or directly
     * from an entrypoint that chained the approve parameters itself;
     * both paths retain the screen parameters and the async poll action
     * the screen embeds, so the approval wait behaves identically.
     */
    private async openApprovalScreen(approvalParams: JsonRecord): Promise<CaaTwoFactorSelection> {
        this.twoFactorGate = undefined
        this.twoFactorState.selectedMethod = 'AFAD'
        const screen = await this.twoFactorRequest(
            'approve_from_another_device',
            `bloks/apps/${AP_2SV_APPROVE_DEVICE}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: omitAac(approvalParams)
            }
        )
        const loggedIn = this.applyLoginResponse(screen)
        this.twoFactorState.approvalParams = omitAac(approvalParams)
        this.twoFactorState.approvalPoll = undefined
        this.twoFactorState.approvalCandidate = undefined
        this.twoFactorState.approvalCandidateUsable = false
        this.twoFactorState.approvalPollAmbiguous = false
        this.twoFactorState.approvalCandidateKinds = []
        this.twoFactorState.numberMatch = extractNumberMatch(screen)
        // The parameters that led here stay retained on purpose: with a
        // picker, another channel such as SMS can still be selected in
        // this same attempt if the approval wait cannot run; with
        // direct approval, a coded channel is named unavailable instead
        // of inventing a picker the server never offered.
        // The approval wait polls the async action this screen itself
        // embeds; retain it (with its own chained parameters) now,
        // while the screen that issued it is in hand.
        const extraction = extractApprovalPoll(screen)
        this.rememberApprovalScreen(extraction)
        return {
            screen: 'approve_from_another_device',
            methods: [...this.twoFactorState.methods],
            method: 'AFAD',
            number_match: this.twoFactorState.numberMatch,
            context:
                typeof approvalParams.context_data === 'string' ? approvalParams.context_data : '',
            logged_in: loggedIn,
            approval_poll: this.approvalPollDiagnostic(
                loggedIn
                    ? 'approved'
                    : extraction.action
                      ? 'pending'
                      : extraction.ambiguous
                        ? 'poll_action_ambiguous'
                        : 'poll_action_missing',
                'approve_from_another_device',
                0
            ),
            reason: loggedIn ? '' : 'approval required'
        }
    }

    private async caaSelectTwoFactorSteps(
        method: CaaTwoFactorMethod | string,
        contexts: CaaTwoFactorContexts = {}
    ): Promise<CaaTwoFactorSelection> {
        const selected = String(method).toUpperCase()
        if (!CAA_TWO_FACTOR_METHODS.includes(selected as CaaTwoFactorMethod)) {
            return {
                screen: 'unavailable',
                methods: this.twoFactorState.methods,
                method: '',
                number_match: '',
                context: '',
                logged_in: false,
                reason: `unsupported two-factor method: ${method}`
            }
        }
        // Choosing a channel replaces whatever code screen an earlier
        // selection opened. Drop its submit context up front so a
        // failed or context-less selection can never submit a code
        // against the previous channel's screen.
        this.twoFactorState.submitContext = ''
        this.twoFactorState.submitPresence = undefined
        if (
            !this.twoFactorState.pickerParams &&
            !this.twoFactorState.directApprovalParams &&
            !(await this.caaPrepareTwoFactor(contexts))
        ) {
            const failure = this.twoFactorFailure
            return {
                screen: 'unavailable',
                methods: [...this.twoFactorState.methods],
                method: '',
                number_match: '',
                context: '',
                logged_in: false,
                ...(failure ? { step: failure.step, http_status: failure.httpStatus } : {}),
                context_present: this.twoFactorContextPresent(),
                ...this.twoFactorGateDiagnostic(),
                reason: failure
                    ? String(this.twoFactorFailureOutcome().reason)
                    : this.twoFactorGate
                      ? `two-factor navigation stopped at ${this.twoFactorGate.gate}`
                      : 'missing two-step verification contexts'
            }
        }
        this.twoFactorGate = undefined

        if (!this.twoFactorState.pickerParams && this.twoFactorState.directApprovalParams) {
            // Direct approval: the entrypoint offered no picker and no
            // code-entry screen, so a coded channel cannot be opened
            // from here. Name that instead of issuing a picker request
            // the server never offered or declaring a code screen. The
            // direct parameters stay retained, so AFAD remains
            // selectable in this same attempt.
            if (selected !== 'AFAD') {
                const presence =
                    this.twoFactorState.directApprovalPresence ?? emptyTwoFactorPresence()
                this.twoFactorGate = { gate: 'direct_approval_only', presence }
                return {
                    screen: 'unavailable',
                    methods: [...this.twoFactorState.methods],
                    method: selected as CaaTwoFactorMethod,
                    number_match: '',
                    context: '',
                    logged_in: false,
                    context_present: this.twoFactorContextPresent(),
                    gate: 'direct_approval_only',
                    presence: { ...presence },
                    reason: 'two-factor navigation stopped at direct_approval_only'
                }
            }
            return this.openApprovalScreen(this.twoFactorState.directApprovalParams)
        }

        const selection = await this.twoFactorRequest(
            'challenge_picker_async',
            `bloks/async_action/${AP_2SV_CHALLENGE_PICKER_ASYNC}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: { ...this.twoFactorState.pickerParams, selected_challenge: selected }
            }
        )
        this.twoFactorState.selectedMethod = selected as CaaTwoFactorMethod
        this.twoFactorState.methods = methodsFrom(selection, this.twoFactorState.methods)

        if (selected === 'AFAD') {
            const approvalParams = extractParamMap(
                selection,
                AP_2SV_APPROVE_DEVICE,
                'approve_from_another_device'
            )
            if (!approvalParams) {
                return {
                    screen: 'unavailable',
                    methods: this.twoFactorState.methods,
                    method: 'AFAD',
                    number_match: '',
                    context: '',
                    logged_in: false,
                    context_present: this.twoFactorContextPresent(),
                    reason: 'missing approve_from_another_device parameters'
                }
            }
            return this.openApprovalScreen(approvalParams)
        }

        // A coded channel replaces any pending approval wait from an
        // earlier AFAD selection in this attempt; the picker parameters
        // remain retained so the choice can still be changed again.
        this.twoFactorState.approvalParams = undefined
        this.twoFactorState.approvalPoll = undefined
        this.twoFactorState.approvalCandidate = undefined
        this.twoFactorState.approvalCandidateUsable = false
        this.twoFactorState.approvalPollAmbiguous = false
        this.twoFactorState.approvalCandidateKinds = []
        this.twoFactorState.numberMatch = ''
        this.twoFactorState.directApprovalParams = undefined
        this.twoFactorState.directApprovalPresence = undefined
        // The selection response can carry two distinct contexts: the
        // code-entry screen's own and the submit action's. Read them
        // separately and retain the submit candidate — using it to
        // open the screen and then discarding it left the submit with
        // no context whenever the screen response did not repeat it,
        // while the selection still declared the screen ready.
        const selectionSubmitContext = extractContextData(selection, AP_2SV_CODE_ENTRY_ASYNC)
        const selectionCodeContext = extractContextData(selection, AP_2SV_CODE_ENTRY)
        const codedContext = selectionCodeContext || selectionSubmitContext
        if (!codedContext) {
            const presence = twoFactorPresence(selection)
            this.twoFactorState.submitPresence = presence
            this.twoFactorGate = { gate: 'code_entry_context', presence }
            return {
                screen: 'unavailable',
                methods: [...this.twoFactorState.methods],
                method: selected as CaaTwoFactorMethod,
                number_match: '',
                context: '',
                logged_in: false,
                context_present: this.twoFactorContextPresent(),
                gate: 'code_entry_context',
                presence: { ...presence },
                reason: 'missing code_entry parameters'
            }
        }
        const codeEntryResult = await this.twoFactorRequest(
            'code_entry',
            `bloks/apps/${AP_2SV_CODE_ENTRY}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: {
                    context_data: codedContext,
                    show_close_button: 0,
                    device_id: this.deps.session.uuids.uuid,
                    INTERNAL_INFRA_screen_id: 'generic_code_entry',
                    is_dismissable: 1
                }
            }
        )
        this.twoFactorState.methods = methodsFrom(codeEntryResult, this.twoFactorState.methods)
        const presence = mergeTwoFactorPresence(
            twoFactorPresence(selection),
            twoFactorPresence(codeEntryResult)
        )
        this.twoFactorState.submitPresence = presence
        // The screen's own submit context wins when it carries one;
        // otherwise the candidate retained from the selection is the
        // context this channel was issued with.
        const submitContext =
            extractContextData(codeEntryResult, AP_2SV_CODE_ENTRY_ASYNC) || selectionSubmitContext
        if (!submitContext) {
            // Never declare a code screen ready without a usable
            // submit context: the caller would collect a code that
            // cannot be sent. The picker parameters stay retained, so
            // another channel can still be chosen in this attempt.
            this.twoFactorState.submitContext = ''
            this.twoFactorGate = { gate: 'submit_context', presence }
            return {
                screen: 'unavailable',
                methods: [...this.twoFactorState.methods],
                method: selected as CaaTwoFactorMethod,
                number_match: '',
                context: '',
                logged_in: false,
                context_present: this.twoFactorContextPresent(),
                gate: 'submit_context',
                presence: { ...presence },
                reason: 'two-factor navigation stopped at submit_context'
            }
        }
        this.twoFactorState.submitContext = submitContext
        this.twoFactorGate = undefined
        return {
            screen: 'code_entry',
            methods: [...this.twoFactorState.methods],
            method: selected as CaaTwoFactorMethod,
            number_match: '',
            context: submitContext,
            logged_in: false,
            context_present: this.twoFactorContextPresent(),
            reason: 'verification code required'
        }
    }

    /** Submit the code for the second factor previously selected. */
    public async caaSubmitSelectedTwoFactorCode(code: string): Promise<CaaTwoFactorSubmitResult> {
        try {
            return await this.caaSubmitSelectedTwoFactorCodeStep(code)
        } catch (error) {
            if (this.recordTwoFactorFailure(error)) {
                return this.twoFactorFailureOutcome() as CaaTwoFactorSubmitResult
            }
            throw error
        }
    }

    private async caaSubmitSelectedTwoFactorCodeStep(
        code: string
    ): Promise<CaaTwoFactorSubmitResult> {
        const submitContext = this.twoFactorState.submitContext
        if (!submitContext) {
            // Name the gate instead of a generic pending-screen reason:
            // the caller can tell a selection that never produced a
            // usable submit context (and which channel it was for)
            // from a code the server rejected. Presence flags only —
            // no context value is retained in the outcome.
            const presence = this.twoFactorState.submitPresence ?? emptyTwoFactorPresence()
            this.twoFactorGate = { gate: 'submit_context', presence }
            return {
                logged_in: false,
                screen: 'unavailable',
                methods: [...this.twoFactorState.methods],
                method: this.twoFactorState.selectedMethod,
                gate: 'submit_context',
                presence: { ...presence },
                context_present: this.twoFactorContextPresent(),
                reason: 'two-factor navigation stopped at submit_context'
            }
        }
        const { session, context } = this.deps
        const result = await this.twoFactorRequest(
            'code_entry_async',
            `bloks/async_action/${AP_2SV_CODE_ENTRY_ASYNC}/`,
            {
                client_input_params: {
                    auth_secure_device_id: '',
                    aac: this.aac(),
                    code: normalizeVerificationCode(String(code)),
                    family_device_id: session.uuids.phoneId,
                    device_id: session.uuids.androidDeviceId,
                    machine_id: context.mid ?? ''
                },
                server_params: {
                    context_data: submitContext,
                    INTERNAL__latency_qpl_marker_id: 36707139,
                    INTERNAL__latency_qpl_instance_id: Date.now(),
                    device_id: session.uuids.uuid
                }
            }
        )
        const loggedIn = this.applyLoginResponse(result)
        if (loggedIn) {
            // The pending code screen is consumed by the login; its
            // context must not outlive the attempt it belonged to.
            this.twoFactorState.submitContext = ''
            this.twoFactorState.submitPresence = undefined
        }
        return { logged_in: loggedIn, reason: '', result }
    }

    /**
     * Build the request parameters for one approval poll, mirroring how
     * the second-factor requests that already work are assembled: the
     * parameters chained to the action itself (typed literals kept as
     * the screen described them, a chained server-side `aac` retained
     * exactly as the picker selection retains it), expression values
     * under known keys supplied from the session the way the hand-built
     * entrypoint/code-entry requests supply them, and the screen's own
     * context, screen id and device id filled in only when the action
     * did not chain them. No expression text is ever sent.
     */
    private approvalPollParams(action: ApprovalPollAction): JsonRecord {
        const { session, context } = this.deps
        const approvalParams = this.twoFactorState.approvalParams ?? {}
        const clientFill: JsonRecord = {
            aac: this.aac(),
            device_id: session.uuids.androidDeviceId,
            family_device_id: session.uuids.phoneId,
            machine_id: context.mid ?? '',
            auth_secure_device_id: '',
            secure_family_device_id: '',
            block_store_machine_id: '',
            accounts_list: [],
            has_whatsapp_installed: 0,
            is_whatsapp_installed: 0,
            cloud_trust_token: null,
            network_bssid: null
        }
        const serverFill: JsonRecord = {
            aac: this.aac(),
            device_id: session.uuids.uuid,
            family_device_id: session.uuids.phoneId,
            machine_id: context.mid ?? '',
            INTERNAL_INFRA_screen_id:
                typeof approvalParams.INTERNAL_INFRA_screen_id === 'string'
                    ? approvalParams.INTERNAL_INFRA_screen_id
                    : 'approve_from_another_device',
            screen_id:
                typeof approvalParams.INTERNAL_INFRA_screen_id === 'string'
                    ? approvalParams.INTERNAL_INFRA_screen_id
                    : 'approve_from_another_device'
        }
        const resolve = (params: JsonRecord, fill: JsonRecord): JsonRecord => {
            const out: JsonRecord = {}
            for (const [key, value] of Object.entries(params)) {
                if (key === 'client_input_params' || key === 'server_params') continue
                if (containsExpression(value)) {
                    if (key in fill) out[key] = fill[key]
                    continue
                }
                out[key] = value
            }
            return out
        }
        const clientParams = resolve(action.clientParams, clientFill)
        const serverParams = resolve(action.params, serverFill)
        if (!('device_id' in serverParams)) serverParams.device_id = session.uuids.uuid
        if (!('INTERNAL_INFRA_screen_id' in serverParams) && !('screen_id' in serverParams)) {
            serverParams.INTERNAL_INFRA_screen_id = serverFill.INTERNAL_INFRA_screen_id
        }
        if (
            !('context_data' in serverParams) &&
            typeof approvalParams.context_data === 'string' &&
            approvalParams.context_data
        ) {
            serverParams.context_data = approvalParams.context_data
        }
        return {
            client_input_params: { ...clientParams, aac: this.aac() },
            server_params: serverParams
        }
    }

    /**
     * Wait for a number-matching approval by polling the async action the
     * approval screen itself embedded, with the parameters chained to
     * that action. Each waiting response may embed the action again with
     * refreshed parameters, which replace the previous ones; a response
     * without one keeps the last action and the diagnostic says so.
     *
     * The approval screen app is never re-opened as a poll: live evidence
     * showed re-rendering it for minutes never reflected an approval made
     * on the other device, and re-opening may replace the pending
     * challenge. When the screen embeds no usable action (or several
     * equally ranked ones, or one whose chained values need client-side
     * expression evaluation this client cannot reproduce), this stops
     * immediately with a named diagnostic describing what the screen
     * carried, instead of invoking it and taking a bare 404 or looping
     * blindly. The picker parameters stay retained, so another channel
     * such as SMS can still be selected in the same attempt. Denial,
     * expiry, a follow-up challenge and a changed screen are likewise
     * named outcomes, never a bare timeout.
     */
    public async caaWaitForTwoFactorApproval(
        options: CaaTwoFactorApprovalOptions = {}
    ): Promise<JsonRecord> {
        if (!this.twoFactorState.approvalParams) {
            return { logged_in: false, reason: 'no pending number-matching approval' }
        }
        const numberMatch = (): string => this.twoFactorState.numberMatch
        if (!this.twoFactorState.approvalPoll) {
            const ambiguous = this.twoFactorState.approvalPollAmbiguous === true
            return {
                logged_in: false,
                screen: 'approve_from_another_device',
                methods: [...this.twoFactorState.methods],
                number_match: numberMatch(),
                step: 'approve_from_another_device',
                gate: 'approval_poll_action',
                approval_poll: this.approvalPollDiagnostic(
                    ambiguous ? 'poll_action_ambiguous' : 'poll_action_missing',
                    'approve_from_another_device',
                    0
                ),
                reason: ambiguous
                    ? 'multiple approval poll actions on approval screen'
                    : 'approval poll action not present on approval screen'
            }
        }
        const timeoutMs =
            options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs)
                ? options.timeoutMs
                : 120_000
        const intervalMs =
            options.intervalMs !== undefined &&
            Number.isFinite(options.intervalMs) &&
            options.intervalMs > 0
                ? Math.max(100, options.intervalMs)
                : 5_000
        const deadline = Date.now() + timeoutMs
        let polls = 0
        while (Date.now() < deadline) {
            const action = this.twoFactorState.approvalPoll
            if (!action) break
            let screen: JsonRecord
            try {
                screen = await this.twoFactorRequest(
                    'approve_poll',
                    `bloks/async_action/${action.appId}/`,
                    this.approvalPollParams(action)
                )
            } catch (error) {
                if (this.recordTwoFactorFailure(error)) {
                    return {
                        ...this.twoFactorFailureOutcome(),
                        methods: [...this.twoFactorState.methods],
                        number_match: numberMatch(),
                        approval_poll: this.approvalPollDiagnostic(
                            'rejected',
                            'approve_poll',
                            polls + 1
                        )
                    }
                }
                throw error
            }
            polls += 1
            const extraction = extractApprovalPoll(screen)
            this.rememberApprovalScreen(extraction)
            const refreshedNumber = extractNumberMatch(screen)
            if (refreshedNumber) this.twoFactorState.numberMatch = refreshedNumber
            if (this.applyLoginResponse(screen)) {
                return {
                    logged_in: true,
                    screen: 'approve_from_another_device',
                    methods: [...this.twoFactorState.methods],
                    number_match: numberMatch(),
                    step: 'approve_poll',
                    approval_poll: this.approvalPollDiagnostic('approved', 'approve_poll', polls),
                    reason: ''
                }
            }
            const classified = classifyApprovalScreen(screen, extraction)
            if (classified !== 'waiting') {
                const screens: Record<string, string> = {
                    denied: 'approval_denied',
                    expired: 'approval_expired',
                    challenge: 'approval_challenge',
                    screen_changed: 'approval_screen_changed'
                }
                const reasons: Record<string, string> = {
                    denied: 'approval denied on the other device',
                    expired: 'approval request expired',
                    challenge: 'approval completed with a challenge',
                    screen_changed: 'approval screen changed without a session'
                }
                return {
                    logged_in: false,
                    screen: screens[classified] ?? 'approval_screen_changed',
                    methods: [...this.twoFactorState.methods],
                    number_match: numberMatch(),
                    step: 'approve_poll',
                    approval_poll: this.approvalPollDiagnostic(classified, 'approve_poll', polls),
                    reason: reasons[classified] ?? 'approval screen changed without a session'
                }
            }
            const remaining = deadline - Date.now()
            if (remaining > 0) await delay(Math.min(intervalMs, remaining))
        }
        return {
            logged_in: false,
            screen: 'approve_from_another_device',
            methods: [...this.twoFactorState.methods],
            number_match: numberMatch(),
            step: 'approve_poll',
            approval_poll: this.approvalPollDiagnostic('timeout', 'approve_poll', polls),
            reason: 'approval not detected before timeout'
        }
    }

    /** Drive the CAA profile-code challenge through its terminal step. */
    public async caaResolveTwoFactor(
        code: string,
        contexts: CaaTwoFactorContexts = {}
    ): Promise<JsonRecord> {
        try {
            return await this.caaResolveTwoFactorSteps(code, contexts)
        } catch (error) {
            if (this.recordTwoFactorFailure(error)) return this.twoFactorFailureOutcome()
            throw error
        }
    }

    private async caaResolveTwoFactorSteps(
        code: string,
        contexts: CaaTwoFactorContexts = {}
    ): Promise<JsonRecord> {
        const { session, context } = this.deps
        this.twoFactorGate = undefined
        // This direct profile-code path supersedes any picker-selected
        // code screen; its submit context is no longer pending. Direct
        // approval parameters are likewise dropped until this
        // entrypoint re-issues them.
        this.twoFactorState.submitContext = ''
        this.twoFactorState.submitPresence = undefined
        this.twoFactorState.directApprovalParams = undefined
        this.twoFactorState.directApprovalPresence = undefined
        const entryContext =
            contexts.entry ||
            this.twoFactorState.entryContext ||
            extractContextData(this.lastCaaResult, AP_2SV_ENTRYPOINT)
        if (!entryContext) {
            this.closeTwoFactorGate(
                'entry_context',
                this.lastCaaResult,
                methodsFrom(this.lastCaaResult)
            )
            return this.twoFactorGateOutcome()
        }

        const entryResult = await this.twoFactorRequest(
            'entrypoint',
            `bloks/async_action/${AP_2SV_ENTRYPOINT}/`,
            entrypointParams(entryContext, session, context)
        )
        const entryMethods = methodsFrom(entryResult)
        const codeContext = contexts.codeEntry || extractContextData(entryResult, AP_2SV_CODE_ENTRY)
        if (!codeContext) {
            // A direct-approval entrypoint has no code screen to submit
            // to; retain its approval parameters so AFAD can still be
            // selected, and name why the code was not sent.
            if (this.retainDirectApproval(entryContext, entryResult, entryMethods)) {
                this.closeTwoFactorGate(
                    'direct_approval_only',
                    entryResult,
                    this.twoFactorState.methods
                )
                return this.twoFactorGateOutcome()
            }
            // A picker-direct entrypoint needs a method choice before a
            // code can be submitted; report the gate with the methods
            // and presence flags instead of inventing a submission.
            this.closeTwoFactorGate('code_entry_context', entryResult, entryMethods)
            return this.twoFactorGateOutcome()
        }

        const codeEntryResult = await this.twoFactorRequest(
            'code_entry',
            `bloks/apps/${AP_2SV_CODE_ENTRY}/`,
            {
                client_input_params: { aac: this.aac() },
                server_params: {
                    context_data: codeContext,
                    show_close_button: 0,
                    device_id: session.uuids.uuid,
                    INTERNAL_INFRA_screen_id: 'generic_code_entry',
                    is_dismissable: 1
                }
            }
        )
        const submitContext =
            contexts.submit || extractContextData(codeEntryResult, AP_2SV_CODE_ENTRY_ASYNC)
        if (!submitContext) {
            this.closeTwoFactorGate(
                'submit_context',
                codeEntryResult,
                methodsFrom(codeEntryResult, entryMethods)
            )
            return this.twoFactorGateOutcome()
        }

        const result = await this.twoFactorRequest(
            'code_entry_async',
            `bloks/async_action/${AP_2SV_CODE_ENTRY_ASYNC}/`,
            {
                client_input_params: {
                    auth_secure_device_id: '',
                    aac: this.aac(),
                    code: normalizeVerificationCode(String(code)),
                    family_device_id: session.uuids.phoneId,
                    device_id: session.uuids.androidDeviceId,
                    machine_id: context.mid ?? ''
                },
                server_params: {
                    context_data: submitContext,
                    INTERNAL__latency_qpl_marker_id: 36707139,
                    INTERNAL__latency_qpl_instance_id: Date.now(),
                    device_id: session.uuids.uuid
                }
            }
        )
        const loggedIn = this.applyLoginResponse(result)
        return { logged_in: loggedIn, reason: '', result }
    }

    /** Generate a new TOTP seed for the current account. */
    public async totpGenerateSeed(): Promise<string> {
        const response = await this.deps.api.request('accounts/generate_two_factor_totp_key/', {
            data: withDefaultData(this.deps.session),
            login: true
        })
        return typeof response.totp_seed === 'string' ? response.totp_seed : ''
    }

    /** Enable TOTP and return the issued backup codes. */
    public async totpEnable(code: string): Promise<string[]> {
        const response = await this.deps.api.request('accounts/enable_totp_two_factor/', {
            data: withDefaultData(this.deps.session, { verification_code: code }),
            login: true
        })
        return Array.isArray(response.backup_codes)
            ? response.backup_codes.filter((item): item is string => typeof item === 'string')
            : []
    }

    /** Disable TOTP for the current account. */
    public async totpDisable(): Promise<boolean> {
        const response = await this.deps.api.request('accounts/disable_totp_two_factor/', {
            data: withDefaultData(this.deps.session),
            login: true
        })
        return response.status === 'ok'
    }

    /** Read the password encryption key pair advertised by the API. */
    public passwordPublicKeys(): Promise<PasswordPublicKeys> {
        return readPasswordPublicKeys(this.passwordApi())
    }

    /** Encrypt a password with the v4 Instagram envelope. */
    public passwordEncrypt(password: string): Promise<string> {
        return encryptPasswordWithApi(this.passwordApi(), password)
    }

    /** Set a new password from a checkpoint token. */
    public async resetPassword(token: string, newPassword: string): Promise<boolean> {
        const { session } = this.deps
        const enc = await this.passwordEncrypt(newPassword)
        const version = this.bloksVersion()
        const response = await this.deps.api.request(
            'bloks/apps/com.instagram.challenge.navigation.take_challenge/',
            {
                data: {
                    _uuid: session.uuids.uuid,
                    has_follow_up_screens: '0',
                    bk_client_context: compact({ bloks_version: version, styles_id: 'instagram' }),
                    bloks_versioning_id: version,
                    challenge_context: token,
                    enc_new_password1: enc,
                    enc_new_password2: enc
                },
                signed: false,
                login: true
            }
        )
        return response.status === 'ok'
    }

    /** Register a locally generated P-256 device identity. */
    public async usdidRegister(clientDocId: string = USDID_DOC_ID): Promise<boolean> {
        const { session } = this.deps
        const record = session as JsonRecord
        let privateKeyPem = typeof record.usdidPrivateKey === 'string' ? record.usdidPrivateKey : ''
        let usdid = readString(record, 'usdid')
        let kid = readString(record, 'usdidKid')
        if (!privateKeyPem || !usdid || !kid) {
            const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
            privateKeyPem = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
            const spki = keys.publicKey.export({ type: 'spki', format: 'der' })
            usdid = randomUUID()
            kid = createHash('sha256').update(spki.toString('base64')).digest('base64url')
            record.usdidPrivateKey = privateKeyPem
            record.usdid = usdid
            record.usdidKid = kid
            record.usdidRegistered = false
        }
        this.refreshUsdidHeader(usdid, privateKeyPem)

        const data: JsonRecord = {
            method: 'post',
            pretty: 'false',
            format: 'json',
            server_timestamps: 'true',
            locale: 'user',
            fb_api_req_friendly_name: 'IGUSDIDRegistrationMutation',
            enable_canonical_naming: 'true',
            enable_canonical_variable_overrides: 'true',
            enable_canonical_naming_ambiguous_type_prefixing: 'true',
            variables: compact({
                input: {
                    usdid_token: {
                        sensitive_string_value: this.usdidToken(usdid, kid, privateKeyPem)
                    },
                    fdid: { sensitive_string_value: session.uuids.phoneId }
                }
            }),
            purpose: 'fetch',
            client_doc_id: clientDocId
        }
        const body = new URLSearchParams(
            Object.entries(data).map(([key, value]) => [key, String(value)])
        ).toString()
        let response: JsonRecord
        try {
            response = await this.deps.api.request('/graphql_www', {
                body,
                url: INSTAGRAM_WEB_GRAPHQL_URL,
                method: 'POST',
                signed: false,
                login: true,
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'X-FB-Friendly-Name': 'IGUSDIDRegistrationMutation',
                    'X-Client-Doc-Id': clientDocId,
                    'X-Graphql-Client-Library': 'pando',
                    'X-Root-Field-Name': 'usdid_registration'
                }
            })
        } catch (error) {
            // Record only allow-listed scalars, then preserve the original
            // contract: a transport/HTTP failure still propagates.
            const status = (error as { status?: unknown }).status
            const rawType = (error as { errorType?: unknown }).errorType
            this.lastUsdidOutcome = {
                attempted: true,
                registered: false,
                ...(typeof status === 'number' && Number.isFinite(status)
                    ? { httpStatus: status }
                    : {}),
                ...(typeof rawType === 'string' && ERROR_TYPE_PATTERN.test(rawType)
                    ? { errorType: rawType }
                    : {})
            }
            record.usdidRegistered = false
            throw error
        }

        let registered = false
        for (const [key, value] of Object.entries(asRecord(response.data))) {
            if (key.includes('usdid_registration') && isRecord(value)) {
                registered = value.success === true
                break
            }
        }
        record.usdidRegistered = registered
        this.lastUsdidOutcome = registered
            ? { attempted: true, registered: true }
            : { attempted: true, registered: false, ...usdidErrorFields(response) }
        return registered
    }

    /**
     * Read the persisted device-identity settings, or `{}` when no key is
     * stored. The result contains private key material: treat it like a
     * session dump and never log it.
     */
    public getUsdidSettings(): UsdidSettings {
        const record = this.deps.session as JsonRecord
        const privateKey = readString(record, 'usdidPrivateKey')
        if (!privateKey) return {}
        return {
            usdid: readString(record, 'usdid'),
            kid: readString(record, 'usdidKid'),
            private_key: privateKey,
            registered: record.usdidRegistered === true
        }
    }

    /**
     * Replace the persisted device-identity settings (empty clears them).
     * Cached attestation nonces and the signed identity header are dropped so
     * the next request re-derives them from the new identity.
     *
     * @returns Whether a private key is now stored.
     */
    public setUsdidSettings(settings: UsdidSettings = {}): boolean {
        const record = this.deps.session as JsonRecord
        record.usdid = settings.usdid ?? ''
        record.usdidKid = settings.kid ?? ''
        record.usdidPrivateKey = settings.private_key ?? ''
        record.usdidRegistered = settings.registered === true
        record.attestationChallengeNonce = ''
        record.attestationKeyNonce = ''
        record.usdidHeader = ''
        record.usdidHeaderExpiresAt = 0
        this.deps.context.usdidHeader = undefined
        this.deps.context.usdidHeaderExpiresAt = undefined
        this.lastUsdidOutcome = undefined
        return Boolean(record.usdidPrivateKey)
    }

    /**
     * Request the Android keystore attestation nonce for a key hash and
     * retain the issued nonces on the session for the login preflight.
     */
    public attestationCreateAndroidKeystore(keyHash = '', domain?: string): Promise<JsonRecord> {
        return this.requestAttestation(keyHash, domain)
    }

    /** Synchronize Android device features with the account. */
    public syncDeviceFeatures(): Promise<JsonRecord> {
        const { session, context } = this.deps
        return this.deps.api.request('qe/sync/', {
            data: {
                id: session.uuids.uuid,
                server_config_retrieval: '1',
                _uuid: session.uuids.uuid,
                _uid: session.userId ?? context.userId ?? '0',
                _csrftoken: context.token || session.token || ''
            },
            login: false
        })
    }

    /** Fetch the account-recovery contact points suggested by Instagram. */
    public getPrefillCandidates(): Promise<JsonRecord> {
        const { session, context } = this.deps
        return this.deps.api.request('accounts/get_prefill_candidates/', {
            data: {
                android_device_id: session.uuids.androidDeviceId,
                client_contact_points: compact([
                    {
                        type: 'omnistring',
                        value: session.username ?? '',
                        source: 'last_login_attempt'
                    }
                ]),
                phone_id: session.uuids.phoneId,
                usages: compact(['account_recovery_omnibox']),
                logged_in_user_ids: '[]',
                device_id: session.uuids.uuid,
                _csrftoken: context.token || session.token || ''
            },
            login: false
        })
    }

    /** Log in with a nonce issued by another signed-in Instagram app. */
    public oneTapAppLogin(token: string): Promise<JsonRecord> {
        const { session, context } = this.deps
        const userId = Number(session.userId ?? context.userId ?? '0')
        return this.deps.api.request('accounts/one_tap_app_login/', {
            data: {
                phone_id: session.uuids.phoneId,
                user_id: Number.isFinite(userId) ? userId : 0,
                adid: session.uuids.advertisingId,
                guid: session.uuids.uuid,
                device_id: session.uuids.uuid,
                login_nonce: token,
                _csrftoken: context.token || session.token || ''
            },
            login: false
        })
    }

    private passwordApi() {
        const deps = this.deps
        return {
            context: {
                uuids: deps.context.uuids,
                authorization: deps.context.authorization,
                get lastHeaders() {
                    return deps.context.lastHeaders
                }
            },
            request: deps.api.request.bind(deps.api)
        }
    }

    private bloksVersion(): string {
        return (
            this.deps.session.deviceSettings?.bloksVersioningId ||
            this.deps.context.device?.bloksVersioningId ||
            ''
        )
    }

    private aac(): string {
        if (!this.caaAac) {
            // Adopt a value left on the session object by an older caller,
            // then remove it so it can never be persisted or restored.
            this.caaAac = readSessionString(this.deps.session, ['caaAac', 'caa_aac'])
        }
        delete (this.deps.session as JsonRecord).caaAac
        delete (this.deps.session as JsonRecord).caa_aac
        return this.caaAac
    }

    private waterfallId(): string {
        if (!this.caaWaterfallId) {
            this.caaWaterfallId = readSessionString(this.deps.session, [
                'caaWaterfallId',
                'caa_waterfall_id'
            ])
        }
        delete (this.deps.session as JsonRecord).caaWaterfallId
        delete (this.deps.session as JsonRecord).caa_waterfall_id
        if (!this.caaWaterfallId) this.caaWaterfallId = randomUUID()
        return this.caaWaterfallId
    }

    private clearLegacyCaaSessionState(includeWaterfall = false): void {
        const record = this.deps.session as JsonRecord
        delete record.caaAac
        delete record.caa_aac
        if (includeWaterfall) {
            delete record.caaWaterfallId
            delete record.caa_waterfall_id
        }
    }

    /** Drop ephemeral CAA/second-factor state (logout or identity change). */
    public clearEphemeralState(): void {
        this.caaAac = ''
        this.caaWaterfallId = ''
        this.lastCaaResult = {}
        this.lastUsdidOutcome = undefined
        this.lastPreflightStage = undefined
        this.lastStage = undefined
        this.lastTwoFactorStep = undefined
        this.twoFactorFailure = undefined
        this.twoFactorGate = undefined
        this.twoFactorState = {
            entryContext: '',
            methods: [],
            selectedMethod: '',
            submitContext: '',
            numberMatch: ''
        }
        this.clearLegacyCaaSessionState(true)
    }

    private twoFactorContext(): string {
        return readSessionString(this.deps.session, [
            'twoStepVerificationContext',
            'two_step_verification_context'
        ])
    }

    private attestationNonce(): string {
        return readSessionString(this.deps.session, [
            'attestationChallengeNonce',
            'attestation_challenge_nonce'
        ])
    }

    private registered(): boolean {
        const value = (this.deps.session as JsonRecord).usdidRegistered
        return value === true
    }

    private setSessionValue(key: string, value: unknown): void {
        const record = this.deps.session as JsonRecord
        record[key] = value
    }

    /** Every Bloks action uses the same compact, unsigned form payload. */
    private bloksRequest(
        endpoint: string,
        params: JsonRecord,
        options: {
            readonly headers?: Record<string, string>
            readonly rememberAac?: boolean
        } = {}
    ): Promise<JsonRecord> {
        const version = this.bloksVersion()
        const data: JsonRecord = {
            params: compact(params),
            _uuid: this.deps.session.uuids.uuid,
            bk_client_context: compact({ bloks_version: version, styles_id: 'instagram' }),
            bloks_versioning_id: version
        }
        const headers = {
            ...(endpoint.startsWith('bloks/async_action/')
                ? {
                      'X-FB-Friendly-Name': `IgApi: ${endpoint.replace(/\/+$/, '')}/`
                  }
                : {}),
            ...(options.headers ?? {})
        }
        return this.deps.api
            .request(endpoint, { data, signed: false, login: true, headers, domain: CAA_DOMAIN })
            .then((response) => {
                this.rememberState(response, options.rememberAac === true)
                return response
            })
    }

    private async requestAttestation(keyHash = '', domain?: string): Promise<JsonRecord> {
        const { api, session } = this.deps
        const response = await api.request('attestation/create_android_keystore/', {
            body: new URLSearchParams({
                app_scoped_device_id: session.uuids.uuid,
                key_hash: keyHash
            }).toString(),
            signed: false,
            login: true,
            domain: domain ?? CAA_DOMAIN,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-FB-Friendly-Name': 'IgApi: attestation/create_android_keystore/'
            }
        })
        this.setSessionValue(
            'attestationChallengeNonce',
            typeof response.challenge_nonce === 'string' ? response.challenge_nonce : ''
        )
        this.setSessionValue(
            'attestationKeyNonce',
            typeof response.key_nonce === 'string' ? response.key_nonce : ''
        )
        return response
    }

    /**
     * Retain opaque contexts issued by intermediate Bloks responses. The
     * account access context is only taken from the process-client-data
     * response; later screens must not replace it.
     */
    private rememberState(response: JsonRecord, rememberAac = false): void {
        const twoFactorContext = findStringKey(response, 'two_step_verification_context')
        if (twoFactorContext) this.setSessionValue('twoStepVerificationContext', twoFactorContext)
        if (rememberAac) {
            const aac = extractAac(response)
            if (aac) this.caaAac = aac
        }
        this.lastCaaResult = response
    }

    /** Mirror an embedded login response into the session and request context. */
    private applyLoginResponse(result: JsonRecord): boolean {
        const parsed = extractLoginPayload(result)
        const headers = asRecord(parsed.headers)
        const cookies = asRecord(parsed.cookies)
        const authorization =
            typeof headers['IG-Set-Authorization'] === 'string'
                ? (headers['IG-Set-Authorization'] as string)
                : typeof headers['ig-set-authorization'] === 'string'
                  ? (headers['ig-set-authorization'] as string)
                  : ''
        if (authorization) {
            const data = parseAuthorization(authorization)
            this.deps.session.authorizationData = data
            this.deps.session.authorization = authorization
            this.deps.context.authorizationData = data
            this.deps.context.authorization = authorization
            const userId = data.ds_user_id
            if (typeof userId === 'string' || typeof userId === 'number') {
                this.deps.session.userId = String(userId)
                this.deps.context.userId = String(userId)
            }
        }
        for (const [name, value] of Object.entries(cookies)) {
            if (typeof value !== 'string') continue
            this.deps.session.cookies[name] = value
            this.deps.context.cookies[name] = value
        }
        // An authorization-only success branch carries the session id
        // inside the authorization data instead of a cookie; mirror it
        // so the issued session is complete either way. The user id can
        // likewise arrive only in the embedded login response or the
        // ds_user_id cookie.
        const authData = this.deps.session.authorizationData
        if (
            authorization &&
            authData &&
            typeof authData.sessionid === 'string' &&
            authData.sessionid &&
            !this.deps.session.cookies.sessionid
        ) {
            this.deps.session.cookies.sessionid = authData.sessionid
            this.deps.context.cookies.sessionid = authData.sessionid
        }
        if (!this.deps.session.userId) {
            const login = asRecord(parsed.login_response)
            const loggedInUser = asRecord(login.logged_in_user)
            const candidate =
                loggedInUser.pk ?? login.userId ?? cookies.ds_user_id ?? login.ds_user_id
            if (typeof candidate === 'string' || typeof candidate === 'number') {
                this.deps.session.userId = String(candidate)
                this.deps.context.userId = String(candidate)
            }
        }
        const regionHint =
            headers['ig-set-ig-u-rur'] ?? headers['IG-Set-IG-U-RUR'] ?? headers['ig-set-IG-U-RUR']
        if (typeof regionHint === 'string' && regionHint) {
            const bare =
                regionHint.length > 1 && regionHint.startsWith('"') && regionHint.endsWith('"')
                    ? regionHint.slice(1, -1)
                    : regionHint
            this.deps.session.igURur = bare
            this.deps.context.igURur = bare
        }
        const wwwClaim =
            headers['x-ig-set-www-claim'] ??
            headers['X-IG-Set-WWW-Claim'] ??
            headers['ig-set-www-claim']
        if (typeof wwwClaim === 'string' && wwwClaim) {
            this.deps.session.igWwwClaim = wwwClaim
            this.deps.context.igWwwClaim = wwwClaim
        }
        return Boolean(authorization || cookies.sessionid)
    }

    private needsTwoStep(result: JsonRecord): boolean {
        return collectStrings(result).some((value) => value.includes(AP_2SV_ENTRYPOINT))
    }

    /** Refresh the signed identity header from stored key material, when present. */
    private refreshUsdidHeaderFromSession(): void {
        const record = this.deps.session as JsonRecord
        const usdid = readString(record, 'usdid')
        const privateKeyPem =
            typeof record.usdidPrivateKey === 'string' ? record.usdidPrivateKey : ''
        if (usdid && privateKeyPem) this.refreshUsdidHeader(usdid, privateKeyPem)
    }

    /**
     * Refresh the signed device identity attached to every private request.
     *
     * The header lives for one hour and is re-signed once it is within
     * 300 seconds of expiry. An expired or soon-to-expire cached value is
     * cleared before signing, so a signing failure can never leave an
     * expired header in place to be sent.
     */
    private refreshUsdidHeader(usdid: string, privateKeyPem: string): void {
        const record = this.deps.session as JsonRecord
        const now = Math.floor(Date.now() / 1000)
        const cached = readString(record, 'usdidHeader')
        const recordedExpiry = Number(record.usdidHeaderExpiresAt ?? 0)
        const embeddedExpiry = Number(cached.split('.')[1])
        const expiresAt =
            Number.isFinite(recordedExpiry) && recordedExpiry > 0 ? recordedExpiry : embeddedExpiry
        if (cached && Number.isFinite(expiresAt) && expiresAt - now > 300) {
            record.usdidHeaderExpiresAt = expiresAt
            this.deps.context.usdidHeader = cached
            this.deps.context.usdidHeaderExpiresAt = expiresAt
            return
        }

        record.usdidHeader = ''
        record.usdidHeaderExpiresAt = 0
        this.deps.context.usdidHeader = undefined
        this.deps.context.usdidHeaderExpiresAt = undefined
        const signedPart = `${usdid}.${now + 3600}`
        const signature = sign('sha256', Buffer.from(signedPart), {
            key: privateKeyPem,
            dsaEncoding: 'der'
        })
        const header = `${signedPart}.${base64Url(signature)}`
        record.usdidHeader = header
        record.usdidHeaderExpiresAt = now + 3600
        this.deps.context.usdidHeader = header
        this.deps.context.usdidHeaderExpiresAt = now + 3600
    }

    /** Build the signed JWS-like USDID registration token. */
    private usdidToken(usdid: string, kid: string, privateKeyPem: string): string {
        const now = Math.floor(Date.now() / 1000)
        const ttl = 3600
        const publicDer = createPublicKey(createPrivateKey(privateKeyPem)).export({
            type: 'spki',
            format: 'der'
        })
        const payload = base64Url(
            Buffer.from(
                compact({
                    sub: usdid,
                    iat: now,
                    aud: CAA_APP_ID,
                    exp: now + ttl,
                    pub: publicDer.toString('base64'),
                    alg: 'ES256'
                })
            )
        )
        const protectedHeader = base64Url(
            Buffer.from(compact({ typ: 'JWT', alg: 'ES256', kid, aid: CAA_APP_ID, ver: '1' }))
        )
        const signature = sign('sha256', Buffer.from(`${protectedHeader}.${payload}`), {
            key: privateKeyPem,
            dsaEncoding: 'der'
        })
        return base64Url(
            Buffer.from(
                compact({
                    payload,
                    signatures: [{ protected: protectedHeader, signature: base64Url(signature) }]
                })
            )
        )
    }
}
