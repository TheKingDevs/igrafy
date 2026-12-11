/**
 * Minimal fetch-compatible HTTP client port.
 *
 * This is `typeof fetch` as a named port so coordinators and adapters can
 * depend on the contract instead of the global: any `fetch` implementation
 * (global fetch, a test double, a wrapped transport) satisfies it, and it
 * stays assignable to `typeof fetch` wherever the concrete type is still
 * required.
 */
export type HttpClientPort = (
    input: string | URL | Request,
    init?: RequestInit
) => Promise<Response>
