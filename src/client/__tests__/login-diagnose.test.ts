import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
    BadPassword,
    ChallengeRequired,
    ClientNeedsUpgradeError,
    ClientThrottledError,
    InstagramError,
    RecaptchaChallengeForm,
    TwoFactorRequired
} from '@domain/errors.js'
import {
    buildLoginReport,
    categorizeLoginStepStatus,
    classifyLoginError,
    loginStepEndpoint,
    writeLoginReport,
    type LoginDiagnoseStep
} from '@examples/diagnose-login/exemplos/diagnose-login.js'

describe('login diagnose report', () => {
    it('classifies two-factor errors with screen and methods only', () => {
        const outcome = classifyLoginError(
            new TwoFactorRequired('Two-factor authentication code required', {
                message: 'two_factor_required',
                two_step_verification_context: 'ctx-secret',
                two_step: {
                    screen: 'unavailable',
                    methods: ['EMAIL', 'SMS'],
                    step: 'entrypoint',
                    http_status: 404
                }
            })
        )
        assert.equal(outcome.kind, 'two_factor')
        assert.equal(outcome.twoStepScreen, 'unavailable')
        assert.deepEqual(outcome.twoStepMethods, ['EMAIL', 'SMS'])
        assert.equal(outcome.twoStepStep, 'entrypoint')
        assert.equal(outcome.httpStatus, 404)
        assert.ok(!JSON.stringify(outcome).includes('ctx-secret'))
    })

    it('classifies challenge, throttle, password, upgrade and captcha errors', () => {
        assert.equal(
            classifyLoginError(new ChallengeRequired('challenge_required')).kind,
            'challenge'
        )
        assert.equal(
            classifyLoginError(new ClientThrottledError('Too many requests')).kind,
            'throttled_429'
        )
        assert.equal(classifyLoginError(new BadPassword('bad password')).kind, 'bad_password')
        assert.equal(
            classifyLoginError(new ClientNeedsUpgradeError('needs upgrade')).kind,
            'needs_upgrade'
        )
        assert.equal(
            classifyLoginError(new RecaptchaChallengeForm('challenge_required')).kind,
            'captcha'
        )
    })

    it('retains the sanitized CAA outcome on generic errors', () => {
        const outcome = classifyLoginError(
            new InstagramError('CAA login did not return a session', {}, undefined, undefined, {
                caaInitialOutcome: { logged_in: false, reason: 'no session' }
            })
        )
        assert.equal(outcome.kind, 'error')
        assert.deepEqual(outcome.caaInitialOutcome, { logged_in: false, reason: 'no session' })
    })

    it('reduces request URLs to endpoint paths', () => {
        assert.equal(
            loginStepEndpoint('https://i.instagram.com/api/v1/accounts/login/?x=1'),
            'accounts/login/'
        )
        assert.equal(loginStepEndpoint('not a url'), 'unknown')
    })

    it('categorizes response statuses', () => {
        assert.equal(categorizeLoginStepStatus(200), 'ok')
        assert.equal(categorizeLoginStepStatus(429), 'throttled_429')
        assert.equal(categorizeLoginStepStatus(400), 'client_error')
        assert.equal(categorizeLoginStepStatus(500), 'server_error')
        assert.equal(categorizeLoginStepStatus(null), 'transport_error')
    })

    it('writes a secret-free report with restricted permissions', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'igrafy-diagnose-'))
        try {
            const path = join(dir, 'report.json')
            const steps: LoginDiagnoseStep[] = [
                { order: 1, endpoint: 'accounts/login/', status: 429, category: 'throttled_429' }
            ]
            const report = buildLoginReport(steps, { kind: 'throttled_429' })
            await writeLoginReport(report, path)

            const text = await readFile(path, 'utf8')
            const parsed = JSON.parse(text) as unknown
            assert.deepEqual(parsed, JSON.parse(JSON.stringify(report)) as unknown)
            for (const secret of ['sessionid', 'csrftoken', 'authorization', '#PWD_', 'Bearer']) {
                assert.ok(!text.includes(secret), `report must not contain ${secret}`)
            }
            const mode = (await stat(path)).mode & 0o777
            assert.equal(mode, 0o600)
            await chmod(path, 0o600)
        } finally {
            await rm(dir, { recursive: true, force: true })
        }
    })
})
