import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { SessionData } from '../../domain/types/session.js'
import type { PrivateApiPort } from '../ports/private-api.js'
import {
    boolFromStatus,
    get,
    getSessionIds,
    ok,
    post,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

export interface AccountCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export class AccountCoordinator {
    public constructor(private readonly deps: AccountCoordinatorDependencies) {}

    public info(): Promise<JsonRecord> {
        return get(this.deps.api, 'accounts/current_user/', { edit: 'true' })
    }

    public async edit(data: Record<string, unknown>): Promise<JsonRecord> {
        const response = await postWithDefaults(this.deps, 'accounts/edit_profile/', { ...data })
        return response
    }

    public async setPrivate(): Promise<boolean> {
        const response = await postWithDefaults(this.deps, 'accounts/set_private/', {})
        return ok(response)
    }

    public async setPublic(): Promise<boolean> {
        const response = await postWithDefaults(this.deps, 'accounts/set_public/', {})
        return ok(response)
    }

    public securityInfo(): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'accounts/account_security_info/', {})
    }

    public async changePassword(oldPassword: string, newPassword: string): Promise<JsonRecord> {
        const timestamp = Math.floor(Date.now() / 1000).toString()
        const encOldPassword = `#PWD_INSTAGRAM:4:${timestamp}:${oldPassword}`
        const encNewPassword = `#PWD_INSTAGRAM:4:${timestamp}:${newPassword}`
        const { uuid, userId } = getSessionIds(this.deps.session)
        return post(
            this.deps.api,
            'accounts/change_password/',
            {
                _uid: userId,
                _uuid: uuid,
                enc_old_password: encOldPassword,
                enc_new_password1: encNewPassword,
                enc_new_password2: encNewPassword
            },
            { signed: false }
        )
    }

    public async setBiography(text: string): Promise<boolean> {
        const { userId } = getSessionIds(this.deps.session)
        const response = await postWithDefaults(this.deps, 'accounts/set_biography/', {
            raw_text: text,
            logged_in_uids: JSON.stringify([userId])
        })
        return ok(response)
    }

    public setExternalUrl(url: string): Promise<JsonRecord> {
        const { userId, uuid } = getSessionIds(this.deps.session)
        const body = JSON.stringify({
            updated_links: JSON.stringify([{ url, title: '', link_type: 'external' }]),
            _uid: userId,
            _uuid: uuid
        })
        return post(
            this.deps.api,
            'accounts/update_bio_links/',
            { ig_sig_key_version: '4', signed_body: `SIGNATURE.${body}` } as Record<
                string,
                unknown
            >,
            { signed: false }
        )
    }

    public removeBioLinks(ids: ReadonlyArray<string | number>): Promise<JsonRecord> {
        const { userId, uuid } = getSessionIds(this.deps.session)
        const body = JSON.stringify({
            _uid: userId,
            _uuid: uuid,
            link_ids: ids.map((id) => String(id))
        })
        return post(
            this.deps.api,
            'accounts/remove_bio_links/',
            { signed_body: `SIGNATURE.${body}` } as Record<string, unknown>,
            { signed: false }
        )
    }

    public async changePicture(
        pathOrBytes: string | Uint8Array | ArrayBuffer | Buffer
    ): Promise<JsonRecord> {
        const data =
            typeof pathOrBytes === 'string'
                ? await readFile(pathOrBytes)
                : Buffer.from(
                      pathOrBytes instanceof ArrayBuffer
                          ? new Uint8Array(pathOrBytes)
                          : (pathOrBytes as Uint8Array)
                  )
        const filename = typeof pathOrBytes === 'string' ? basename(pathOrBytes) : 'profile.jpg'
        const uploadId = Date.now().toString()
        return postWithDefaults(
            this.deps,
            'accounts/change_profile_picture/',
            {
                upload_id: uploadId,
                use_fbuploader: true,
                filename,
                photo_data: data.toString('base64')
            },
            { signed: false }
        )
    }

    public sendConfirmEmail(email: string): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'accounts/send_confirm_email/', {
            send_source: 'personal_information',
            email
        })
    }

    public confirmEmail(email: string, code: string): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'accounts/verify_email_code/', { email, code })
    }

    public sendConfirmPhone(phone: string): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'accounts/initiate_phone_number_confirmation/', {
            android_build_type: 'release',
            send_source: 'edit_profile',
            phone_number: phone
        })
    }

    public confirmPhone(phone: string, code: string): Promise<JsonRecord> {
        return postWithDefaults(this.deps, 'accounts/confirm_phone_number/', {
            phone_number: phone,
            verification_code: code
        })
    }

    public newsInbox(markAsSeen = false): Promise<JsonRecord> {
        return get(this.deps.api, 'news/inbox/', { mark_as_seen: markAsSeen })
    }
}
