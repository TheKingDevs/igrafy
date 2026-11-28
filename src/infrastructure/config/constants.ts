import type { DeviceSettings } from '../../domain/types/device.js'

/** Static Instagram private-API constants, ported from aiograpi/config.py. */
export const IG_API_CONSTANTS = Object.freeze({
    apiDomain: 'i.instagram.com',
    appId: '567067343352427',
    capabilities: '3brTv10=',
    defaultNavChain:
        '9MV:self_profile:2,ProfileMediaTabFragment:self_profile:3,9Xf:self_following:4',
    defaultDirectNavChain:
        '1qT:feed_timeline:1,1qT:feed_timeline:2,1qT:feed_timeline:3,7Az:direct_inbox:4,7Az:direct_inbox:5,5rG:direct_thread:7'
} as const)

export const IG_USER_AGENT_BASE =
    'Instagram {appVersion} Android ({androidVersion}/{androidRelease}; {dpi}; {resolution}; ' +
    '{manufacturer}; {model}; {device}; {cpu}; {locale}; {versionCode})'

export const IG_DEFAULT_DEVICE: Readonly<DeviceSettings> = Object.freeze({
    androidVersion: 34,
    androidRelease: '14',
    dpi: '480dpi',
    resolution: '1344x2992',
    manufacturer: 'Google/google',
    model: 'Pixel 8 Pro',
    device: 'husky',
    cpu: 'husky',
    appVersion: '449.0.0.52.84',
    versionCode: '1079242191',
    bloksVersioningId: '799db3e387d7a21a19c72918b8698b6cd28a1516ade363792c100ed45a0f9f0b'
})

export const IG_ANDROID_REGION_HINT =
    '01f7bae7d8b131877d8e0ae1493252280d72f6d0d554447cb1dc9049b6b2c507c08605b7'
export const IG_ANDROID_SHBID =
    '01f778d9c9f7546cf3722578fbf9b85143cd6e5132723e5c93f40f55ca0459c8ef8a0d9f'
export const IG_ANDROID_SHBTS =
    '01f7ace11925d0388080078d0282b75b8059844855da27e23c90a362270fddfb3fae7e28'

export const IG_REALTIME_CONSTANTS = Object.freeze({
    host: 'edge-mqtt.facebook.com',
    appId: 567067343352427,
    subscribeTopics: [88, 135, 149, 150, 133, 146],
    keepAliveSeconds: 20
} as const)

export const IG_FBNS_CONSTANTS = Object.freeze({
    host: 'mqtt-mini.facebook.com',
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
