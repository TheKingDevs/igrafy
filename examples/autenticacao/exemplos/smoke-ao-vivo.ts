import { IGClient, type IGClientOptions } from '@src/index.js'
import {
    BadPassword,
    CaptchaChallengeRequired,
    ChallengeRequired,
    ChallengeSelfieCaptcha,
    ClientThrottledError,
    InstagramError,
    RecaptchaChallengeForm,
    TwoFactorRequired
} from '@src/index.js'

/**
 * Smoke test ao vivo, somente leitura, com uma única tentativa de login.
 *
 * Credenciais vêm do ambiente e nunca são impressas:
 *
 * ```bash
 * IG_SESSION_PATH=.session/smoke-session.json IG_HTTP_TRANSPORT=native-http2 \
 *   NODE_USE_ENV_PROXY=1 IG_TEST_USER=... IG_TEST_PASS=... \
 *   npm run example -- examples/autenticacao/exemplos/smoke-ao-vivo.ts
 * # ou, com uma sessão já válida (sem enviar senha):
 * IG_SESSION_PATH=.session/smoke-session.json IG_HTTP_TRANSPORT=native-http2 \
 *   NODE_USE_ENV_PROXY=1 IG_SESSION_ID=... \
 *   npm run example -- examples/autenticacao/exemplos/smoke-ao-vivo.ts
 * ```
 *
 * A sessão (identidade do aparelho incluída) persiste em arquivo `0600`
 * fora do git — `IG_SESSION_PATH`, ou `.session/smoke-session.json` por
 * padrão — e é reaproveitada entre execuções em vez de criar um aparelho
 * novo a cada tentativa. Mantenha o caminho dentro de `.session/` ou fora
 * do repositório. `IG_HTTP_TRANSPORT` aceita `fetch` ou `native-http2`
 * (padrão, recomendado para login). O proxy vem do ambiente
 * (`NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`/`HTTP_PROXY`, com `NO_PROXY`);
 * nenhum proxy é embutido no exemplo.
 *
 * Faz exatamente uma tentativa de login (sem retry de throttle e sem o
 * fluxo pós-login automático), depois lê perfil próprio, timeline e
 * inbox, nessa ordem — nenhuma escrita. A saída é JSON sanitizado:
 * apenas etapa, desfecho e contagens, sem usuário, ids, proxy, tokens ou
 * corpos. Em 429/challenge o smoke para na etapa atual e reporta o
 * desfecho.
 */

/** Etapa do smoke em que um resultado foi observado. */
export type LiveSmokeStage = 'login' | 'profile' | 'feed' | 'inbox'

/** Desfecho sanitizado de uma etapa. */
export type LiveSmokeOutcomeKind =
    'ok' | 'throttled_429' | 'challenge' | 'two_factor' | 'captcha' | 'bad_password' | 'error'

/** Resultado sanitizado de uma etapa: desfecho e contagem, nada mais. */
export interface LiveSmokeStepResult {
    readonly stage: LiveSmokeStage
    readonly kind: LiveSmokeOutcomeKind
    readonly count?: number
    readonly errorName?: string
    readonly httpStatus?: number
    readonly caaInitialOutcome?: Readonly<Record<string, unknown>>
}

/** Relatório completo do smoke; por construção, sem segredos. */
export interface LiveSmokeReport {
    readonly ok: boolean
    readonly authMode: 'password' | 'session'
    readonly steps: readonly LiveSmokeStepResult[]
    /** Sequência sanitizada de requests: rótulo fechado e status, nada mais. */
    readonly requests: readonly string[]
}

/**
 * Reduz um endpoint a um rótulo fechado para o relatório: nomes de passo
 * conhecidos viram o próprio nome; qualquer outro endpoint vira `other`,
 * para nenhum id ou caminho livre vazar na saída.
 */
export const liveSmokeRequestLabel = (endpoint: string): string => {
    if (endpoint.includes('graphql_www')) return 'usdid/registration'
    if (endpoint.includes('process_client_data_and_redirect')) return 'caa/process_client_data'
    if (endpoint.includes('attestation/create_android_keystore')) return 'caa/attestation'
    if (endpoint.includes('caa.login.oauth.token.fetch')) return 'caa/oauth_token_fetch'
    if (endpoint.includes('send_login_request')) return 'caa/send_login_request'
    // Passos de segundo fator pós-send: nomes fechados, na ordem do mais
    // específico para o mais genérico (code_entry_async contém code_entry,
    // challenge_picker.async contém challenge_picker).
    if (endpoint.includes('ap.two_step_verification.entrypoint_async')) {
        return 'two_factor/entrypoint'
    }
    if (endpoint.includes('ap.two_step_verification.code_entry_async')) {
        return 'two_factor/code_entry_async'
    }
    if (endpoint.includes('ap.two_step_verification.code_entry')) {
        return 'two_factor/code_entry'
    }
    if (endpoint.includes('ap.two_step_verification.challenge_picker.async')) {
        return 'two_factor/challenge_picker_async'
    }
    if (endpoint.includes('ap.two_step_verification.challenge_picker')) {
        return 'two_factor/challenge_picker'
    }
    // Poll da aprovação: a ação async embutida na tela de aprovação. O
    // nome exato da ação varia, então o rótulo fechado cobre qualquer
    // async_action de aprovação/dois fatores que não seja um passo já
    // nomeado acima — sem reter o caminho livre no relatório.
    if (
        endpoint.includes('bloks/async_action/') &&
        !endpoint.includes('method_picker') &&
        !endpoint.includes('verify_code') &&
        (endpoint.includes('approve') ||
            endpoint.includes('number_match') ||
            endpoint.includes('two_step_verification') ||
            (endpoint.includes('caa.login') && endpoint.includes('continue')))
    ) {
        return 'two_factor/approve_poll'
    }
    if (endpoint.includes('ap.two_step_verification.approve_from_another_device')) {
        return 'two_factor/approve_from_another_device'
    }
    if (endpoint.includes('two_step_verification.method_picker.navigation.async')) {
        return 'two_factor/method_picker_async'
    }
    if (endpoint.includes('two_step_verification.method_picker')) {
        return 'two_factor/method_picker'
    }
    if (endpoint.includes('two_step_verification.entrypoint')) {
        return 'two_factor/entrypoint'
    }
    if (endpoint.includes('two_step_verification.verify_code.async')) {
        return 'two_factor/verify_code'
    }
    if (endpoint.includes('two_factor_login.enter_totp_code')) return 'two_factor/enter_totp_code'
    if (endpoint.includes('two_factor_login.enter_backup_code')) {
        return 'two_factor/enter_backup_code'
    }
    if (endpoint.includes('challenge.navigation.take_challenge')) {
        return 'challenge/take_challenge'
    }
    if (endpoint.includes('accounts/two_factor_login')) return 'legacy/two_factor_login'
    if (endpoint.includes('launcher/sync')) return 'launcher/sync'
    if (endpoint.includes('accounts/login')) return 'legacy/accounts_login'
    if (endpoint.includes('accounts/current_user')) return 'account/current_user'
    if (endpoint.includes('feed/timeline')) return 'feed/timeline'
    if (endpoint.includes('direct_v2/inbox')) return 'direct/inbox'
    return 'other'
}

/** Classifica um erro de etapa sem inspecionar corpos ou segredos. */
export const classifyLiveSmokeError = (
    stage: LiveSmokeStage,
    error: unknown
): LiveSmokeStepResult => {
    const base: { stage: LiveSmokeStage; errorName?: string; httpStatus?: number } = { stage }
    if (error instanceof Error) base.errorName = error.name
    if (error instanceof InstagramError && error.status !== undefined) {
        base.httpStatus = error.status
    }
    const sanitized =
        error instanceof InstagramError ? sanitizeCaaOutcome(error.caaInitialOutcome) : undefined
    const caa = sanitized ? { caaInitialOutcome: sanitized } : {}
    if (error instanceof ClientThrottledError || base.httpStatus === 429) {
        return { ...base, kind: 'throttled_429', ...caa }
    }
    if (error instanceof TwoFactorRequired) return { ...base, kind: 'two_factor', ...caa }
    if (error instanceof ChallengeRequired) return { ...base, kind: 'challenge', ...caa }
    if (
        error instanceof CaptchaChallengeRequired ||
        error instanceof RecaptchaChallengeForm ||
        error instanceof ChallengeSelfieCaptcha
    ) {
        return { ...base, kind: 'captcha', ...caa }
    }
    if (error instanceof BadPassword) return { ...base, kind: 'bad_password', ...caa }
    return { ...base, kind: 'error', ...caa }
}

/** Reduz o desfecho CAA a marcadores seguros; descarta texto livre do servidor. */
export const sanitizeCaaOutcome = (
    value: Readonly<Record<string, unknown>> | undefined
): Record<string, unknown> | undefined => {
    if (!value) return undefined
    const out: Record<string, unknown> = {}
    if (typeof value.logged_in === 'boolean') out.logged_in = value.logged_in
    if (
        value.preflight_stage === 'usdid' ||
        value.preflight_stage === 'aac' ||
        value.preflight_stage === 'attestation'
    ) {
        out.preflight_stage = value.preflight_stage
    }
    if (
        value.caa_stage === 'usdid' ||
        value.caa_stage === 'process' ||
        value.caa_stage === 'attestation' ||
        value.caa_stage === 'oauth' ||
        value.caa_stage === 'send' ||
        value.caa_stage === 'two_factor'
    ) {
        out.caa_stage = value.caa_stage
    }
    if (
        value.screen === 'challenge_picker' ||
        value.screen === 'code_entry' ||
        value.screen === 'approve_from_another_device' ||
        value.screen === 'approval_denied' ||
        value.screen === 'approval_expired' ||
        value.screen === 'approval_challenge' ||
        value.screen === 'approval_screen_changed' ||
        value.screen === 'unavailable'
    ) {
        out.screen = value.screen
    }
    if (Array.isArray(value.methods)) {
        const methods = value.methods.filter(
            (method) => method === 'EMAIL' || method === 'SMS' || method === 'AFAD'
        )
        if (methods.length > 0) out.methods = methods
    }
    if (
        value.step === 'entrypoint' ||
        value.step === 'code_entry' ||
        value.step === 'try_another_way' ||
        value.step === 'challenge_picker' ||
        value.step === 'challenge_picker_async' ||
        value.step === 'approve_from_another_device' ||
        value.step === 'approve_poll' ||
        value.step === 'code_entry_async'
    ) {
        out.step = value.step
    }
    if (typeof value.http_status === 'number' && Number.isFinite(value.http_status)) {
        out.http_status = value.http_status
    }
    if (typeof value.context_present === 'boolean') {
        out.context_present = value.context_present
    }
    if (
        value.gate === 'entry_context' ||
        value.gate === 'code_entry_context' ||
        value.gate === 'submit_context' ||
        value.gate === 'picker_params' ||
        value.gate === 'picker_async_params' ||
        value.gate === 'approval_poll_action' ||
        value.gate === 'direct_approval_only'
    ) {
        out.gate = value.gate
    }
    // Diagnóstico da espera de aprovação: só desfecho/passo/tipo fechados,
    // contagens e booleanos de presença, reconstruídos um a um.
    const approvalPoll =
        typeof value.approval_poll === 'object' && value.approval_poll !== null
            ? (value.approval_poll as Record<string, unknown>)
            : undefined
    if (approvalPoll) {
        const clean: Record<string, unknown> = {}
        if (
            approvalPoll.outcome === 'pending' ||
            approvalPoll.outcome === 'approved' ||
            approvalPoll.outcome === 'denied' ||
            approvalPoll.outcome === 'expired' ||
            approvalPoll.outcome === 'challenge' ||
            approvalPoll.outcome === 'screen_changed' ||
            approvalPoll.outcome === 'poll_action_missing' ||
            approvalPoll.outcome === 'poll_action_ambiguous' ||
            approvalPoll.outcome === 'timeout' ||
            approvalPoll.outcome === 'rejected'
        ) {
            clean.outcome = approvalPoll.outcome
        }
        if (
            approvalPoll.step === 'approve_from_another_device' ||
            approvalPoll.step === 'approve_poll'
        ) {
            clean.step = approvalPoll.step
        }
        for (const key of ['polls', 'candidate_count', 'async_action_count'] as const) {
            if (typeof approvalPoll[key] === 'number' && Number.isFinite(approvalPoll[key])) {
                clean[key] = approvalPoll[key]
            }
        }
        for (const key of [
            'action_present',
            'candidate_usable',
            'ambiguous',
            'params_refreshed'
        ] as const) {
            if (typeof approvalPoll[key] === 'boolean') clean[key] = approvalPoll[key]
        }
        if (Array.isArray(approvalPoll.candidate_kinds)) {
            const kinds: string[] = []
            for (const kind of approvalPoll.candidate_kinds) {
                if (
                    (kind === 'approve_async' ||
                        kind === 'approve_poll' ||
                        kind === 'approve_continue' ||
                        kind === 'two_step_async' ||
                        kind === 'continue_async') &&
                    !kinds.includes(kind)
                ) {
                    kinds.push(kind)
                }
            }
            clean.candidate_kinds = kinds
        }
        if (
            approvalPoll.action_kind === 'approve_async' ||
            approvalPoll.action_kind === 'approve_poll' ||
            approvalPoll.action_kind === 'approve_continue' ||
            approvalPoll.action_kind === 'two_step_async' ||
            approvalPoll.action_kind === 'continue_async' ||
            approvalPoll.action_kind === 'none' ||
            approvalPoll.action_kind === 'ambiguous'
        ) {
            clean.action_kind = approvalPoll.action_kind
        }
        if (
            approvalPoll.action_suffix === 'approve_device_async' ||
            approvalPoll.action_suffix === 'number_match_async' ||
            approvalPoll.action_suffix === 'poll_async' ||
            approvalPoll.action_suffix === 'check_async' ||
            approvalPoll.action_suffix === 'status_async' ||
            approvalPoll.action_suffix === 'wait_async' ||
            approvalPoll.action_suffix === 'continue_async' ||
            approvalPoll.action_suffix === 'timer_async' ||
            approvalPoll.action_suffix === 'refresh_async' ||
            approvalPoll.action_suffix === 'reload_async' ||
            approvalPoll.action_suffix === 'fetch_async' ||
            approvalPoll.action_suffix === 'update_async' ||
            approvalPoll.action_suffix === 'navigation_async' ||
            approvalPoll.action_suffix === 'generic_dot_async' ||
            approvalPoll.action_suffix === 'generic_underscore_async' ||
            approvalPoll.action_suffix === 'generic_async' ||
            approvalPoll.action_suffix === 'none' ||
            approvalPoll.action_suffix === 'ambiguous'
        ) {
            clean.action_suffix = approvalPoll.action_suffix
        }
        const paramPresence =
            typeof approvalPoll.param_presence === 'object' && approvalPoll.param_presence !== null
                ? (approvalPoll.param_presence as Record<string, unknown>)
                : undefined
        if (paramPresence) {
            const flags: Record<string, boolean> = {}
            for (const key of [
                'context_data_present',
                'screen_id_present',
                'aac_present',
                'device_id_present',
                'expression_params_present'
            ] as const) {
                if (typeof paramPresence[key] === 'boolean') flags[key] = paramPresence[key]
            }
            if (Object.keys(flags).length > 0) clean.param_presence = flags
        }
        const pollPresence =
            typeof approvalPoll.presence === 'object' && approvalPoll.presence !== null
                ? (approvalPoll.presence as Record<string, unknown>)
                : undefined
        if (pollPresence) {
            const flags: Record<string, boolean> = {}
            for (const key of [
                'approve_anchor_present',
                'number_match_present',
                'async_action_present',
                'poll_action_present',
                'continue_action_present',
                'timer_present',
                'challenge_anchor_present',
                'login_payload_present',
                'param_map_present',
                'context_data_literal_present'
            ] as const) {
                if (typeof pollPresence[key] === 'boolean') flags[key] = pollPresence[key]
            }
            if (Object.keys(flags).length > 0) clean.presence = flags
        }
        if (Object.keys(clean).length > 0) out.approval_poll = clean
    }
    // Flags de presença da tela onde a navegação parou: só booleanos,
    // reconstruídos um a um para nenhum valor do payload acompanhar.
    const presence =
        typeof value.presence === 'object' && value.presence !== null
            ? (value.presence as Record<string, unknown>)
            : undefined
    if (presence) {
        const clean: Record<string, boolean> = {}
        for (const key of [
            'code_entry_anchor_present',
            'code_entry_async_anchor_present',
            'challenge_picker_anchor_present',
            'approve_anchor_present',
            'param_map_present',
            'context_data_literal_present'
        ] as const) {
            if (typeof presence[key] === 'boolean') clean[key] = presence[key]
        }
        if (Object.keys(clean).length > 0) out.presence = clean
    }
    for (const key of [
        'aac_present',
        'attestation_nonce_present',
        'bloks_versioning_id_present'
    ] as const) {
        if (typeof value[key] === 'boolean') out[key] = value[key]
    }
    if (typeof value.error_type === 'string' && /^[a-z0-9_.-]{1,64}$/.test(value.error_type)) {
        out.error_type = value.error_type
    }
    if (typeof value.status === 'number' && Number.isFinite(value.status)) {
        out.status = value.status
    }
    const usdid =
        typeof value.usdid === 'object' && value.usdid !== null
            ? (value.usdid as Record<string, unknown>)
            : undefined
    if (usdid) {
        const clean: Record<string, unknown> = {}
        for (const key of ['attempted', 'registered', 'alreadyRegistered'] as const) {
            if (typeof usdid[key] === 'boolean') clean[key] = usdid[key]
        }
        for (const key of ['graphqlErrorCode', 'httpStatus'] as const) {
            if (typeof usdid[key] === 'number' && Number.isFinite(usdid[key])) {
                clean[key] = usdid[key]
            }
        }
        if (typeof usdid.errorType === 'string' && /^[a-z0-9_.-]{1,64}$/.test(usdid.errorType)) {
            clean.errorType = usdid.errorType
        }
        if (Object.keys(clean).length > 0) out.usdid = clean
    }
    if (typeof value.app_version === 'string' && /^[0-9.]{1,32}$/.test(value.app_version)) {
        out.app_version = value.app_version
    }
    if (typeof value.version_code === 'string' && /^[0-9]{1,16}$/.test(value.version_code)) {
        out.version_code = value.version_code
    }
    if (value.final_leg === 'caa' || value.final_leg === 'legacy') {
        out.final_leg = value.final_leg
    }
    // Forma sanitizada da resposta de credenciais (e do retry): só flags de
    // presença, enums fechados e marcadores com formato estrito.
    for (const key of ['send', 'retry_send'] as const) {
        const send =
            typeof value[key] === 'object' && value[key] !== null
                ? (value[key] as Record<string, unknown>)
                : undefined
        if (!send) continue
        const clean: Record<string, unknown> = {}
        for (const flag of [
            'status_ok',
            'status_fail',
            'challenge_present',
            'checkpoint_present',
            'two_factor_present',
            'bloks_payload_present',
            'entrypoint_anchor_present',
            'code_entry_anchor_present',
            'picker_anchor_present',
            'approve_anchor_present',
            'login_success_anchor_present',
            'error_anchor_present',
            'login_response_present',
            'authorization_present',
            'sessionid_present',
            'ds_user_id_present',
            'logged_in_user_present',
            'fallback_marker_present'
        ] as const) {
            if (typeof send[flag] === 'boolean') clean[flag] = send[flag]
        }
        if (typeof send.error_type === 'string' && /^[a-z][a-z0-9_]{1,48}$/.test(send.error_type)) {
            clean.error_type = send.error_type
        }
        if (Array.isArray(send.markers)) {
            const markers = send.markers
                .filter(
                    (marker): marker is string =>
                        typeof marker === 'string' &&
                        /^CAA_[A-Z][A-Z0-9_]{1,48}:[a-z][a-z0-9_]{0,48}$/.test(marker)
                )
                .slice(0, 8)
            if (markers.length > 0) clean.markers = markers
        }
        if (Object.keys(clean).length > 0) out[key] = clean
    }
    return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Opções do cliente do smoke a partir do ambiente: sessão persistente,
 * transporte escolhido, sem hosts privados, sem retry e sem proxy
 * embutido (o proxy vem do ambiente por paridade).
 */
export const liveSmokeClientOptions = (env: NodeJS.ProcessEnv = process.env): IGClientOptions => {
    const transport = env.IG_HTTP_TRANSPORT ?? 'native-http2'
    if (transport !== 'fetch' && transport !== 'native-http2') {
        throw new Error('IG_HTTP_TRANSPORT deve ser "fetch" ou "native-http2"')
    }
    return {
        sessionPath: env.IG_SESSION_PATH || '.session/smoke-session.json',
        sessionStore: 'json',
        httpTransport: transport,
        retries: 0,
        allowPrivateHosts: false,
        realtime: { autoConnect: false }
    }
}

/** Conta itens de feed sem reter o conteúdo. */
export const countFeedItems = (feed: Record<string, unknown>): number => {
    if (Array.isArray(feed.feed_items)) return feed.feed_items.length
    if (Array.isArray(feed.items)) return feed.items.length
    return 0
}

async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const username = process.env.IG_TEST_USER
    const password = process.env.IG_TEST_PASS
    if (!sessionId && (!username || !password)) {
        throw new Error(
            'Defina IG_SESSION_ID ou IG_TEST_USER + IG_TEST_PASS antes de executar este exemplo'
        )
    }
    const authMode: LiveSmokeReport['authMode'] = sessionId ? 'session' : 'password'
    const client = new IGClient(liveSmokeClientOptions())
    try {
        const steps: LiveSmokeStepResult[] = []
        const requests: string[] = []
        // Sequência sanitizada de requests (rótulo fechado + status): nomeia
        // o passo exato de um status inesperado sem reter endpoint livre,
        // corpo, usuário ou token. Corpos nunca são capturados aqui.
        client.on('raw_response', (event) => {
            requests.push(`${liveSmokeRequestLabel(event.endpoint)}:${event.status}`)
        })
        const run = async (
            stage: LiveSmokeStage,
            action: () => Promise<number | undefined>
        ): Promise<boolean> => {
            try {
                const count = await action()
                steps.push({ stage, kind: 'ok', ...(count !== undefined ? { count } : {}) })
                return true
            } catch (error) {
                steps.push(classifyLiveSmokeError(stage, error))
                return false
            }
        }

        // Uma única tentativa de login; sem retry automático de 429.
        const loggedIn = await run('login', async () => {
            if (sessionId) await client.loginBySessionId(sessionId)
            else {
                await client.login(username as string, password as string, '', {
                    postLoginFlow: false
                })
            }
            return undefined
        })
        if (loggedIn) {
            const profileOk = await run('profile', async () => {
                await client.account.accountInfo()
                return undefined
            })
            if (profileOk) {
                const feedOk = await run('feed', async () =>
                    countFeedItems(await client.auth.getTimelineFeed({ reason: 'pull_to_refresh' }))
                )
                if (feedOk) {
                    await run('inbox', async () => {
                        const [threads] = await client.threads.threadsChunk()
                        return threads.length
                    })
                }
            }
        }

        const report: LiveSmokeReport = {
            ok: steps.length === 4 && steps.every((step) => step.kind === 'ok'),
            authMode,
            steps,
            requests
        }
        console.log(JSON.stringify(report, null, 2))
        if (!report.ok) process.exitCode = 1
    } finally {
        // Libera sessões HTTP/2, pools e túneis de proxy: sem isto o
        // processo fica pendurado depois de imprimir o relatório.
        await client.close()
    }
}

const isMain = process.argv[1]?.endsWith('smoke-ao-vivo.ts') ?? false
if (isMain) void main()
