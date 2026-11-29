import {
    ClientThrottledError,
    enableLoginThrottleRetry,
    IGClient,
    isRetryableSendError,
    retryOperation,
    toError
} from '../../../src/index.js'

async function main(): Promise<void> {
    const client = new IGClient({
        sessionStore: 'memory',
        realtime: { autoConnect: false }
    })

    // Opt-in explícito: duas tentativas no máximo, com `Retry-After` quando disponível.
    enableLoginThrottleRetry(client, { maxAttempts: 2, maxDelayMs: 15000 })

    try {
        await retryOperation(() => client.users.info('123'), {
            maxAttempts: 3,
            retryDelayMs: 500,
            isRetryable: isRetryableSendError
        })
    } catch (cause) {
        const error = toError(cause)
        if (error instanceof ClientThrottledError) {
            console.log('Conta limitada; aguarde antes de tentar novamente')
        } else {
            throw error
        }
    }
}

void main()
