/** One DNS answer: an IP literal and its address family (4 or 6). */
export interface ResolvedAddress {
    readonly address: string
    readonly family: number
}

/**
 * Resolves a hostname to every A/AAAA answer. Injectable so tests can
 * simulate rebinding deterministically and applications can plug in a
 * corporate resolver; answers are always validated before connecting.
 */
export type DnsResolver = (hostname: string) => Promise<ReadonlyArray<ResolvedAddress>>
