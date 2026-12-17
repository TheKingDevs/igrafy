import { IGClient } from '@src/index.js'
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
 * IG_TEST_USER=... IG_TEST_PASS=... npm run example -- examples/autenticacao/exemplos/smoke-ao-vivo.ts
 * # ou, com uma sessão já válida (sem enviar senha):
 * IG_SESSION_ID=... npm run example -- examples/autenticacao/exemplos/smoke-ao-vivo.ts
 * ```
 *
 * Faz exatamente uma tentativa de login (sem retry de throttle), depois lê
 * perfil próprio, feed e inbox — nenhuma escrita. A saída é sanitizada:
 * apenas etapa, desfecho e contagens, sem usuário, ids, tokens ou corpos.
 * Em 429/challenge o smoke para na etapa atual e reporta o desfecho.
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
    const caa =
        error instanceof InstagramError && error.caaInitialOutcome
            ? { caaInitialOutcome: error.caaInitialOutcome }
            : {}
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
    const client = new IGClient({
        sessionStore: 'memory',
        retries: 0,
        realtime: { autoConnect: false }
    })
    const steps: LiveSmokeStepResult[] = []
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
        if (sessionId) await client.auth.loginBySessionId(sessionId)
        else await client.auth.login(username as string, password as string)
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
        steps
    }
    console.log(JSON.stringify(report, null, 2))
    if (!report.ok) process.exitCode = 1
}

const isMain = process.argv[1]?.endsWith('smoke-ao-vivo.ts') ?? false
if (isMain) void main()
