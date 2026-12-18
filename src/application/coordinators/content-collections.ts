import { CollectionNotFound } from '@domain/errors.js'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asArray, asRecord } from '@shared/utils.js'
import { get, type ContentCoordinatorDependencies, type JsonRecord } from './content-shared.js'

export interface CollectionsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

/** One page of collection media plus the cursor for the next page. */
export interface CollectionMediasChunk {
    readonly items: JsonRecord[]
    /** Cursor to pass as `maxId` for the next page; empty when exhausted. */
    readonly nextMaxId: string
}

const COLLECTION_TYPES = '["ALL_MEDIA_AUTO_COLLECTION","PRODUCT_AUTO_COLLECTION","MEDIA"]'
const MAX_PAGES = 200

const mediaPk = (item: JsonRecord): string => {
    const media = asRecord(item.media ?? item)
    return String(media.pk ?? media.id ?? '').split('_')[0] ?? ''
}

export class CollectionsCoordinator {
    public constructor(private readonly deps: CollectionsCoordinatorDependencies) {}

    /** List every collection, following `more_available` pagination. */
    public async list(): Promise<JsonRecord[]> {
        const collections: JsonRecord[] = []
        let maxId = ''
        for (let page = 0; page < MAX_PAGES; page++) {
            const response = await get(this.deps.api, 'collections/list/', {
                collection_types: COLLECTION_TYPES,
                max_id: maxId
            })
            collections.push(...asArray(response.items).map((item) => asRecord(item)))
            if (!response.more_available) break
            const next = response.next_max_id ?? response.max_id
            const cursor =
                typeof next === 'string' && next
                    ? next
                    : typeof next === 'number' && Number.isFinite(next)
                      ? String(next)
                      : ''
            if (!cursor || cursor === maxId) break
            maxId = cursor
        }
        return collections
    }

    public async pkByName(name: string): Promise<string | undefined> {
        const collections = await this.list()
        const found = collections.find((item) => item.name === name)
        const id = found?.collection_id ?? found?.pk ?? found?.id
        return id === undefined ? undefined : String(id)
    }

    /**
     * Fetch one page of a collection and expose its cursor.
     *
     * A numeric id reads that collection, `'liked'` reads liked media and
     * any other value reads saved posts. Items unwrap the `media` envelope
     * when present.
     */
    public async mediasChunk(
        collectionPk: string | number,
        maxId = ''
    ): Promise<CollectionMediasChunk> {
        const pk = String(collectionPk)
        const endpoint = /^\d+$/.test(pk)
            ? `feed/collection/${pk}/`
            : pk.toLowerCase() === 'liked'
              ? 'feed/liked/'
              : 'feed/saved/posts/'
        const params: Record<string, string> = { include_igtv_preview: 'false' }
        if (maxId) params.max_id = maxId
        const response = await get(this.deps.api, endpoint, params)
        const items = asArray(response.items).map((item) => {
            const record = asRecord(item)
            return asRecord(record.media ?? record)
        })
        const next = response.next_max_id ?? response.max_id
        return {
            items,
            nextMaxId:
                typeof next === 'string'
                    ? next
                    : typeof next === 'number' && Number.isFinite(next)
                      ? String(next)
                      : ''
        }
    }

    /**
     * Page through a collection until `amount` items (all when omitted) or
     * until `lastMediaPk` is reached, whichever comes first. The item with
     * `lastMediaPk` itself is not included.
     */
    public async medias(
        collectionPk: string | number,
        amount?: number,
        lastMediaPk?: string | number
    ): Promise<JsonRecord[]> {
        const limit =
            amount === undefined || amount === 0 ? undefined : Math.max(0, Math.trunc(amount))
        const stopPk = lastMediaPk === undefined ? '' : String(lastMediaPk).split('_')[0]
        const results: JsonRecord[] = []
        let maxId = ''
        for (let page = 0; page < MAX_PAGES; page++) {
            const chunk = await this.mediasChunk(collectionPk, maxId)
            let reachedStop = false
            for (const item of chunk.items) {
                if (stopPk && mediaPk(item) === stopPk) {
                    reachedStop = true
                    break
                }
                results.push(item)
                if (limit !== undefined && results.length >= limit) return results
            }
            if (reachedStop || chunk.items.length === 0 || !chunk.nextMaxId) break
            if (chunk.nextMaxId === maxId) break
            maxId = chunk.nextMaxId
        }
        return results
    }

    /** Resolve a collection by name, then page through its media. */
    public async mediasByName(
        name: string,
        amount?: number,
        lastMediaPk?: string | number
    ): Promise<JsonRecord[]> {
        const pk = await this.pkByName(name)
        if (pk === undefined) throw new CollectionNotFound(`Collection not found: ${name}`)
        return this.medias(pk, amount, lastMediaPk)
    }

    public liked(amount?: number, lastMediaPk?: string | number): Promise<JsonRecord[]> {
        return this.medias('liked', amount, lastMediaPk)
    }
}
