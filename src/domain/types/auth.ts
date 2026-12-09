export interface IGAuthResult {
    readonly userId: string
    readonly username: string | null
    readonly sessionId: string
}

/** Options for password login when the account uses a second factor. */
export interface IGPasswordLoginOptions {
    /** Preferred channel: `EMAIL`, `SMS` or `AFAD` (approve on another device). */
    readonly twoFactorMethod?: 'EMAIL' | 'SMS' | 'AFAD' | (string & {})
}

/** Entrada aceita para concluir um login por link/sessão. */
export type IGLoginLinkSessionInput =
    | string
    | {
          readonly sessionId?: string
          readonly cookies?: Readonly<Record<string, string>>
          readonly settings?: string | Record<string, unknown>
      }

export interface IGLoginLinkCreateOptions {
    /** Tempo de expiração do link em milissegundos. Padrão: 10 minutos. */
    readonly expiresInMs?: number
    /** URL base para onde o usuário deve ser direcionado. Padrão: login do Instagram. */
    readonly loginUrl?: string
    /** URL de callback do integrador; se informada, é anexada como query `callback`. */
    readonly callbackUrl?: string
    /** Metadados opacos do integrador (não enviados ao Instagram). */
    readonly metadata?: Readonly<Record<string, unknown>>
}

export type IGLoginLinkStatus = 'pending' | 'completed' | 'expired' | 'cancelled'

export interface IGLoginLink {
    readonly id: string
    readonly url: string
    readonly loginUrl: string
    readonly status: IGLoginLinkStatus
    readonly createdAt: string
    readonly expiresAt: string
    readonly callbackUrl?: string
    readonly metadata?: Readonly<Record<string, unknown>>
}

export interface IGLoginLinkCompletion {
    readonly link: IGLoginLink
    readonly auth: IGAuthResult
}
