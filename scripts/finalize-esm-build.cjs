const { writeFileSync, existsSync } = require('node:fs')
const { join } = require('node:path')

if (existsSync('dist/esm')) {
    writeFileSync(
        join('dist', 'esm', 'package.json'),
        `${JSON.stringify({ type: 'module' }, null, 2)}\n`
    )
}
