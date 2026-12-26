// Ship license texts with both the static bundle and the embedded application.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
const read = (path) => readFileSync(path, 'utf8')
const notices = [read('LICENSE')]
function include(name, version, license, dir) {
  const files = readdirSync(dir)
    .filter((n) => /^(licen[cs]e|notice)([.\-_].+)?$/i.test(n))
    .sort()
  const text = files.map((n) => read(join(dir, n))).join('\n')
  notices.push(name + ' ' + version + ' · ' + license + '\n\n' + text)
}
for (const [dir, pkg] of Object.entries(JSON.parse(read('package-lock.json')).packages)) {
  if (dir && !pkg.dev) include(dir.split('node_modules/').pop(), pkg.version, pkg.license, dir)
}
if (process.argv.includes('--native')) {
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    }),
  )
  for (const pkg of metadata.packages) {
    if (pkg.source) include(pkg.name, pkg.version, pkg.license, dirname(pkg.manifest_path))
  }
}
writeFileSync(
  process.argv.includes('--native') ? 'dist/third-party.txt' : 'pages-dist/third-party.txt',
  notices.join('\n\n----------------------------------------\n\n'),
)
