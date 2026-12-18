/**
 * Composition root do `IGClient`.
 *
 * Mudança (2026-12-10): a montagem do cliente — ambiente resolvido
 * (`ResolvedEnvironment`), `RequestContext`, sessão, `PrivateApi` /
 * `PublicApi` / `GraphQlApi` — vivia espalhada no construtor de `IGClient`
 * junto com a instanciação eager dos 26 coordenadores. Agora ela mora aqui,
 * num único lugar:
 *
 * - `createIGClientDependencies(options, logger)` monta as dependências de
 *   baixo nível (sessão, contexto, APIs) sem criar nenhum coordenador.
 * - `createIGClient(options, logger)` monta as dependências e devolve um
 *   `IGClient` pronto para uso — este é o caminho canônico de construção.
 * - `new IGClient(options, logger)` continua funcionando e apenas delega
 *   para `createIGClientDependencies`; `new IGClient(dependencies)` aceita
 *   as dependências já montadas (útil para testes e injeção manual).
 *
 * Os coordenadores NÃO são montados aqui: `IGClient` os cria sob demanda
 * via getters lazy (`get auth()`, `get posts()`, ...), com os mesmos nomes
 * públicos de antes, então `client.<coordenador>` continua funcionando em
 * `src/mcp/tools.ts` e nos testes. A factory não tem instância do cliente
 * para vincular, por isso os callbacks do contexto que precisam do cliente
 * (`context.emit` e `context.onSessionChanged`) são ligados pelo próprio
 * construtor de `IGClient`, logo após receber as dependências.
 *
 * Não existe `docs/architecture/` neste repositório, por isso a decisão
 * está documentada neste comentário.
 *
 * Nota sobre o import circular: esta factory importa o valor `IGClient` de
 * `./IGClient.js` e `IGClient.ts` importa `createIGClientDependencies`
 * daqui. O ciclo é seguro porque nenhum dos dois usa o import alheio na
 * avaliação do módulo — só dentro de funções chamadas depois que ambos os
 * módulos já foram carregados.
 */
import type { Logger } from '@application/ports/logger.js'
import type { RequestContext } from '@infra/http/private-api.js'
import {
    DEFAULT_LOGIN_PACING_DELAY_RANGE,
    DEFAULT_LOGIN_REQUEST_INTERVAL_MS,
    DEFAULT_POST_LOGIN_DELAY_RANGE,
    PrivateApi
} from '@infra/http/private-api.js'
import { createHttp2FetchImpl } from '@infra/http/node-transport.js'
import { createPinnedFetch } from '@infra/http/pinned-fetch.js'
import { PublicApi } from '@infra/http/public-api.js'
import { GraphQlApi } from '@infra/http/graphql-api.js'
import { ConsoleLogger } from '@infra/logging/console-logger.js'
import type { IGClientOptions } from '@domain/types/client.js'
import { resolveRetryConfig } from '@domain/types/client.js'
import type { SessionData, SessionStore } from '@domain/types/session.js'
import type { DeviceSettings } from '@domain/types/device.js'
import {
    buildUserAgent,
    IG_API_CONSTANTS,
    IG_DEFAULT_DEVICE,
    IG_DEFAULT_TIMEZONE_OFFSET
} from '@infra/config/constants.js'
import { createSessionStore, FileSessionStore, MemorySessionStore } from '@infra/session/index.js'
import {
    countryCodeForCountry,
    countryFromLocale,
    generateAndroidDeviceId,
    generateUuid,
    normalizeDelayRange
} from '@shared/utils.js'
import { IGClient, type IGClientDependencies, type ResolvedEnvironment } from './IGClient.js'

/**
 * Monta as dependências de baixo nível do cliente sem criar coordenadores.
 *
 * O `RequestContext` devolvido ainda não tem `emit` nem `onSessionChanged`:
 * esses callbacks precisam da instância do cliente e são ligados pelo
 * construtor de `IGClient`.
 *
 * @param options - Opções do cliente (dispositivo, sessão, fetch, realtime...).
 * @param logger - Logger usado pelo contexto e pelo ambiente.
 * @returns Dependências prontas para `new IGClient(dependencies)`.
 */
export function createIGClientDependencies(
    options: IGClientOptions = {},
    logger: Logger = new ConsoleLogger('warn')
): IGClientDependencies {
    const device: DeviceSettings = { ...IG_DEFAULT_DEVICE, ...options.device }
    const locale = options.locale ?? 'en_US'
    const uuids = {
        phoneId: generateUuid(),
        uuid: generateUuid(),
        clientSessionId: `UFS-${generateUuid()}-1`,
        advertisingId: generateUuid(),
        androidDeviceId: generateAndroidDeviceId(),
        requestId: generateUuid(),
        traySessionId: `UFS-${generateUuid()}-1`
    }
    const session: SessionData = {
        version: 1,
        cookies: {},
        cookieScopes: {},
        deviceSettings: device,
        uuids
    }
    // Country follows the locale unless explicitly configured, and the
    // timezone offset is the coherent default for the device profile
    // (-14400), never the host clock with its inverted sign convention.
    const country = (options.country ?? countryFromLocale(locale) ?? 'US').toUpperCase()
    const countryCode = options.countryCode ?? countryCodeForCountry(country) ?? 1
    const userAgent = buildUserAgent(device, locale)
    // Single source for pacing, retry and transport tuning: `retryConfig`
    // wins over the legacy flat options, which only fill the gaps.
    const retry = resolveRetryConfig(options)
    const store: SessionStore = options.sessionStore
        ? createSessionStore(options.sessionStore, options.sessionPath)
        : options.sessionPath
          ? new FileSessionStore(options.sessionPath)
          : new MemorySessionStore()
    // Ownership decides what `client.close()` may release: a store or
    // fetch injected as an instance belongs to the caller, while the
    // built-in transport (always, for `native-http2`) and a store created
    // from a kind name/path are ours to close.
    const ownsStore = typeof options.sessionStore !== 'object'
    const ownedFetch =
        retry.httpTransport === 'native-http2'
            ? createHttp2FetchImpl({
                  timeoutMs: retry.requestTimeout,
                  allowPrivateHosts: options.allowPrivateHosts,
                  resolver: options.dnsResolver,
                  proxyUrl: retry.proxy
              })
            : options.fetchImpl
              ? undefined
              : createPinnedFetch({
                    allowPrivateHosts: options.allowPrivateHosts,
                    resolver: options.dnsResolver,
                    proxyUrl: retry.proxy
                })
    const context: RequestContext = {
        domain: options.domain ?? IG_API_CONSTANTS.apiDomain,
        locale,
        country,
        countryCode,
        timezoneOffset: options.timezoneOffset ?? IG_DEFAULT_TIMEZONE_OFFSET,
        userAgent,
        device,
        uuids,
        cookies: session.cookies,
        cookieScopes: session.cookieScopes,
        token: '',
        logger,
        fetchImpl: ownedFetch ?? (options.fetchImpl as typeof fetch),
        proxyUrl: retry.proxy,
        delayRange: normalizeDelayRange(retry.delayRange) ?? DEFAULT_LOGIN_PACING_DELAY_RANGE,
        postLoginDelayRange:
            normalizeDelayRange(retry.postLoginDelayRange) ?? DEFAULT_POST_LOGIN_DELAY_RANGE,
        loginPacing: retry.loginPacing,
        loginRequestIntervalMs: retry.loginRequestIntervalMs ?? DEFAULT_LOGIN_REQUEST_INTERVAL_MS,
        requestTimeout: retry.requestTimeout ?? 0,
        retries: retry.retries,
        navChain: options.navChain,
        loginThrottleRetry: retry.loginThrottleRetry,
        lastJson: {}
    }

    const env: ResolvedEnvironment = {
        options,
        logger,
        store,
        device,
        locale,
        country: context.country,
        countryCode: context.countryCode,
        timezoneOffset: context.timezoneOffset,
        userAgent,
        session,
        context
    }
    const api = new PrivateApi(context)
    const publicApi = new PublicApi(context)
    const graphqlApi = new GraphQlApi(context, api)
    const closeOwnedResources = async (): Promise<void> => {
        ownedFetch?.close()
        if (ownsStore) await store.close?.()
    }
    return { env, api, publicApi, graphqlApi, closeOwnedResources }
}

/**
 * Caminho canônico de construção do cliente: monta as dependências com
 * `createIGClientDependencies` e devolve um `IGClient`.
 *
 * Os coordenadores continuam lazy — nenhum deles é instanciado aqui.
 *
 * @param options - Opções do cliente (dispositivo, sessão, fetch, realtime...).
 * @param logger - Logger usado pelo cliente. Padrão: `ConsoleLogger('warn')`.
 * @returns Cliente pronto para `login()` / `loginBySessionId()` / `connect()`.
 */
export function createIGClient(
    options: IGClientOptions = {},
    logger: Logger = new ConsoleLogger('warn')
): IGClient {
    return new IGClient(createIGClientDependencies(options, logger))
}
