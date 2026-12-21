import type { DeviceSettings } from '@domain/types/device.js'
import {
    FACEBOOK_MQTT_HOST,
    FACEBOOK_MQTT_MINI_HOST,
    INSTAGRAM_PRIVATE_HOST
} from '@shared/instagram-links.js'

/** Static Instagram private-API constants. */
export const IG_API_CONSTANTS = Object.freeze({
    apiDomain: INSTAGRAM_PRIVATE_HOST,
    appId: '567067343352427',
    publicWebAppId: '936619743392459',
    capabilities: '3brTv10=',
    defaultNavChain:
        '9MV:self_profile:2,ProfileMediaTabFragment:self_profile:3,9Xf:self_following:4',
    defaultDirectNavChain:
        '1qT:feed_timeline:1,1qT:feed_timeline:2,1qT:feed_timeline:3,7Az:direct_inbox:4,7Az:direct_inbox:5,5rG:direct_thread:7'
} as const)

export const IG_USER_AGENT_BASE =
    'Instagram {appVersion} Android ({androidVersion}/{androidRelease}; {dpi}; {resolution}; ' +
    '{manufacturer}; {model}; {device}; {cpu}; {locale}; {versionCode})'

export const IG_SOFTWARE_TEMPLATE =
    '{model}-user+{android_release}+OPR1.170623.032+V10.2.3.0.OAGMIXM+release-keys'

export const IG_DEVICE_SETTINGS = Object.freeze({
    androidVersion: 34,
    androidRelease: '14',
    dpi: '480dpi',
    resolution: '1344x2992',
    manufacturer: 'Google/google',
    device: 'husky',
    model: 'Pixel 8 Pro',
    cpu: 'husky'
} as const)

export const IG_DEFAULT_APP_VERSION = '459.1.0.56.68'

export const IG_APP_SETTINGS = Object.freeze({
    // Perfil corrente (publicado em 2026-12-17). O versionCode é o código
    // longo que o app anuncia no user agent (capturas reais de
    // 2026-12-18/21: `...; 1141578544)`), NÃO o número de build do pacote
    // dividido por arquitetura (386514807 no arm64): com o código do
    // pacote, o servidor lê o cliente como versão antiga e rejeita o
    // login como desatualizado mesmo com o appVersion corrente. O
    // bloksVersioningId não é derivável de fonte pública confiável e foi
    // mantido do perfil anterior em vez de inventado: se o servidor passar a
    // exigir o id desta versão, as telas Bloks são o primeiro lugar a olhar
    // e o valor correto deve vir de uma captura real do app.
    '459.1.0.56.68': {
        appVersion: '459.1.0.56.68',
        versionCode: '1141578544',
        bloksVersioningId: '799db3e387d7a21a19c72918b8698b6cd28a1516ade363792c100ed45a0f9f0b'
    },
    '449.0.0.52.84': {
        appVersion: '449.0.0.52.84',
        versionCode: '1079242191',
        bloksVersioningId: '799db3e387d7a21a19c72918b8698b6cd28a1516ade363792c100ed45a0f9f0b'
    },
    '448.0.0.0.20': {
        appVersion: '448.0.0.0.20',
        versionCode: '1065560286',
        bloksVersioningId: '0bc46a03e177bfc9bc8d611918815acf248fa9c77754d807d6a5951dc9ce9432'
    },
    '446.0.0.49.77': {
        appVersion: '446.0.0.49.77',
        versionCode: '385211303',
        bloksVersioningId: '935a519904e9017324cdedb64a283a3c2c1a3d5b0bbc698b451f5aef72cc11df'
    },
    '428.0.0.47.67': {
        appVersion: '428.0.0.47.67',
        versionCode: '961145276',
        bloksVersioningId: '7189b949425f9bf80ea8bd880cf5a3080b292d9b1c4b38a18d112f7c4b71e7a8'
    },
    '364.0.0.35.86': {
        appVersion: '364.0.0.35.86',
        versionCode: '374010953',
        bloksVersioningId: '8ccf54aad76788a6ca03ddfc33afcdcf692f2f5a3ba814ea73d5facba7fa2c2d'
    },
    '385.0.0.47.74': {
        appVersion: '385.0.0.47.74',
        versionCode: '378906843',
        bloksVersioningId: 'a8973d49a9cc6a6f65a4997c10216ce2a06f65a517010e64885e92029bb19221'
    }
} as const)

export const IG_LOGIN_EXPERIMENTS = [
    'ig_android_reg_nux_headers_cleanup_universe',
    'ig_android_device_detection_info_upload',
    'ig_android_nux_add_email_device',
    'ig_android_gmail_oauth_in_reg',
    'ig_android_device_info_foreground_reporting',
    'ig_android_device_verification_fb_signup',
    'ig_android_direct_main_tab_universe_v2',
    'ig_android_passwordless_account_password_creation_universe',
    'ig_android_direct_add_direct_to_android_native_photo_share_sheet',
    'ig_growth_android_profile_pic_prefill_with_fb_pic_2',
    'ig_account_identity_logged_out_signals_global_holdout_universe',
    'ig_android_quickcapture_keep_screen_on',
    'ig_android_device_based_country_verification',
    'ig_android_login_identifier_fuzzy_match',
    'ig_android_reg_modularization_universe',
    'ig_android_security_intent_switchoff',
    'ig_android_device_verification_separate_endpoint',
    'ig_android_suma_landing_page',
    'ig_android_sim_info_upload',
    'ig_android_smartlock_hints_universe',
    'ig_android_fb_account_linking_sampling_freq_universe',
    'ig_android_retry_create_account_universe',
    'ig_android_caption_typeahead_fix_on_o_universe'
] as const

export const IG_SUPPORTED_CAPABILITIES = Object.freeze([
    {
        name: 'SUPPORTED_SDK_VERSIONS',
        value:
            '119.0,120.0,121.0,122.0,123.0,124.0,125.0,126.0,127.0,128.0,129.0,130.0,' +
            '131.0,132.0,133.0,134.0,135.0,136.0,137.0,138.0,139.0,140.0,141.0,142.0'
    },
    { name: 'FACE_TRACKER_VERSION', value: '14' },
    { name: 'COMPRESSION', value: 'ETC2_COMPRESSION' },
    { name: 'gyroscope', value: 'gyroscope_enabled' }
] as const)

export const IG_DEFAULT_TIMEZONE_OFFSET = -14400

export const IG_DEFAULT_DEVICE: Readonly<DeviceSettings> = Object.freeze({
    ...IG_DEVICE_SETTINGS,
    appVersion: IG_DEFAULT_APP_VERSION,
    versionCode: IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION].versionCode,
    bloksVersioningId: IG_APP_SETTINGS[IG_DEFAULT_APP_VERSION].bloksVersioningId
})

export const IG_ANDROID_REGION_HINT =
    '01f7bae7d8b131877d8e0ae1493252280d72f6d0d554447cb1dc9049b6b2c507c08605b7'
export const IG_ANDROID_SHBID =
    '01f778d9c9f7546cf3722578fbf9b85143cd6e5132723e5c93f40f55ca0459c8ef8a0d9f'
export const IG_ANDROID_SHBTS =
    '01f7ace11925d0388080078d0282b75b8059844855da27e23c90a362270fddfb3fae7e28'

export const IG_REALTIME_CONSTANTS = Object.freeze({
    host: FACEBOOK_MQTT_HOST,
    appId: 567067343352427,
    subscribeTopics: [88, 135, 149, 150, 133, 146],
    keepAliveSeconds: 20
} as const)

export const IG_FBNS_CONSTANTS = Object.freeze({
    host: FACEBOOK_MQTT_MINI_HOST,
    appId: 567310203415052,
    packageName: 'com.instagram.android',
    subscribeTopics: [76, 80, 231],
    keepAliveSeconds: 60
} as const)

export const buildUserAgent = (device: DeviceSettings, locale = 'en_US'): string =>
    IG_USER_AGENT_BASE.replace('{appVersion}', device.appVersion)
        .replace('{androidVersion}', String(device.androidVersion))
        .replace('{androidRelease}', device.androidRelease)
        .replace('{dpi}', device.dpi)
        .replace('{resolution}', device.resolution)
        .replace('{manufacturer}', device.manufacturer)
        .replace('{model}', device.model)
        .replace('{device}', device.device)
        .replace('{cpu}', device.cpu)
        .replace('{locale}', locale)
        .replace('{versionCode}', device.versionCode)

export const buildSoftware = (device: DeviceSettings): string =>
    IG_SOFTWARE_TEMPLATE.replace('{model}', device.model).replace(
        '{android_release}',
        device.androidRelease
    )

/** Resolve a known app version to its version code and Bloks id. */
export const resolveAppSettings = (appVersion: string): DeviceSettings => {
    const known = IG_APP_SETTINGS[appVersion as keyof typeof IG_APP_SETTINGS]
    return {
        ...IG_DEFAULT_DEVICE,
        ...(known ?? { versionCode: '', bloksVersioningId: '' }),
        appVersion
    }
}

/** Semantic comparison against the default app version. */
export const isCurrentOrNewerAppVersion = (version: string): boolean => {
    const parts = (value: string): number[] =>
        value.split('.').map((part) => {
            const parsed = Number.parseInt(part, 10)
            return Number.isFinite(parsed) ? parsed : 0
        })
    const current = parts(version)
    const reference = parts(IG_DEFAULT_APP_VERSION)
    for (let index = 0; index < Math.max(current.length, reference.length); index += 1) {
        const left = current[index] ?? 0
        const right = reference[index] ?? 0
        if (left > right) return true
        if (left < right) return false
    }
    return true
}
