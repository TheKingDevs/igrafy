import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import { asRecord } from '@shared/utils.js'
import {
    get,
    paginate,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface CollectionsCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export class CollectionsCoordinator {
    public constructor(private readonly deps: CollectionsCoordinatorDependencies) {}

    public async list(): Promise<JsonRecord[]> {
        const response = await get(this.deps.api, 'collections/list/', {
            collection_types: '["ALL_MEDIA_AUTO_COLLECTION","PRODUCT_AUTO_COLLECTION","MEDIA"]'
        })
        const items = Array.isArray(response.items) ? response.items : []
        return items.map((item) => asRecord(item))
    }

    public async pkByName(name: string): Promise<string | undefined> {
        const collections = await this.list()
        const found = collections.find((item) => item.name === name)
        const id = found?.collection_id ?? found?.pk ?? found?.id
        return id === undefined ? undefined : String(id)
    }

    public medias(collectionPk: string | number, amount?: number): Promise<JsonRecord[]> {
        const pk = String(collectionPk)
        const endpoint =
            pk.toLowerCase() === 'liked' ? 'feed/liked/' : `feed/collection/${pk}/posts/`
        return paginate(
            async (maxId) =>
                get(this.deps.api, endpoint, {
                    max_id: maxId,
                    include_igtv_preview: 'false'
                }),
            amount,
            ['items']
        )
    }

    public liked(amount?: number): Promise<JsonRecord[]> {
        return this.medias('liked', amount)
    }
}
