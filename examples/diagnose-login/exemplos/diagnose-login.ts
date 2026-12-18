import { chmod, writeFile } from 'node:fs/promises'
import { IGClient } from '@src/index.js'
import {
    BadPassword,
    CaptchaChallengeRequired,
    ChallengeRequired,
    ChallengeSelfieCaptcha,
    ClientNeedsUpgradeError,
    ClientThrottledError,
    InstagramError,
    RecaptchaChallengeForm,
    TwoFactorRequired
} from '@src/index.js'

/**
 * Diagnose de login com uma única tentativa.
 *
 * Executa `client.login()` uma vez, sem retries de transporte, e grava um
 * relatório sanitizado: ordem das respostas, categoria de cada erro e o
 * resultado CAA — sem tokens, `sessionid`, senhas ou corpos de resposta.
 * Útil para entender por que um login falhou sem expor a sessão.
 *
 * Uso:
 *
 * ```bash
 * IG_TEST_USER=... IG_TEST_PASS=... npm run example -- examples/diagnose-login/exemplos/diagnose-login.ts
 * # relatório em ./diagnose-login-report.json (0600)
 * IG_DIAGNOSE_OUTPUT=/tmp/relatorio.json npm run example -- examples/diagnose-login/exemplos/diagnose-login.ts
 * ```
 */

/** Resultado agregado de uma tentativa de login. */
export type LoginDiagnoseOutcomeKind =
    | 'success'
    | 'two_factor'
    | 'challenge'
    | 'throttled_429'
    | 'bad_password'
    | 'needs_upgrade'
    | 'captcha'
    | 'error'

/** Categoria de uma resposta HTTP observada durante o login. */
export type LoginDiagnoseStepCategory =
    'ok' | 'throttled_429' | 'client_error' | 'server_error' | 'transport_error'

/** Uma requisição observada: caminho, status e categoria — nada mais. */
export interface LoginDiagnoseStep {
    readonly order: number
    readonly endpoint: string
    readonly status: number | null
    readonly category: LoginDiagnoseStepCategory
}

/** Resultado sanitizado de uma tentativa de login. */
export interface LoginDiagnoseOutcome {
    readonly kind: LoginDiagnoseOutcomeKind
    readonly twoStepScreen?: string
    readonly twoStepMethods?: readonly string[]
    readonly twoStepStep?: string
    readonly httpStatus?: number
    readonly errorName?: string
    readonly errorMessage?: string
    readonly caaInitialOutcome?: Readonly<Record<string, unknown>>
}

/** Relatório completo do diagnóstico; por construção, sem segredos. */
export interface LoginDiagnoseReport {
    readonly generatedAt: string
    readonly outcome: LoginDiagnoseOutcome
    readonly steps: readonly LoginDiagnoseStep[]
}

/** Classifica um erro de login sem inspecionar corpos ou segredos. */
export const classifyLoginError = (error: unknown): LoginDiagnoseOutcome => {
    if (error instanceof TwoFactorRequired) {
        const twoStep =
            error.data.two_step !== undefined && typeof error.data.two_step === 'object'
                ? (error.data.two_step as Record<string, unknown>)
                : {}
        const methods = Array.isArray(twoStep.methods)
            ? twoStep.methods.filter((method): method is string => typeof method === 'string')
            : []
        return {
            kind: 'two_factor',
            ...(typeof twoStep.screen === 'string' && twoStep.screen
                ? { twoStepScreen: twoStep.screen }
                : {}),
            ...(methods.length > 0 ? { twoStepMethods: methods } : {}),
            ...(typeof twoStep.step === 'string' && twoStep.step
                ? { twoStepStep: twoStep.step }
                : {}),
            ...(typeof twoStep.http_status === 'number' ? { httpStatus: twoStep.http_status } : {}),
            errorName: error.name,
            ...(error instanceof InstagramError && error.caaInitialOutcome
                ? { caaInitialOutcome: error.caaInitialOutcome }
                : {})
        }
    }
    if (error instanceof ChallengeRequired) return { kind: 'challenge', errorName: error.name }
    if (error instanceof ClientThrottledError)
        return { kind: 'throttled_429', errorName: error.name }
    if (error instanceof BadPassword) return { kind: 'bad_password', errorName: error.name }
    if (error instanceof ClientNeedsUpgradeError)
        return { kind: 'needs_upgrade', errorName: error.name }
    if (
        error instanceof CaptchaChallengeRequired ||
        error instanceof RecaptchaChallengeForm ||
        error instanceof ChallengeSelfieCaptcha
    ) {
        return { kind: 'captcha', errorName: error.name }
    }
    if (error instanceof InstagramError) {
        return {
            kind: 'error',
            errorName: error.name,
            errorMessage: error.message.slice(0, 200),
            ...(error.caaInitialOutcome ? { caaInitialOutcome: error.caaInitialOutcome } : {})
        }
    }
    if (error instanceof Error) {
        return { kind: 'error', errorName: error.name, errorMessage: error.message.slice(0, 200) }
    }
    return { kind: 'error', errorName: 'unknown' }
}

/** Categoria de uma resposta a partir do status HTTP. */
export const categorizeLoginStepStatus = (status: number | null): LoginDiagnoseStepCategory => {
    if (status === null) return 'transport_error'
    if (status === 429) return 'throttled_429'
    if (status >= 200 && status < 400) return 'ok'
    if (status >= 400 && status < 500) return 'client_error'
    return 'server_error'
}

/** Reduz uma URL de requisição ao caminho do endpoint, sem query ou host. */
export const loginStepEndpoint = (url: string): string => {
    try {
        const path = new URL(url).pathname
        return path.replace(/^\/api\/v1\//, '').replace(/^\//, '')
    } catch {
        return 'unknown'
    }
}

/** Monta o relatório a partir dos passos observados e do desfecho. */
export const buildLoginReport = (
    steps: readonly LoginDiagnoseStep[],
    outcome: LoginDiagnoseOutcome
): LoginDiagnoseReport => ({
    generatedAt: new Date().toISOString(),
    outcome,
    steps
})

/** Grava o relatório com permissões restritas (0600), mesmo se o arquivo já existir. */
export const writeLoginReport = async (
    report: LoginDiagnoseReport,
    path: string
): Promise<void> => {
    await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
    await chmod(path, 0o600).catch(() => undefined)
}

/** Uma única tentativa de login, sem retries de transporte. */
async function main(): Promise<void> {
    const username = process.env.IG_TEST_USER
    const password = process.env.IG_TEST_PASS
    if (!username || !password) {
        throw new Error('Defina IG_TEST_USER e IG_TEST_PASS antes de executar este exemplo')
    }
    const output = process.env.IG_DIAGNOSE_OUTPUT ?? './diagnose-login-report.json'

    const steps: LoginDiagnoseStep[] = []
    const recordingFetch: typeof fetch = async (input, init) => {
        const url = String(input)
        const order = steps.length + 1
        try {
            const response = await fetch(url, init)
            steps.push({
                order,
                endpoint: loginStepEndpoint(url),
                status: response.status,
                category: categorizeLoginStepStatus(response.status)
            })
            return response
        } catch (error) {
            steps.push({
                order,
                endpoint: loginStepEndpoint(url),
                status: null,
                category: 'transport_error'
            })
            throw error
        }
    }

    const client = new IGClient({
        sessionStore: 'memory',
        fetchImpl: recordingFetch,
        retries: 0,
        realtime: { autoConnect: false }
    })

    let outcome: LoginDiagnoseOutcome
    try {
        await client.login(username, password)
        outcome = { kind: 'success' }
    } catch (error) {
        outcome = classifyLoginError(error)
    }

    const report = buildLoginReport(steps, outcome)
    await writeLoginReport(report, output)
    console.log(`Diagnóstico de login: ${outcome.kind} (${steps.length} requisições) -> ${output}`)
}

const isMain = process.argv[1]?.endsWith('diagnose-login.ts') ?? false
if (isMain) void main()
