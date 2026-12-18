const assert = require('node:assert/strict')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

async function main() {
    const commonJs = require(join(__dirname, '..', 'dist', 'index.js'))
    assert.equal(typeof commonJs.IGClient, 'function', 'CommonJS build must export IGClient')

    const esmUrl = pathToFileURL(join(__dirname, '..', 'dist', 'esm', 'index.js')).href
    const esm = await import(esmUrl)
    assert.equal(typeof esm.IGClient, 'function', 'ESM build must export IGClient')
}

main().catch((error) => {
    console.error(error)
    process.exitCode = 1
})
