import {
    ChallengeChoice,
    DEFAULT_APP_VERSION,
    IGClient,
    NoteAudience,
    ReferenceClient,
    ReferenceExtras,
    shareCodeFromUrl
} from '../../../src/index.js'

// Reference-style names stay available while typed coordinators remain preferred.
async function main(): Promise<void> {
    const sessionId = process.env.IG_SESSION_ID
    const username = process.env.IG_TARGET_USER
    if (!sessionId || !username) {
        throw new Error('Defina IG_SESSION_ID e IG_TARGET_USER antes de executar este exemplo')
    }

    const client = new IGClient({
        sessionStore: 'memory',
        realtime: { autoConnect: false }
    })
    const ref = new ReferenceClient(client)
    const extras = new ReferenceExtras(client)

    await client.loginBySessionId(sessionId)

    // Constants and enum-like values are exported without runtime enum declarations.
    console.log('Versão padrão da referência:', DEFAULT_APP_VERSION)
    console.log('Canal de challenge:', ChallengeChoice.EMAIL)
    console.log('Público da nota:', NoteAudience.MUTUAL_FOLLOWERS)
    console.log(
        'Código do link:',
        shareCodeFromUrl(`https://www.instagram.com/reel/${process.env.IG_REEL_CODE ?? ''}/`)
    )

    // The facade delegates to the same coordinators exposed by IGClient.
    const profile = await ref.userInfoByUsername(username)
    console.log('Perfil:', profile)

    // Extra helpers cover reference-only utilities.
    console.log('Token de mutação:', extras.generateMutationToken())
}

void main()
