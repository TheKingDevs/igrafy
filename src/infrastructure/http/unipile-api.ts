import type { RequestContext } from './private-api.js'
import type { IGUnipileOptions } from '../../domain/types/client.js'
import { resolveMedia, type MediaSource } from '../media/media.js'
import { parseJsonRecord } from './public-api.js'
import { assertSafeHttpUrl, safeMerge, sanitizeRecord } from '../../shared/url-guard.js'

/** Default Unipile API origin documented for messaging actions. */
export const UNIPILE_DEFAULT_BASE_URL = 'https://api.unipile.com/v2'

const MAX_CHAT_PICTURE_BYTES = 16 * 1024 * 1024

export interface UnipileRequestOptions {
    readonly method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
    readonly signal?: AbortSignal
}

/** Error raised by the optional Unipile adapter. */
export class UnipileError extends Error {
    public readonly status?: number
    public readonly data: Readonly<Record<string, unknown>>

    public constructor(
        message: string,
        data: Readonly<Record<string, unknown>> = {},
        status?: number
    ) {
        super(message)
        this.name = new.target.name
        this.status = status
        this.data = data
        Object.setPrototypeOf(this, new.target.prototype)
    }
}

const requiredId = (value: string | number, name: string): string => {
    const normalized = String(value ?? '').trim()
    if (!normalized) throw new UnipileError(`${name} is required`)
    return normalized
}

const errorMessage = (data: Readonly<Record<string, unknown>>, status: number): string => {
    for (const key of ['message', 'detail', 'title', 'error']) {
        const value = data[key]
        if (typeof value === 'string' && value) return value
    }
    return `Unipile request failed with HTTP ${status}`
}

/**
 * Optional adapter for Unipile messaging actions that are not available on the
 * Instagram private API, such as pinning an existing chat message.
 *
 * Unipile uses its own `chat_id`/`message_id` identifiers and credentials.
 * They are not interchangeable with Instagram thread/message IDs.
 */
export class UnipileApi {
    public constructor(
        private readonly context: RequestContext,
        private readonly options: Partial<IGUnipileOptions> = {}
    ) {}

    /** Whether an API key was configured. */
    public get configured(): boolean {
        return Boolean(this.options.apiKey?.trim())
    }

    private baseUrl(): URL {
        const value = this.options.baseUrl?.trim() || UNIPILE_DEFAULT_BASE_URL
        return assertSafeHttpUrl(value, { requireHttps: true })
    }

    private endpoint(path: string): URL {
        const url = this.baseUrl()
        const basePath = url.pathname.replace(/\/+$/, '')
        const account = this.options.accountId?.trim()
        const accountPath = account ? `/${encodeURIComponent(account)}` : ''
        const suffix = path.replace(/^\/+/, '')
        url.pathname = `${basePath}${accountPath}/${suffix}`.replace(/\/{2,}/g, '/')
        url.search = ''
        url.hash = ''
        return url
    }

    private headers(): Record<string, string> {
        const apiKey = this.options.apiKey?.trim()
        if (!apiKey) {
            throw new UnipileError('Unipile is not configured: pass `unipile.apiKey` to IGClient')
        }
        const headers: Record<string, string> = {
            Accept: 'application/json',
            'Content-Type': 'application/json'
        }
        safeMerge(headers, sanitizeRecord(this.options.headers ?? {}) as Record<string, string>)
        headers['X-API-KEY'] = apiKey
        return headers
    }

    /** Send a JSON request to a path relative to the configured Unipile base URL. */
    public async request(
        path: string,
        body: Readonly<Record<string, unknown>> = {},
        options: UnipileRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const url = this.endpoint(path)
        const response = await this.context.fetchImpl(url.toString(), {
            method: options.method ?? 'POST',
            headers: this.headers(),
            body: JSON.stringify(body),
            signal: options.signal
        })
        const text = await response.text()
        const data = parseJsonRecord(text)
        if (!response.ok) {
            throw new UnipileError(errorMessage(data, response.status), data, response.status)
        }
        return data
    }

    /** Update a chat through `PATCH /chats/{chat_id}`. */
    public updateChat(
        chatId: string | number,
        body: Readonly<Record<string, unknown>>,
        options: UnipileRequestOptions = {}
    ): Promise<Record<string, unknown>> {
        const chat = requiredId(chatId, 'chatId')
        return this.request(`chats/${encodeURIComponent(chat)}`, body, {
            ...options,
            method: 'PATCH'
        })
    }

    /**
     * Change a group/chat picture through `PATCH /chats/{chat_id}` using the
     * Unipile `picture` upload object (base64 content, MIME type and filename).
     */
    public async setChatPicture(
        chatId: string | number,
        source: MediaSource,
        options: { readonly signal?: AbortSignal } = {}
    ): Promise<boolean> {
        const media = await resolveMedia(source, this.context.fetchImpl, {
            maxBytes: MAX_CHAT_PICTURE_BYTES
        })
        if (!media.mimeType.startsWith('image/')) {
            throw new TypeError(`Chat picture must be an image, got ${media.mimeType}`)
        }
        await this.updateChat(
            chatId,
            {
                picture: {
                    content: media.data.toString('base64'),
                    content_type: media.mimeType,
                    filename: media.filename
                }
            },
            options
        )
        return true
    }

    /**
     * Pin or unpin an existing Unipile chat message.
     *
     * `POST /chats/{chat_id}/messages/{message_id}/pin` with
     * `{ "pin_status": true }` to pin and `false` to unpin.
     */
    public async pinMessage(
        chatId: string | number,
        messageId: string | number,
        pinStatus = true,
        options: { readonly signal?: AbortSignal } = {}
    ): Promise<boolean> {
        const chat = requiredId(chatId, 'chatId')
        const message = requiredId(messageId, 'messageId')
        await this.request(
            `chats/${encodeURIComponent(chat)}/messages/${encodeURIComponent(message)}/pin`,
            { pin_status: Boolean(pinStatus) },
            options
        )
        return true
    }

    /** Unpin an existing Unipile chat message. */
    public unpinMessage(
        chatId: string | number,
        messageId: string | number,
        options: { readonly signal?: AbortSignal } = {}
    ): Promise<boolean> {
        return this.pinMessage(chatId, messageId, false, options)
    }
}
