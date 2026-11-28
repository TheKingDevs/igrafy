const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 20 || (major === 20 && minor < 9)) {
    console.error(`zapigram requires Node >= 20.9.0, found ${process.versions.node}`)
    process.exit(1)
}
