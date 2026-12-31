// Only static deployments use a service worker. Never cache an API response,
// account screen or user-created file. Build the list from the editor bundle.
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
const out = 'pages-dist'
cpSync('static', out, { recursive: true })
const entry = join(out, 'index.html')
// Optional markup for one deployment, such as an analytics tag. Unset adds nothing.
const extra = process.env.OLLA_PAGES_HEAD?.trim()
writeFileSync(
  entry,
  readFileSync(entry, 'utf8').replace(
    '</head>',
    () => `
    <link rel="manifest" href="./manifest.webmanifest">
    <link rel="apple-touch-icon" href="./olla-192.png">
${extra ? '    ' + extra + '\n' : ''}  </head>`,
  ),
)

const files = [
  'index.html',
  'olla.svg',
  ...readdirSync('static'),
  ...readdirSync(join(out, 'assets'))
    .filter((path) => /\.(css|js|woff2)$/.test(path))
    .map((path) => 'assets/' + path),
].sort()
const worker = readFileSync('scripts/pages-worker.js', 'utf8')
const hash = createHash('sha256').update(worker)
for (const file of files) hash.update(file).update(readFileSync(join(out, file)))
const config = { files, version: hash.digest('hex').slice(0, 24) }
writeFileSync(join(out, 'sw.js'), 'const release = ' + JSON.stringify(config) + '\n' + worker)
