/** Historical parity artifact generated from the Python reference tree. */
/**
 * Public constants from the reference modules. A few message constants are
 * exported by the handwritten parity modules instead and are intentionally
 * skipped here to avoid duplicate root exports.
 */

/** Source: mixins/user.py. */
export const ADDRESS_BOOK_DEFAULT_INCLUDE = ['extra_display_name', 'thumbnails']

/** Source: mixins/account.py. */
export const AIGM_UPDATE_ACCOUNT_LABEL_VISIBILITY_CLIENT_DOC_ID = '85502578717429613610069073956'

/** Source: config.py. */
export const API_DOMAIN = 'i.instagram.com'

/** Source: secondary.py. */
export const APPS = {
    entry: 'com.bloks.www.bloks.caa.reg.spc_create_profile.async',
    username: 'com.bloks.www.bloks.caa.reg.username.async',
    optin: 'com.bloks.www.bloks.caa.reg.ac_optin.async',
    create: 'com.bloks.www.bloks.caa.reg.create.account.async'
}

/** Source: config.py. */
export const DEFAULT_APP_VERSION = '449.0.0.52.84'

/** Source: config.py. */
export const APP_SETTINGS = {
    DEFAULT_APP_VERSION: {
        app_version: DEFAULT_APP_VERSION,
        version_code: '1079242191',
        bloks_versioning_id: '799db3e387d7a21a19c72918b8698b6cd28a1516ade363792c100ed45a0f9f0b'
    },
    '448.0.0.0.20': {
        app_version: '448.0.0.0.20',
        version_code: '1065560286',
        bloks_versioning_id: '0bc46a03e177bfc9bc8d611918815acf248fa9c77754d807d6a5951dc9ce9432'
    },
    '446.0.0.49.77': {
        app_version: '446.0.0.49.77',
        version_code: '385211303',
        bloks_versioning_id: '935a519904e9017324cdedb64a283a3c2c1a3d5b0bbc698b451f5aef72cc11df'
    },
    '428.0.0.47.67': {
        app_version: '428.0.0.47.67',
        version_code: '961145276',
        bloks_versioning_id: '7189b949425f9bf80ea8bd880cf5a3080b292d9b1c4b38a18d112f7c4b71e7a8'
    },
    '364.0.0.35.86': {
        app_version: '364.0.0.35.86',
        version_code: '374010953',
        bloks_versioning_id: '8ccf54aad76788a6ca03ddfc33afcdcf692f2f5a3ba814ea73d5facba7fa2c2d'
    },
    '385.0.0.47.74': {
        app_version: '385.0.0.47.74',
        version_code: '378906843',
        bloks_versioning_id: 'a8973d49a9cc6a6f65a4997c10216ce2a06f65a517010e64885e92029bb19221'
    }
}

/** Source: mixins/bloks.py. */
export const AP_2SV_CODE_ENTRY = 'com.bloks.www.ap.two_step_verification.code_entry'

/** Source: mixins/bloks.py. */
export const AP_2SV_CODE_ENTRY_ASYNC = 'com.bloks.www.ap.two_step_verification.code_entry_async'

/** Source: mixins/bloks.py. */
export const AP_2SV_ENTRYPOINT = 'com.bloks.www.ap.two_step_verification.entrypoint_async'

/** Source: mixins/attestation.py. */
export const ATTESTATION_KEYSTORE_ERROR = -1013

/** Source: realtime/mqttot.py. */
export const BINARY = 8

/** Source: mixins/challenge.py. */
export const BLOKS_REDIRECT_ACTION = 'com.bloks.www.ig.challenge.redirect.async'

/** Source: realtime/mqttot.py. */
export const BOOLEAN = 161

/** Source: mixins/direct.py. */
export type BOX = ['general', 'primary']
export const BOX = [['general', 'primary']] as const

/** Source: mixins/direct.py. */
export const BOXES = ['general', 'primary']

/** Source: realtime/mqttot.py. */
export const BYTE = 3

/** Source: mixins/bloks.py. */
export const CAA_API_DOMAIN = 'b.i.instagram.com'

/** Source: mixins/signup.py. */
export const CAA_REG_CONTACTPOINT_APPS = [
    'com.bloks.www.bloks.caa.reg.contactpoint_phone',
    'com.bloks.www.bloks.caa.reg.contactpoint_email',
    'com.bloks.www.bloks.caa.reg.transition'
]

/** Source: mixins/signup.py. */
export const CAA_REG_CONTACTPOINT_DOC_ID = '253360298312778871684788706414'

/** Source: mixins/signup.py. */
export const CAA_REG_FLOW_INFO = { flow_name: 'new_to_family_ig_default', flow_type: 'ntf' }

/** Source: mixins/signup.py. */
export const CAA_REG_GENERIC_REJECTION_RE = new RegExp(
    "(?:We(?:'|\\\\'|’)re|We are) sorry, but something went wrong\\. Please try again\\."
)

/** Source: mixins/signup.py. */
export const CAA_REG_GRAPHQL_DOC_ID = '356548512614739681018024088968'

/** Source: mixins/signup.py. */
export const CAA_REG_LAYERED_HOMEPAGE_EXPERIMENT_GROUP = 'Deploy: Not in Experiment'

/** Source: mixins/signup.py. */
export const CAA_REG_OFFLINE_EXPERIMENT_GROUP = 'caa_iteration_v3_perf_ig_4'

/** Source: mixins/signup.py. */
export const CAA_REG_REJECTION_MESSAGE_KEYWORDS = [
    'sorry',
    'went wrong',
    'try again',
    'not eligible',
    'unavailable',
    'too many',
    'invalid',
    'error',
    'problem'
]

/** Source: mixins/signup.py. */
export const CAA_REG_VM_TOKEN_RE = new RegExp('\\(|\\)|"(?:\\\\.|[^"\\\\])*"|[^\\s()]+')

/** Source: mixins/signup.py. */
export const CHOICE_EMAIL = 1

/** Source: mixins/clip.py. */
export const CLIP_FB_STORY_CROSSPOSTING_SURFACE = {
    source_surface: 'STORY',
    destination_app: 'FB',
    destination_surface: 'STORY'
}

/** Source: mixins/clip.py. */
export const CLIP_FB_FEED_CROSSPOSTING_SURFACE = {
    source_surface: 'FEED',
    destination_app: 'FB',
    destination_surface: 'FEED'
}

/** Source: mixins/clip.py. */
export const CLIP_FB_REELS_CROSSPOSTING_SURFACE = {
    source_surface: 'REELS',
    destination_app: 'FB',
    destination_surface: 'REELS'
}

/** Source: mixins/clip.py. */
export const CLIP_FB_CROSSPOSTING_SURFACES = [
    CLIP_FB_STORY_CROSSPOSTING_SURFACE,
    CLIP_FB_FEED_CROSSPOSTING_SURFACE,
    CLIP_FB_REELS_CROSSPOSTING_SURFACE
]

/** Source: mixins/clip.py. */
export const CLIP_FB_CROSSPOSTING_SURFACE_FALLBACKS = [
    [CLIP_FB_REELS_CROSSPOSTING_SURFACE],
    [
        CLIP_FB_REELS_CROSSPOSTING_SURFACE,
        CLIP_FB_STORY_CROSSPOSTING_SURFACE,
        CLIP_FB_FEED_CROSSPOSTING_SURFACE
    ]
]

/** Source: mixins/clip.py. */
export const CLIP_FB_CROSSPOSTING_UNIFIED_CONFIG_CLIENT_DOC_ID = '216179630714134719310007237117'

/** Source: mixins/clip.py. */
export const CLIP_FB_CROSSPOSTING_UNIFIED_CONFIG_FRIENDLY_NAME = 'CrosspostingUnifiedConfigsQuery'

/** Source: mixins/clip.py. */
export const CLIP_FB_CROSSPOSTING_UNIFIED_CONFIG_ROOT_FIELD =
    'xcxp_unified_crossposting_configs_root'

/** Source: mixins/note.py. */
export const CLOSE_FRIENDS = 1

/** Source: utils/upload.py. */
export const COAUTHOR_EXTRA_DATA_KEYS = ['invite_coauthor_user_ids', 'invite_coauthor_user_id']

/** Source: mixins/note.py. */
export const CREATE_INBOX_TRAY_ITEM_CLIENT_DOC_ID = '3510400299951610199199089856'

/** Source: mixins/note.py. */
export const CREATE_INBOX_TRAY_ITEM_FRIENDLY_NAME = 'CreateInboxTrayItemRequest'

/** Source: mixins/insights.py. */
export type DATA_ORDERING = [
    'REACH_COUNT',
    'LIKE_COUNT',
    'FOLLOW',
    'SHARE_COUNT',
    'BIO_LINK_CLICK',
    'COMMENT_COUNT',
    'IMPRESSION_COUNT',
    'PROFILE_VIEW',
    'VIDEO_VIEW_COUNT',
    'SAVE_COUNT'
]
export const DATA_ORDERING = [
    [
        'REACH_COUNT',
        'LIKE_COUNT',
        'FOLLOW',
        'SHARE_COUNT',
        'BIO_LINK_CLICK',
        'COMMENT_COUNT',
        'IMPRESSION_COUNT',
        'PROFILE_VIEW',
        'VIDEO_VIEW_COUNT',
        'SAVE_COUNT'
    ]
] as const

/** Source: mixins/insights.py. */
export const DATA_ORDERS = [
    'REACH_COUNT',
    'LIKE_COUNT',
    'FOLLOW',
    'SHARE_COUNT',
    'BIO_LINK_CLICK',
    'COMMENT_COUNT',
    'IMPRESSION_COUNT',
    'PROFILE_VIEW',
    'VIDEO_VIEW_COUNT',
    'SAVE_COUNT'
]

/** Source: __init__.py. */
export const DEFAULT_LOGGER = { name: 'reference implementation' }

/** Source: utils/logging.py. */
export const DEFAULT_LOG_TEXT_LIMIT = 512

/** Source: httpx_ext.py. */
export const DEFAULT_TIMEOUT = 45

/** Source: config.py. */
export const DEVICE_SETTINGS = {
    android_version: 34,
    android_release: '14',
    dpi: '480dpi',
    resolution: '1344x2992',
    manufacturer: 'Google/google',
    device: 'husky',
    model: 'Pixel 8 Pro',
    cpu: 'husky'
}

/** Source: secondary.py. */
export const DOC_ID = '356548512611906258864738750706'

/** Source: mixins/challenge.py. */
export const EMAIL = 1

/** Source: utils/ids.py. */
export const ENCODING_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Source: realtime/fbns.py. */
export const EXP_LOGGING = '231'

/** Source: realtime/mqttot.py. */
export const FALSE = 2

/** Source: realtime/fbns.py. */
export const FBNS_HOST = 'mqtt-mini.facebook.com'

/** Source: realtime/fbns.py. */
export const FBNS_PACKAGE_NAME = 'com.instagram.android'

/** Source: realtime/fbns.py. */
export const FBNS_SUBSCRIBE_TOPICS = [76, 80, 231]

/** Source: mixins/crossposting.py. */
export const FB_CONNECTED_SERVICES_CLIENT_DOC_ID = '21631519911413744205623093060'

/** Source: mixins/crossposting.py. */
export const FB_CONNECTED_SERVICES_FRIENDLY_NAME = 'FxIgConnectedServicesInfoQuery'

/** Source: mixins/crossposting.py. */
export const FB_CONNECTED_SERVICES_ROOT_FIELD = 'fx_service_cache'

/** Source: mixins/crossposting.py. */
export const FB_STORY_CROSSPOSTING_SURFACE = {
    source_surface: 'STORY',
    destination_app: 'FB',
    destination_surface: 'STORY'
}

/** Source: mixins/crossposting.py. */
export const FB_FEED_CROSSPOSTING_SURFACE = {
    source_surface: 'FEED',
    destination_app: 'FB',
    destination_surface: 'FEED'
}

/** Source: mixins/crossposting.py. */
export const FB_REELS_CROSSPOSTING_SURFACE = {
    source_surface: 'REELS',
    destination_app: 'FB',
    destination_surface: 'REELS'
}

/** Source: mixins/crossposting.py. */
export const FB_CROSSPOSTING_SURFACES = [
    FB_STORY_CROSSPOSTING_SURFACE,
    FB_FEED_CROSSPOSTING_SURFACE,
    FB_REELS_CROSSPOSTING_SURFACE
]

/** Source: mixins/crossposting.py. */
export const FB_CROSSPOSTING_UNIFIED_CONFIG_CLIENT_DOC_ID = '216179630714134719310007237117'

/** Source: mixins/crossposting.py. */
export const FB_CROSSPOSTING_UNIFIED_CONFIG_FRIENDLY_NAME = 'CrosspostingUnifiedConfigsQuery'

/** Source: mixins/crossposting.py. */
export const FB_CROSSPOSTING_UNIFIED_CONFIG_ROOT_FIELD = 'xcxp_unified_crossposting_configs_root'

/** Source: secondary.py. */
export const FLOW = { flow_type: 'spc', flow_name: 'secondary_profile_creation_ig_default' }

/** Source: mixins/user.py. */
export type FOLLOWERS_ORDER = ['date_followed_latest', 'date_followed_earliest']
export const FOLLOWERS_ORDER = [['date_followed_latest', 'date_followed_earliest']] as const

/** Source: mixins/user.py. */
export const FOLLOWERS_ORDERS = ['date_followed_latest', 'date_followed_earliest']

/** Source: realtime/mqttot.py. */
export const FOREGROUND_STATE = '102'

/** Source: mixins/graphql.py. */
export const GQL_STUFF = {
    av: '17841464591314721',
    __d: 'www',
    __user: '0',
    __a: '1',
    __req: 'q',
    __hs: '19768.HYP:instagram_web_pkg.2.1..0.1',
    dpr: '2',
    __ccg: 'UNKNOWN',
    __rev: '1011444902',
    __s: 'x82a1q:agr3gd:4nh4nl',
    __hsi: '7335888108907652597',
    __dyn: '7xeUjG1mxu1syUbFp40NonwgU7SbzEdF8aUco2qwJxS0k24o0B-q1ew65xO0FE2awt81s8hwGwQwoEcE7O2l0Fwqo31w9O7U2cxe0EUjwGzEaE7622362W2K0zK5o4q3y1Sx-0iS2Sq2-azqwt8dUaob82cwMwrUdUbGwmk0KU6O1FwlE6PhA6bxy4VUKUnAwHw',
    __csr: 'g9cj5kxfs8lifTitQDqhdhalmDEAJaKBRJFdkAGHBkPy9HgCA-Artucm5bCBBGpyAoz-mLJpXJufKWGQ9hHhAhnKECuFUZ3Q8JkmmpeWyGAzkEj_CjyoZUgK-E8bwYzaxy00ktMGx20XU3gw4KAo3MChUjw3N80poolwiA1d7G2yu2ucxi1nwEw16OE1JsS043Etw63wkSEgg1Mu00yiU',
    __comet_req: '7',
    lsd: '6b2800R9u4biJOYjcdXFEI',
    __spin_r: '1011444902',
    __spin_b: 'trunk',
    __spin_t: '1708019550',
    fb_api_caller_class: 'RelayModern',
    fb_api_req_friendly_name: 'PolarisPostCommentsPaginationQuery',
    server_timestamps: 'true'
}

/** Source: mixins/graphql.py. */
export const GRAPHQL_API_URL = 'https://www.instagram.com/api/graphql'

/** Source: mixins/public.py. */
export const GRAPHQL_PUBLIC_API_URL = 'https://www.instagram.com/graphql/query/'

/** Source: mixins/public.py. */
export const GRAPHQL_PUBLIC_WEB_API_URL = 'https://www.instagram.com/api/graphql'

/** Source: realtime/fbns.py. */
export const IG_FBNS_APP_ID = 567310203415052

/** Source: mixins/media.py. */
export const IG_PROFILE_TIMELINE_DOC_ID = '56030350814417327502004290437'

/** Source: realtime/client.py. */
export const IG_REALTIME_APP_ID = 567067343352427

/** Source: mixins/note.py. */
export const INBOX_TRAY_CLIENT_DOC_ID = '26838444193647008103482058049'

/** Source: mixins/note.py. */
export const INBOX_TRAY_FRIENDLY_NAME = 'InboxTrayRequest'

/** Source: mixins/note.py. */
export const INBOX_TRAY_ROOT_FIELD = 'xdt_get_inbox_tray_items'

/** Source: mixins/user.py. */
export type INFO_FROM_MODULE = ['self_profile', 'feed_timeline', 'reel_feed_timeline']
export const INFO_FROM_MODULE = [['self_profile', 'feed_timeline', 'reel_feed_timeline']] as const

/** Source: mixins/user.py. */
export const INFO_FROM_MODULES = ['self_profile', 'feed_timeline', 'reel_feed_timeline']

/** Source: realtime/mqttot.py. */
export const INT_16 = 4

/** Source: realtime/mqttot.py. */
export const INT_32 = 5

/** Source: realtime/mqttot.py. */
export const INT_64 = 6

/** Source: realtime/mqttot.py. */
export const IRIS_SUB = '134'

/** Source: realtime/mqttot.py. */
export const IRIS_SUB_RESPONSE = '135'

/** Source: mixins/signup.py. */
export const LEGACY_SIGNUP_WARNING =
    "signup() uses Instagram's legacy account-create flow and should be treated as experimental. Modern Instagram signup often requires additional official-app device trust checks that reference implementation does not currently generate."

/** Source: realtime/mqttot.py. */
export const LIST = 9

/** Source: realtime/mqttot.py. */
export const LIST_BINARY = BINARY | 8 | LIST

/** Source: realtime/mqttot.py. */
export const LIST_INT_32 = INT_32 | 8 | LIST

/** Source: config.py. */
export const LOGIN_EXPERIMENTS =
    'ig_android_reg_nux_headers_cleanup_universe,ig_android_device_detection_info_upload,ig_android_nux_add_email_device,ig_android_gmail_oauth_in_reg,ig_android_device_info_foreground_reporting,ig_android_device_verification_fb_signup,ig_android_direct_main_tab_universe_v2,ig_android_passwordless_account_password_creation_universe,ig_android_direct_add_direct_to_android_native_photo_share_sheet,ig_growth_android_profile_pic_prefill_with_fb_pic_2,ig_account_identity_logged_out_signals_global_holdout_universe,ig_android_quickcapture_keep_screen_on,ig_android_device_based_country_verification,ig_android_login_identifier_fuzzy_match,ig_android_reg_modularization_universe,ig_android_security_intent_switchoff,ig_android_device_verification_separate_endpoint,ig_android_suma_landing_page,ig_android_sim_info_upload,ig_android_smartlock_hints_universe,ig_android_fb_account_linking_sampling_freq_universe,ig_android_retry_create_account_universe,ig_android_caption_typeahead_fix_on_o_universe'

/** Source: realtime/mqttot.py. */
export const MAP = 11

/** Source: realtime/mqttot.py. */
export const MAP_BINARY_BINARY = 136 | 8 | MAP

/** Source: mixins/user.py. */
export const MAX_USER_COUNT = 200

/** Source: mixins/comment.py. */
export const MEDIA_COMMENTS_DOC_ID = '6974885689225067'

/** Source: mixins/media.py. */
export const MEDIA_INFO_DOC_ID = '27830990013244856'

/** Source: realtime/fbns.py. */
export const MESSAGE = '76'

/** Source: realtime/mqttot.py. */
export const MESSAGE_SYNC = '146'

/** Source: mixins/track.py. */
export type MUSIC_PRODUCT = ['feed_post', 'music_in_feed', 'story_camera_clips_v2']
export const MUSIC_PRODUCT = [['feed_post', 'music_in_feed', 'story_camera_clips_v2']] as const

/** Source: mixins/notification.py. */
export type MUTE_ALL = ['cancel', '15_minutes', '1_hour', '2_hour', '4_hour', '8_hour']
export const MUTE_ALL = [['cancel', '15_minutes', '1_hour', '2_hour', '4_hour', '8_hour']] as const

/** Source: mixins/notification.py. */
export const MUTE_ALL_ITEMS = ['cancel', '15_minutes', '1_hour', '2_hour', '4_hour', '8_hour']

/** Source: mixins/note.py. */
export const MUTUAL_FOLLOWERS = 0

/** Source: utls_native.py. */
export const NATIVE_ABI = 1

/** Source: mixins/insights.py. */
export type POST_TYPE = ['ALL', 'CAROUSEL_V2', 'IMAGE', 'SHOPPING', 'VIDEO']
export const POST_TYPE = [['ALL', 'CAROUSEL_V2', 'IMAGE', 'SHOPPING', 'VIDEO']] as const

/** Source: mixins/insights.py. */
export const POST_TYPES = ['ALL', 'CAROUSEL_V2', 'IMAGE', 'SHOPPING', 'VIDEO']

/** Source: realtime/fbns.py. */
export const PP = '34'

/** Source: mixins/graphql.py. */
export const PRIVATE_GRAPHQL_QUERY_URL = 'https://i.instagram.com/graphql/query'

/** Source: mixins/graphql.py. */
export const PRIVATE_GRAPHQL_WWW_DOMAIN = 'b.i.instagram.com'

/** Source: mixins/public.py. */
export const PUBLIC_API_URL = 'https://www.instagram.com/'

/** Source: mixins/public.py. */
export const PUBLIC_WEB_APP_ID = '936619743392459'

/** Source: mixins/public.py. */
export const PUBLIC_WEB_ASBD_ID = '129477'

/** Source: realtime/mqttot.py. */
export const PUBSUB = '88'

/** Source: realtime/client.py. */
export const REALTIME_HOST = 'edge-mqtt.facebook.com'

/** Source: realtime/mqttot.py. */
export const REALTIME_SUB = '149'

/** Source: realtime/client.py. */
export const REALTIME_SUBSCRIBE_TOPICS = [88, 135, 149, 150, 133, 146]

/** Source: mixins/auth.py. */
export type REELS_TRAY_REASON = ['cold_start', 'pull_to_refresh']
export const REELS_TRAY_REASON = [['cold_start', 'pull_to_refresh']] as const

/** Source: realtime/mqttot.py. */
export const REGION_HINT = '150'

/** Source: realtime/fbns.py. */
export const REG_REQUEST = '79'

/** Source: realtime/fbns.py. */
export const REG_RESPONSE = '80'

/** Source: mixins/direct.py. */
export type SEARCH_MODE = ['raven', 'universal']
export const SEARCH_MODE = [['raven', 'universal']] as const

/** Source: mixins/direct.py. */
export const SEARCH_MODES = ['raven', 'universal']

/** Source: mixins/direct.py. */
export type SELECTED_FILTER = ['flagged', 'unread']
export const SELECTED_FILTER = [['flagged', 'unread']] as const

/** Source: mixins/direct.py. */
export const SELECTED_FILTERS = ['flagged', 'unread']

/** Source: mixins/direct.py. */
export type SEND_ATTRIBUTE = ['message_button', 'inbox_search', 'inbox']
export const SEND_ATTRIBUTE = [['message_button', 'inbox_search', 'inbox']] as const

/** Source: mixins/direct.py. */
export const SEND_ATTRIBUTES = ['message_button', 'inbox_search', 'inbox']

/** Source: mixins/direct.py. */
export const SEND_ATTRIBUTES_MEDIA = [
    'feed_timeline',
    'feed_contextual_chain',
    'feed_short_url',
    'feed_contextual_self_profile',
    'feed_contextual_profile'
]

/** Source: mixins/direct.py. */
export type SEND_ATTRIBUTE_MEDIA = [
    'feed_timeline',
    'feed_contextual_chain',
    'feed_short_url',
    'feed_contextual_self_profile',
    'feed_contextual_profile'
]
export const SEND_ATTRIBUTE_MEDIA = [
    [
        'feed_timeline',
        'feed_contextual_chain',
        'feed_short_url',
        'feed_contextual_self_profile',
        'feed_contextual_profile'
    ]
] as const

/** Source: realtime/mqttot.py. */
export const SEND_MESSAGE = '132'

/** Source: realtime/mqttot.py. */
export const SEND_MESSAGE_RESPONSE = '133'

/** Source: mixins/notification.py. */
export type SETTING_VALUE = ['off', 'following_only', 'everyone']
export const SETTING_VALUE = [['off', 'following_only', 'everyone']] as const

/** Source: mixins/notification.py. */
export const SETTING_VALUE_ITEMS = ['off', 'following_only', 'everyone']

/** Source: mixins/challenge.py. */
export const SMS = 0

/** Source: config.py. */
export const SOFTWARE =
    '{model}-user+{android_release}+OPR1.170623.032+V10.2.3.0.OAGMIXM+release-keys'

/** Source: realtime/mqttot.py. */
export const STOP = 0

/** Source: realtime/mqttot.py. */
export const STRUCT = 12

/** Source: config.py. */
export const SUPPORTED_CAPABILITIES = [
    {
        value: '119.0,120.0,121.0,122.0,123.0,124.0,125.0,126.0,127.0,128.0,129.0,130.0,131.0,132.0,133.0,134.0,135.0,136.0,137.0,138.0,139.0,140.0,141.0,142.0',
        name: 'SUPPORTED_SDK_VERSIONS'
    },
    { value: '14', name: 'FACE_TRACKER_VERSION' },
    { value: 'ETC2_COMPRESSION', name: 'COMPRESSION' },
    { value: 'gyroscope_enabled', name: 'gyroscope' }
]

/** Source: utils/iterators.py. */
export type T = unknown

/** Source: mixins/crossposting.py. */
export const THREADS_LINKED_PROFILE_CLIENT_DOC_ID = '1294688273527445410149299611'

/** Source: mixins/crossposting.py. */
export const THREADS_LINKED_PROFILE_FRIENDLY_NAME = 'LinkedBarcelonaProfileQuery'

/** Source: mixins/crossposting.py. */
export const THREADS_LINKED_PROFILE_ROOT_FIELD = 'xcxp_fetch_linked_threads_profile'

/** Source: mixins/auth.py. */
export type TIMELINE_FEED_REASON = [
    'cold_start_fetch',
    'warm_start_fetch',
    'pagination',
    'pull_to_refresh',
    'auto_refresh'
]
export const TIMELINE_FEED_REASON = [
    ['cold_start_fetch', 'warm_start_fetch', 'pagination', 'pull_to_refresh', 'auto_refresh']
] as const

/** Source: mixins/insights.py. */
export type TIME_FRAME = [
    'ONE_WEEK',
    'ONE_MONTH',
    'THREE_MONTHS',
    'SIX_MONTHS',
    'ONE_YEAR',
    'TWO_YEARS'
]
export const TIME_FRAME = [
    ['ONE_WEEK', 'ONE_MONTH', 'THREE_MONTHS', 'SIX_MONTHS', 'ONE_YEAR', 'TWO_YEARS']
] as const

/** Source: mixins/insights.py. */
export const TIME_FRAMES = [
    'ONE_WEEK',
    'ONE_MONTH',
    'THREE_MONTHS',
    'SIX_MONTHS',
    'ONE_YEAR',
    'TWO_YEARS'
]

/** Source: realtime/mqttot.py. */
export const TRUE = 1

/** Source: mixins/attestation.py. */
export const USDID_REFRESH_MARGIN = 300

/** Source: mixins/attestation.py. */
export const USDID_REGISTRATION_CLIENT_DOC_ID = '124930351917786857261002920888'

/** Source: mixins/attestation.py. */
export const USDID_TOKEN_TTL = 3600

/** Source: config.py. */
export const USER_AGENT_BASE =
    'Instagram {app_version} Android ({android_version}/{android_release}; {dpi}; {resolution}; {manufacturer}; {model}; {device}; {cpu}; {locale}; {version_code})'

/** Source: mixins/user.py. */
export const USER_INFO_BY_USERNAME_V2_DOC_ID = '26347858941511777'

/** Source: mixins/user.py. */
export const USER_WEB_PROFILE_DOC_ID = '28036671149327607'

/** Source: mixins/user.py. */
export const USER_INFO_V2_DOC_ID = USER_WEB_PROFILE_DOC_ID

/** Source: mixins/user.py. */
export type USER_REPORT_REASON = 'spam'
export const USER_REPORT_REASON = ['spam'] as const

/** Source: mixins/user.py. */
export const USER_REPORT_REASONS = {
    spam: ['ig_report_account', 'ig_its_inappropriate', 'ig_spam_v3']
}

/** Source: image_util.py. */
export const VIDEO_EXTRA_MESSAGE = `prepare_video() requires MoviePy 2.2.1 and ffmpeg. ${'MOVIEPY_2_FFMPEG_MESSAGE'}`

/** Source: mixins/challenge.py. */
export const WAIT_SECONDS = 5
