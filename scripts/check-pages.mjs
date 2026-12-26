// Mount the static bundle below a project path as on GitHub Pages. It must
// remain usable with no Rust server and no requests outside that path.
import { preview } from 'vite'
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const server = await preview({
  configFile: false,
  base: '/olla/',
  build: { outDir: 'pages-dist' },
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({ channel: process.env.OLLA_CHROME })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/olla/'
  const temporary = process.env.OLLA_PAGES_STORAGE === 'temporary'
  const savedName = temporary ? /^Saved in this tab/ : /^Saved in this browser/
  const failures = []
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith(base)) failures.push(r.url())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) failures.push(r.url())
  })
  await page.goto(base)
  await page.waitForFunction(() => navigator.serviceWorker?.controller, undefined, { timeout: 12000 })
  const files = await page.evaluate(async () => {
    const keys = await caches.keys()
    const resources = await Promise.all(keys.map(async (key) => (await caches.open(key)).keys()))
    return resources.flat().map((entry) => entry.url)
  })
  assert.ok(files.some((url) => url === base + 'index.html'))
  assert.ok(files.some((url) => url === base + 'manifest.webmanifest'))
  for (const file of files) {
    assert.ok(file.startsWith(base))
    assert.match(
      file.slice(base.length),
      /^(assets\/[\w.-]+\.(css|js|woff2)|index\.html|manifest\.webmanifest|olla\.svg|olla-(192|512)\.png)$/,
    )
  }
  const tab = (name) => page.getByRole('tab', { name })
  await tab('Notes').click()
  await page.locator('.notes-title').fill('Saved on this device')
  await page.getByRole('button', { name: savedName }).waitFor()
  const checkStorage = () =>
    page.evaluate(() => {
      const key = 'olla.workspace.v1.' + location.pathname
      return [!!localStorage.getItem(key), !!sessionStorage.getItem(key)]
    })
  assert.deepEqual(await checkStorage(), [!temporary, temporary])
  await page.context().setOffline(true)
  await page.reload()
  await page.getByText('Saved on this device', { exact: true }).first().waitFor()
  await page.locator('.notes-title').waitFor()
  await page.getByRole('button', { name: 'Templates', exact: true }).click()
  await page.getByRole('button', { name: 'Service map', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('.notes-title').fill('Edited while offline')
  await page.getByRole('button', { name: savedName }).waitFor()
  await page.reload()
  await page.getByText('Edited while offline', { exact: true }).first().waitFor()
  await page.locator('.notes-title').waitFor()
  assert.deepEqual(await checkStorage(), [!temporary, temporary])
  await tab('Sketch').click()
  await tab('Diagram').click()
  await page.locator('.stage:visible .paper [data-item="verify"]').waitFor()
  assert.deepEqual(failures, [])
  // Dispatch clicks on successive frames. Read layout to include style and
  // layout in the elapsed time. This deliberately excludes browser paint.
  const samples = await page.evaluate(async () => {
    const tabs = document.querySelectorAll('[role=tab]')
    const samples = []
    for (let i = 0; i < 100; i++) {
      await new Promise(requestAnimationFrame)
      const start = performance.now()
      tabs[i % 3].click()
      const stage = document.querySelector('.stage:not([hidden])')
      if (!stage?.offsetWidth) throw new Error('View is not laid out')
      samples.push(performance.now() - start)
    }
    return samples.sort((a, b) => a - b)
  })
  console.log(
    'Offline reload, templates and edits passed in ' + (temporary ? 'temporary' : 'browser') + ' mode.',
  )
  console.log('Static build passed. 100 warm tab switches, click through layout in headless Chromium.')
  console.log('Median ' + samples[49].toFixed(2) + ' ms, p95 ' + samples[94].toFixed(2) + ' ms.')
} finally {
  await browser.close()
  await server.close()
}
