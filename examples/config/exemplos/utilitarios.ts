import {
    buildUserAgent,
    decodeShortcode,
    encodeShortcode,
    IG_DEFAULT_DEVICE,
    parseRetryAfterMs,
    redactUrl,
    safeMerge
} from '../../../src/index.js'

function main(): void {
    console.log('User agent:', buildUserAgent(IG_DEFAULT_DEVICE, 'pt_BR'))
    const shortcode = encodeShortcode('123456789')
    console.log('Shortcode:', shortcode, decodeShortcode(shortcode).toString())
    console.log('Retry-After:', parseRetryAfterMs('2'))
    console.log('URL para log:', redactUrl('https://user:secret@example.com/a?token=abc'))

    const merged = safeMerge({ safe: 1 }, JSON.parse('{"__proto__":{"polluted":true},"ok":2}'))
    console.log('Merge seguro:', Object.keys(merged).join(','))
}

main()
