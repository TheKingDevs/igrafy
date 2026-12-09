import { readFile } from 'node:fs/promises'
import type { SessionData } from '@domain/types/session.js'
import type { PrivateApiPort } from '@application/ports/private-api.js'
import {
    get,
    getSessionIds,
    ok,
    post,
    postWithDefaults,
    type ContentCoordinatorDependencies,
    type JsonRecord
} from './content-shared.js'

type AccountUploadApi = PrivateApiPort & {
    readonly context: { readonly domain: string; readonly fetchImpl: typeof fetch }
}

export interface AccountCoordinatorDependencies extends ContentCoordinatorDependencies {
    readonly api: PrivateApiPort
    readonly session: SessionData
}

export type ProfessionalAccountType = 2 | 3
export interface ProfessionalConversionOptions {
    readonly toAccountType?: ProfessionalAccountType
    readonly categoryId?: string | number
    readonly shouldShowCategory?: boolean
    readonly shouldShowPublicContacts?: boolean
    readonly entryPoint?: string
    readonly creatorDestinationMigration?: boolean
    readonly extraData?: Record<string, unknown>
}

export class AccountCoordinator {
    public constructor(private readonly deps: AccountCoordinatorDependencies) {}

    public info(): Promise<JsonRecord> {
        return get(this.deps.api, 'accounts/current_user/', { edit: 'true' })
    }

    public async edit(data: Record<string, unknown>): Promise<JsonRecord> {
        const payload = { ...data }
        if (typeof payload.full_name === 'string' && !('first_name' in payload)) {
            payload.first_name = payload.full_name
            delete payload.full_name
        }
        const userData =
            !('email' in payload) || !('phone_number' in payload) ? await this.info() : null
        const merged = { ...(userData ?? {}), ...payload }
        const allowed = [
            'external_url',
            'username',
            'first_name',
            'biography',
            'phone_number',
            'email'
        ]
        const body: Record<string, unknown> = {}
        for (const key of allowed) {
            if (merged[key] !== undefined && merged[key] !== null) body[key] = merged[key]
        }
        const response = await postWithDefaults(this.deps, 'accounts/edit_profile/', body)
        const biography = typeof payload.biography === 'string' ? payload.biography : undefined
        if (biography !== undefined) {
            await this.setBiography(biography)
        }
        return response
    }

    /**
     * Alias for `edit()`.
     *
     * @param data - Profile fields accepted by `accounts/edit_profile/`.
     * @returns The private edit response.
     */
    public accountEdit(data: Record<string, unknown>): Promise<JsonRecord> {
        return this.edit(data)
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

    public async changePassword(oldPassword: string, newPassword: string): Promise<boolean> {
        const { encryptPassword } = await import('@infra/auth/password.js')
        const api = this.deps.api as unknown as Parameters<typeof encryptPassword>[0]
        const encOldPassword = await encryptPassword(api, oldPassword)
        const encNewPassword = await encryptPassword(api, newPassword)
        const { uuid, userId } = getSessionIds(this.deps.session)
        try {
            const result = await post(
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
            return ok(result)
        } catch {
            return false
        }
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
        const uploadId = Date.now().toString()
        const uploadName = `${uploadId}_0_${Math.floor(Math.random() * 1_000_000_000)}`
        const { instagramRuploadUrl } = await import('@shared/instagram-links.js')
        const { generateUuid } = await import('@shared/utils.js')
        const api = this.deps.api as AccountUploadApi
        const url = instagramRuploadUrl('photo', uploadName, api.context.domain)
        const ruploadParams = {
            retry_context: '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}',
            media_type: '1',
            upload_id: uploadId,
            image_compression: JSON.stringify({
                lib_name: 'moz',
                lib_version: '3.1.m',
                quality: '80'
            })
        }
        const response = await api.context.fetchImpl(url, {
            method: 'POST',
            headers: {
                ...api.headers(url),
                'Accept-Encoding': 'gzip',
                'X-Instagram-Rupload-Params': JSON.stringify(ruploadParams),
                X_FB_PHOTO_WATERFALL_ID: generateUuid(),
                'X-Entity-Type': 'image/jpeg',
                Offset: '0',
                'X-Entity-Name': uploadName,
                'X-Entity-Length': String(data.length),
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(data.length)
            },
            body: data as unknown as BodyInit
        })
        if (!response.ok) {
            const text = await response.text().catch(() => '')
            throw new Error(
                `changePicture rupload failed: ${response.status} ${text.slice(0, 256)}`
            )
        }
        return postWithDefaults(this.deps, 'accounts/change_profile_picture/', {
            use_fbuploader: true,
            upload_id: uploadId
        })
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

    public confirmPhone(phone: string, code: string, hasSmsConsent = false): Promise<JsonRecord> {
        const data: Record<string, unknown> = {
            phone_number: phone,
            verification_code: code
        }
        if (hasSmsConsent) data.has_sms_consent = 'true'
        return postWithDefaults(this.deps, 'accounts/verify_sms_code/', data)
    }

    public newsInbox(markAsSeen = false): Promise<JsonRecord> {
        return get(this.deps.api, 'news/inbox/', { mark_as_seen: markAsSeen })
    }

    public accountInfo(): Promise<JsonRecord> {
        return this.info().then((r) =>
            r.user && typeof r.user === 'object' ? (r.user as JsonRecord) : r
        )
    }

    public async accountSetAiInfo(enabled: boolean): Promise<JsonRecord> {
        const AI_LABEL_DOC_ID = '85502578717429613610069073956'
        await post(
            this.deps.api,
            'graphql/query',
            {
                method: 'post',
                format: 'json',
                server_timestamps: 'true',
                locale: 'user',
                fb_api_req_friendly_name: 'AIGMUpdateAccountLabelVisibilityMutation',
                enable_canonical_naming: 'true',
                enable_canonical_variable_overrides: 'true',
                enable_canonical_naming_ambiguous_type_prefixing: 'true',
                client_doc_id: AI_LABEL_DOC_ID,
                variables: JSON.stringify({ is_enabled: enabled })
            },
            {
                signed: false,
                headers: { 'X-Client-Doc-Id': AI_LABEL_DOC_ID }
            }
        )
        return this.accountInfo()
    }

    public async accountConvertToProfessional(
        options: ProfessionalConversionOptions = {}
    ): Promise<JsonRecord> {
        const toAccountType = options.toAccountType ?? 3
        if (toAccountType !== 2 && toAccountType !== 3) {
            throw new Error('toAccountType must be 2 (business) or 3 (creator)')
        }
        const data: Record<string, unknown> = {
            entry_point: options.entryPoint ?? 'setting',
            creator_destination_migration: options.creatorDestinationMigration ? 'true' : 'false',
            to_account_type: String(toAccountType),
            category_id: String(options.categoryId ?? '2347428775505624'),
            should_show_category: options.shouldShowCategory === false ? '0' : '1',
            should_show_public_contacts: options.shouldShowPublicContacts ? '1' : '0',
            ...(options.extraData ?? {})
        }
        await postWithDefaults(this.deps, 'business/account/convert_account/', data)
        return this.accountInfo()
    }

    public accountConvertToBusiness(
        options: Omit<ProfessionalConversionOptions, 'toAccountType'> = {}
    ): Promise<JsonRecord> {
        return this.accountConvertToProfessional({ ...options, toAccountType: 2 })
    }

    public accountConvertToCreator(
        options: Omit<ProfessionalConversionOptions, 'toAccountType'> = {}
    ): Promise<JsonRecord> {
        return this.accountConvertToProfessional({ ...options, toAccountType: 3 })
    }

    public accountSetPrivate(): Promise<boolean> {
        return this.setPrivate()
    }

    public accountSetPublic(): Promise<boolean> {
        return this.setPublic()
    }

    public accountSecurityInfo(): Promise<JsonRecord> {
        return this.securityInfo()
    }

    public accountSetBiography(biography: string): Promise<boolean> {
        return this.setBiography(biography)
    }

    public accountChangePicture(
        pathOrBytes: string | Uint8Array | ArrayBuffer | Buffer
    ): Promise<JsonRecord> {
        return this.changePicture(pathOrBytes)
    }

    public async sendPasswordReset(
        identifier: string,
        recaptchaChallengeField = ''
    ): Promise<JsonRecord> {
        const { generateToken } = await import('@utils/random.js')
        const csrftoken =
            (this.deps.session.cookies?.csrftoken as string | undefined) ?? generateToken(32)
        const body = new URLSearchParams({
            email_or_username: identifier,
            recaptcha_challenge_field: recaptchaChallengeField
        }).toString()
        const api = this.deps.api as AccountUploadApi
        const response = await api.context.fetchImpl(
            'https://www.instagram.com/accounts/account_recovery_send_ajax/',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'x-requested-with': 'XMLHttpRequest',
                    'x-csrftoken': csrftoken,
                    Referer: 'https://www.instagram.com/'
                },
                body
            }
        )
        const text = await response.text().catch(() => '')
        try {
            return JSON.parse(text) as JsonRecord
        } catch {
            return { status: response.ok ? 'ok' : 'fail', body: text }
        }
    }

    public resetPassword(username: string): Promise<JsonRecord> {
        return this.sendPasswordReset(username)
    }

    public send_password_reset(
        identifier: string,
        recaptchaChallengeField = ''
    ): Promise<JsonRecord> {
        return this.sendPasswordReset(identifier, recaptchaChallengeField)
    }
    public reset_password(username: string): Promise<JsonRecord> {
        return this.resetPassword(username)
    }
    public account_info(): Promise<JsonRecord> {
        return this.accountInfo()
    }
    public account_set_ai_info(enabled: boolean): Promise<JsonRecord> {
        return this.accountSetAiInfo(enabled)
    }
    public account_convert_to_professional(
        options: ProfessionalConversionOptions = {}
    ): Promise<JsonRecord> {
        return this.accountConvertToProfessional(options)
    }
    public account_convert_to_business(
        options: Omit<ProfessionalConversionOptions, 'toAccountType'> = {}
    ): Promise<JsonRecord> {
        return this.accountConvertToBusiness(options)
    }
    public account_convert_to_creator(
        options: Omit<ProfessionalConversionOptions, 'toAccountType'> = {}
    ): Promise<JsonRecord> {
        return this.accountConvertToCreator(options)
    }
    public account_edit(data: Record<string, unknown>): Promise<JsonRecord> {
        return this.accountEdit(data)
    }
    public change_password(oldPassword: string, newPassword: string): Promise<boolean> {
        return this.changePassword(oldPassword, newPassword)
    }
    public remove_bio_links(ids: ReadonlyArray<string | number>): Promise<JsonRecord> {
        return this.removeBioLinks(ids)
    }
    public set_external_url(url: string): Promise<JsonRecord> {
        return this.setExternalUrl(url)
    }
    public account_set_private(): Promise<boolean> {
        return this.accountSetPrivate()
    }
    public account_set_public(): Promise<boolean> {
        return this.accountSetPublic()
    }
    public account_security_info(): Promise<JsonRecord> {
        return this.accountSecurityInfo()
    }
    public account_set_biography(biography: string): Promise<boolean> {
        return this.accountSetBiography(biography)
    }
    public account_change_picture(
        pathOrBytes: string | Uint8Array | ArrayBuffer | Buffer
    ): Promise<JsonRecord> {
        return this.accountChangePicture(pathOrBytes)
    }
    public news_inbox_v1(markAsSeen = false): Promise<JsonRecord> {
        return this.newsInbox(markAsSeen)
    }
    public send_confirm_email(email: string): Promise<JsonRecord> {
        return this.sendConfirmEmail(email)
    }
    public confirm_email(email: string, code: string): Promise<JsonRecord> {
        return this.confirmEmail(email, code)
    }
    public send_confirm_phone_number(phone: string): Promise<JsonRecord> {
        return this.sendConfirmPhone(phone)
    }
    public confirm_phone_number(
        phone: string,
        code: string,
        hasSmsConsent = false
    ): Promise<JsonRecord> {
        return this.confirmPhone(phone, code, hasSmsConsent)
    }
}
