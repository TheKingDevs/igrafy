import { IGClient } from '@src/index.js'

const client = new IGClient({
    sessionStore: 'memory',
    realtime: { autoConnect: false }
})

async function main(): Promise<void> {
    // As checagens de cadastro não exigem login e não criam conta.
    const config = await client.signupFlow.getSignupConfig()
    console.log('Configuração de cadastro:', Object.keys(config).length, 'chaves')

    const username = process.env.IG_NEW_USERNAME
    if (username) {
        const disponivel = await client.signupFlow.checkUsername(username)
        console.log(
            'Username disponível:',
            disponivel.available ?? disponivel.status ?? 'ver resposta'
        )
    }

    const email = process.env.IG_NEW_EMAIL
    if (email) {
        const resultado = await client.signupFlow.checkEmail(email)
        console.log('Email:', resultado.valid ?? resultado.status ?? 'ver resposta')
    }

    const telefone = process.env.IG_NEW_PHONE
    if (telefone) {
        const resultado = await client.signupFlow.checkPhoneNumber(telefone)
        console.log('Telefone:', resultado.valid ?? resultado.status ?? 'ver resposta')
    }

    // Elegibilidade por idade: dia, mês e ano.
    const nascimento = process.env.IG_BIRTH_DATE
    if (nascimento) {
        const [ano, mes, dia] = nascimento.split('-').map(Number)
        if (!ano || !mes || !dia) {
            throw new Error('Use IG_BIRTH_DATE no formato AAAA-MM-DD')
        }
        const elegivel = await client.signupFlow.checkAgeEligibility(dia, mes, ano)
        console.log('Elegível:', elegivel.eligible ?? elegivel.status ?? 'ver resposta')
    }

    // O cadastro completo (CAA) fica fora deste exemplo de propósito:
    // ele cria uma conta real e exige consentimento explícito.
}

void main()
