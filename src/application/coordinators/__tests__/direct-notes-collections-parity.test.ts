import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createNoopLogger } from '@application/ports/logger.js'
import { CollectionsCoordinator } from '@application/coordinators/content-collections.js'
import { NotesCoordinator } from '@application/coordinators/content-notes.js'
import { InstantsCoordinator } from '@application/coordinators/instants-coordinator.js'
import {
    MessageCoordinator,
    type MessageCoordinatorDependencies
} from '@application/coordinators/message-coordinator.js'
import { RelationshipsCoordinator } from '@application/coordinators/relationships-coordinator.js'
import { makeApi, makeRequestContext, makeSession } from '../../../__tests__/factories.js'

const createdNoteResponse = (id: string, text: string) => ({
    data: {
        xdt_create_inbox_tray_item: {
            success: true,
            inbox_tray_item: {
                inbox_tray_item_id: id,
                note_dict: { note_id: id, text, note_style: 0 }
            }
        }
    }
})

const makeMessageCoordinator = () => {
    const { api, calls } = makeApi(async ({ options }) => ({
        status: 'ok',
        payload: {
            item_id: 'msg-1',
            thread_id: 123,
            client_context: options.data?.client_context
        }
    }))
    const uploads: string[] = []
    const deps = {
        api,
        context: makeRequestContext(),
        session: makeSession(),
        logger: createNoopLogger(),
        uploader: {
            upload: async (kind: string) => {
                uploads.push(kind)
                return 'attachment-1'
            }
        },
        stickers: {
            upload: async () => ({ uploadId: 'up-1', stickerPk: 'sticker-1', media: {} }),
            tray: async () => ({ status: 'ok' })
        },
        emit: () => undefined,
        resolveThreadId: async () => null
    } as unknown as MessageCoordinatorDependencies
    return { coordinator: new MessageCoordinator(deps), calls, uploads }
}

describe('NotesCoordinator inbox tray parity', () => {
    it('create sends a style 0 note through the GraphQL mutation, preserving emoji', async () => {
        const { api, calls } = makeApi(async () => createdNoteResponse('note-1', 'oi 😀🔥'))
        const coordinator = new NotesCoordinator({ api, session: makeSession() })

        const result = await coordinator.create('oi 😀🔥', 1)

        assert.equal(result.id, 'note-1')
        assert.equal(calls.length, 1)
        assert.equal(calls[0]?.endpoint, 'graphql/query')
        assert.equal(calls[0]?.options.url, 'https://i.instagram.com/graphql/query')
        assert.equal(calls[0]?.options.signed, false)
        const headers = calls[0]?.options.headers as Record<string, string>
        assert.equal(headers['X-FB-Friendly-Name'], 'CreateInboxTrayItemRequest')
        assert.equal(headers['X-Root-Field-Name'], 'xdt_create_inbox_tray_item')
        assert.equal(headers['X-GraphQL-Client-Library'], 'pando')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.client_doc_id, '3510400299951610199199089856')
        assert.equal(data.fb_api_req_friendly_name, 'CreateInboxTrayItemRequest')
        const variables = JSON.parse(String(data.variables)) as Record<string, unknown>
        assert.deepEqual(variables, {
            should_fetch_content_note_stack_video_info: false,
            request: {
                inbox_tray_item_type: 'note',
                audience: 1,
                additional_params: {
                    note_create_params: { text: 'oi 😀🔥', note_style: 0 }
                }
            }
        })
    })

    it('create rejects an unknown audience before any request', async () => {
        const { api, calls } = makeApi()
        const coordinator = new NotesCoordinator({ api, session: makeSession() })
        assert.throws(() => coordinator.create('hi', 2 as never), TypeError)
        assert.equal(calls.length, 0)
    })

    it('createMusic uses the same mutation surface with root-field/pando headers', async () => {
        const { api, calls } = makeApi(async ({ endpoint }) =>
            endpoint === 'music/notes_audio_browser/'
                ? { alacorn_session_id: 'alacorn-1', status: 'ok' }
                : createdNoteResponse('note-2', '')
        )
        const coordinator = new NotesCoordinator({ api, session: makeSession() })

        const result = await coordinator.createMusic(
            { audio_asset_id: 'audio-1', audio_cluster_id: 'cluster-1' },
            { browseSessionId: 'browse-1' }
        )

        assert.equal(result.id, 'note-2')
        const graphql = calls.find((call) => call.endpoint === 'graphql/query')
        assert.ok(graphql)
        assert.equal(graphql.options.url, 'https://i.instagram.com/graphql/query')
        const headers = graphql.options.headers as Record<string, string>
        assert.equal(headers['X-FB-Friendly-Name'], 'CreateInboxTrayItemRequest')
        assert.equal(headers['X-Root-Field-Name'], 'xdt_create_inbox_tray_item')
        assert.equal(headers['X-GraphQL-Client-Library'], 'pando')
        const data = graphql.options.data as Record<string, unknown>
        const variables = JSON.parse(String(data.variables)) as {
            request: {
                additional_params: {
                    note_create_params: {
                        note_style: number
                        note_create_info: {
                            music_note_create_info: Record<string, unknown>
                        }
                    }
                }
            }
        }
        const params = variables.request.additional_params.note_create_params
        assert.equal(params.note_style, 1)
        assert.equal(params.note_create_info.music_note_create_info.audio_asset_id, 'audio-1')
        assert.equal(params.note_create_info.music_note_create_info.alacorn_session_id, 'alacorn-1')
        assert.equal(params.note_create_info.music_note_create_info.duration, 30000)
    })

    it('list reads the inbox tray and noteByUser returns a single note or undefined', async () => {
        const { api, calls } = makeApi(async () => ({
            data: {
                xdt_get_inbox_tray_items: {
                    inbox_tray_items: [
                        {
                            inbox_tray_item_id: 'n1',
                            note_dict: { text: 'ola', author_id: '7' },
                            pog_info: {
                                pog_users: [{ id: '7', username: 'Alice', full_name: 'Alice A' }]
                            }
                        },
                        { inbox_tray_item_id: 'x1', pog_info: { pog_users: [] } },
                        {
                            inbox_tray_item_id: 'n2',
                            note_dict: {
                                note_id: 'n2',
                                text: 'hey',
                                author: { pk: '8', username: 'bob' }
                            }
                        }
                    ]
                }
            }
        }))
        const coordinator = new NotesCoordinator({ api, session: makeSession() })

        const notes = await coordinator.list()

        assert.equal(calls[0]?.endpoint, 'graphql/query')
        const data = calls[0]?.options.data as Record<string, unknown>
        assert.equal(data.client_doc_id, '26838444193647008103482058049')
        assert.equal(data.fb_api_req_friendly_name, 'InboxTrayRequest')
        const headers = calls[0]?.options.headers as Record<string, string>
        assert.equal(headers['X-Root-Field-Name'], 'xdt_get_inbox_tray_items')
        assert.equal(headers.Priority, 'u=3, i')
        assert.equal(notes.length, 2)
        assert.equal(notes[0]?.id, 'n1')
        assert.equal(coordinator.noteByUser(notes, '@ALICE')?.text, 'ola')
        assert.equal(coordinator.noteTextByUser(notes, 'bob'), 'hey')
        assert.equal(coordinator.noteByUser(notes, 'carol'), undefined)
        assert.equal(coordinator.noteTextByUser(notes, 'carol'), undefined)
        assert.equal(coordinator.byUser(notes, 'alice').length, 1)
    })
})

describe('CollectionsCoordinator parity', () => {
    it('list follows more_available pagination', async () => {
        const { api, calls } = makeApi(async ({ options }) =>
            options.params?.max_id === 'cursor-1'
                ? { items: [{ name: 'B', collection_id: '2' }], more_available: false }
                : {
                      items: [{ name: 'A', collection_id: '1' }],
                      more_available: true,
                      next_max_id: 'cursor-1'
                  }
        )
        const coordinator = new CollectionsCoordinator({ api, session: makeSession() })

        assert.deepEqual(
            (await coordinator.list()).map((item) => item.name),
            ['A', 'B']
        )
        assert.equal(calls.length, 2)
        assert.equal(calls[1]?.options.params?.max_id, 'cursor-1')
    })

    it('mediasChunk exposes the cursor and unwraps media envelopes', async () => {
        const { api, calls } = makeApi(async () => ({
            items: [{ media: { pk: '11' } }, { pk: '12' }],
            next_max_id: 'next-1'
        }))
        const coordinator = new CollectionsCoordinator({ api, session: makeSession() })

        const chunk = await coordinator.mediasChunk('99', 'cur-0')

        assert.equal(calls[0]?.endpoint, 'feed/collection/99/')
        assert.equal(calls[0]?.options.params?.max_id, 'cur-0')
        assert.equal(calls[0]?.options.params?.include_igtv_preview, 'false')
        assert.deepEqual(
            chunk.items.map((item) => item.pk),
            ['11', '12']
        )
        assert.equal(chunk.nextMaxId, 'next-1')
    })

    it('mediasChunk routes liked and saved collections', async () => {
        const { api, calls } = makeApi(async () => ({ items: [] }))
        const coordinator = new CollectionsCoordinator({ api, session: makeSession() })

        await coordinator.mediasChunk('liked')
        await coordinator.mediasChunk('saved')

        assert.equal(calls[0]?.endpoint, 'feed/liked/')
        assert.equal(calls[1]?.endpoint, 'feed/saved/posts/')
        assert.equal(calls[0]?.options.params?.max_id, undefined)
    })

    it('medias stops at amount and before lastMediaPk', async () => {
        const pages: Record<string, Record<string, unknown>> = {
            '': { items: [{ pk: '1' }, { pk: '2' }], next_max_id: 'c1' },
            c1: { items: [{ pk: '3' }, { pk: '4' }], next_max_id: 'c2' },
            c2: { items: [{ pk: '5' }] }
        }
        const { api } = makeApi(async ({ options }) => pages[String(options.params?.max_id ?? '')]!)
        const coordinator = new CollectionsCoordinator({ api, session: makeSession() })

        assert.deepEqual(
            (await coordinator.medias('99', 3)).map((item) => item.pk),
            ['1', '2', '3']
        )
        assert.deepEqual(
            (await coordinator.medias('99', undefined, '4')).map((item) => item.pk),
            ['1', '2', '3']
        )
    })

    it('mediasByName resolves the collection and fails clearly when absent', async () => {
        const { api } = makeApi(async ({ endpoint }) =>
            endpoint === 'collections/list/'
                ? { items: [{ name: 'Receitas', collection_id: '55' }] }
                : { items: [{ pk: '1' }] }
        )
        const coordinator = new CollectionsCoordinator({ api, session: makeSession() })

        assert.deepEqual(
            (await coordinator.mediasByName('Receitas')).map((item) => item.pk),
            ['1']
        )
        await assert.rejects(() => coordinator.mediasByName('Nada'), /Collection not found/)
    })
})

describe('Direct send parity', () => {
    it('sendFile dispatches photo and video files and rejects other kinds', async () => {
        const { coordinator, uploads } = makeMessageCoordinator()
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-send-file-'))
        try {
            const photo = join(folder, 'photo.png')
            await writeFile(
                photo,
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
            )
            const video = join(folder, 'clip.mp4')
            await writeFile(
                video,
                Buffer.concat([
                    Buffer.from([0, 0, 0, 24]),
                    Buffer.from('ftypisom'),
                    Buffer.alloc(64)
                ])
            )

            await coordinator.sendFile({ threadId: 123 }, photo)
            await coordinator.sendFile({ threadId: 123 }, video, 'video')
            assert.deepEqual(uploads, ['image', 'video'])
            assert.throws(
                () => coordinator.sendFile({ threadId: 123 }, photo, 'audio' as never),
                TypeError
            )
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('text containing http routes to the link broadcast', async () => {
        const { coordinator, calls } = makeMessageCoordinator()
        await coordinator.sendText({ threadId: 123 }, 'veja http aqui')
        assert.equal(calls[0]?.endpoint, 'direct_v2/threads/broadcast/link/')
        assert.equal(calls[0]?.options.data?.link_text, 'veja http aqui')
        assert.equal(calls[0]?.options.data?.link_urls, '[]')
    })

    it('rejects invalid navChain and text sendAttribute before any request', async () => {
        const { coordinator, calls } = makeMessageCoordinator()
        await assert.rejects(
            () => coordinator.sendText({ threadId: 123 }, 'oi', { navChain: ' chain ' }),
            TypeError
        )
        await assert.rejects(
            () => coordinator.sendText({ threadId: 123 }, 'oi', { navChain: 'a\nb' }),
            TypeError
        )
        await assert.rejects(
            () =>
                coordinator.sendText({ threadId: 123 }, 'oi', {
                    sendAttribute: 'feed_timeline'
                }),
            TypeError
        )
        assert.equal(calls.length, 0)
    })

    it('mentions stay rejected without inventing a wire format', async () => {
        const { coordinator, calls } = makeMessageCoordinator()
        await assert.rejects(
            () => coordinator.sendText({ threadId: 123 }, 'oi @alice', { mentions: ['7'] }),
            TypeError
        )
        assert.equal(calls.length, 0)
    })
})

describe('Report and Instants parity', () => {
    it('report walks the confirmed spam tag chain', async () => {
        const contexts = ['ctx-0', 'ctx-1', 'ctx-2', 'ctx-3']
        let step = 0
        const { api, calls } = makeApi(async () => ({
            response: {
                context: contexts[step++],
                follow_up_actions: step === contexts.length ? [{}] : undefined
            }
        }))
        const coordinator = new RelationshipsCoordinator({ api, session: makeSession() })

        assert.equal(await coordinator.report('99'), true)
        assert.equal(calls.length, 4)
        assert.equal(calls[0]?.endpoint, 'reports/get_frx_prompt/')
        assert.equal(calls[0]?.options.data?.object_id, '99')
        assert.equal(calls[0]?.options.data?.frx_prompt_request_type, '1')
        const tags = calls
            .slice(1)
            .map((call) => JSON.parse(String(call.options.data?.selected_tag_types)) as string[])
        assert.deepEqual(tags, [['ig_report_account'], ['ig_its_inappropriate'], ['ig_spam_v3']])
    })

    it('report rejects unknown reasons before any request', async () => {
        const { api, calls } = makeApi()
        const coordinator = new RelationshipsCoordinator({ api, session: makeSession() })
        await assert.rejects(() => coordinator.report('99', 'other' as never), /Unsupported/)
        await assert.rejects(() => coordinator.report('99', '__proto__' as never), /Unsupported/)
        assert.equal(calls.length, 0)
    })

    it('instants delete is true only when the server confirms deletion', async () => {
        const confirmed = makeApi(async () => ({ status: 'ok', did_delete: true }))
        const unconfirmed = makeApi(async () => ({ status: 'ok', did_delete: false }))
        const make = (api: typeof confirmed.api) =>
            new InstantsCoordinator({ api, session: makeSession(), context: makeRequestContext() })

        assert.equal(await make(confirmed.api).delete('m1'), true)
        assert.equal(await make(unconfirmed.api).delete('m1'), false)
        assert.equal(confirmed.calls[0]?.endpoint, 'media/m1/soft_delete/')
    })

    it('instants send rejects video sources', async () => {
        const { api, calls } = makeApi()
        const coordinator = new InstantsCoordinator({
            api,
            session: makeSession(),
            context: makeRequestContext()
        })
        const folder = await mkdtemp(join(tmpdir(), 'igrafy-instants-'))
        try {
            const video = join(folder, 'clip.mp4')
            await writeFile(
                video,
                Buffer.concat([
                    Buffer.from([0, 0, 0, 24]),
                    Buffer.from('ftypisom'),
                    Buffer.alloc(64)
                ])
            )
            await assert.rejects(() => coordinator.send(video), TypeError)
            assert.equal(calls.length, 0)
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })
})

describe('production dependencies guard', () => {
    it('package.json declares no production dependencies', async () => {
        const packageJson = JSON.parse(
            await readFile(join(process.cwd(), 'package.json'), 'utf8')
        ) as Record<string, unknown>
        const dependencies = packageJson.dependencies as Record<string, unknown> | undefined
        assert.deepEqual(dependencies ?? {}, {})
    })
})
