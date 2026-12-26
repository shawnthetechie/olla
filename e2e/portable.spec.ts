import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import type { Workspace } from '../src/model'

const url = 'http://127.0.0.1:4292'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function saveFile(page: Page, name: string) {
  await button(page, 'Export').click()
  const event = page.waitForEvent('download')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(name) })
    .click()
  return await event
}

test('the offline web page includes both drawings even if only Diagram was opened', async ({
  page,
  browser,
}, info) => {
  await page.goto(url)
  const file = await saveFile(page, 'Offline web page')
  expect(file.suggestedFilename()).toBe('Onboarding flow.html')
  const target = info.outputPath('offline.html')
  await file.saveAs(target)
  const offline = await browser.newPage({ offline: true, viewport: { width: 360, height: 780 } })
  const requests: string[] = []
  offline.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  await offline.goto(pathToFileURL(target).href)
  await expect(offline.locator('main > h1')).toHaveText('Onboarding flow')
  await expect(offline.locator('#notes')).toContainText('The first session')
  await expect(offline.locator('#notes input:disabled').first()).toBeVisible()
  await expect(offline.locator('section img')).toHaveCount(2)
  for (const id of ['diagram', 'sketch']) {
    const img = offline.locator('#' + id + ' img')
    await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/)
    expect(
      await img.evaluate(async (el: HTMLImageElement) => {
        await el.decode()
        return el.naturalWidth
      }),
    ).toBeGreaterThan(200)
  }
  await expect(offline.locator('script,iframe,object,a[href^="#page/"]')).toHaveCount(0)
  await expect(offline.locator('body')).not.toContainText('Product roadmap')
  expect(await offline.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await offline.locator('#notes a.jump[href="#diagram"]').click()
  await expect(offline).toHaveURL(/#diagram$/)
  expect(requests).toEqual([])
  await offline.close()
})

test('an editable page imports as a new copy, with a fresh ID and only its own content', async ({ page }) => {
  await page.goto(url)
  const file = await saveFile(page, 'Editable Olla page')
  expect(file.suggestedFilename()).toBe('Onboarding flow.olla-page.json')
  const portable = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(Object.keys(portable.page).sort()).toEqual(['diagram', 'icon', 'notes', 'sketch', 'title'])
  expect(portable).not.toHaveProperty('pages')
  await button(page, 'New page').click()
  await page.getByLabel('Page title').fill('New copy')
  await page.getByRole('combobox').selectOption('product')
  const upload = page.getByLabel('Import editable page')
  const importData = (obj: unknown) =>
    upload.setInputFiles({
      name: 'page.olla-page.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(obj)),
    })
  await importData({ ...portable, schema: 5 })
  await expect(page.getByRole('dialog')).toContainText('Choose an editable Olla page')
  portable.page.id = 'onboarding'
  portable.page.notes +=
    '<p><!--private--><a href="#page/roadmap">Read this</a></p><script>unknown()</script><img src="local.png">'
  await importData(portable)
  await expect(page.locator('.page-title')).toHaveText('New copy')
  await expect(page.locator('.crumb')).toHaveText('Product')
  await expect(page.locator('.save-icon')).toHaveAttribute('aria-label', /Saved/)
  await page.reload()
  await expect(page.locator('.page-title')).toHaveText('New copy')
  const backup = await saveFile(page, 'Full workspace backup')
  const ws: Workspace = JSON.parse(await readFile(await backup.path(), 'utf8'))
  const copy = ws.pages.find((p) => p.title === 'New copy')!
  const original = ws.pages.find((p) => p.id === 'onboarding')!
  expect(original.title).toBe('Onboarding flow')
  expect(copy.id).not.toBe(original.id)
  expect(copy.notes).toContain('Read this')
  expect(copy.notes).not.toMatch(/private|#page|<script|<img/)
  expect(copy.notes).toContain('data-olla-board')
  expect(copy.diagram).toEqual(original.diagram)
  expect(copy.sketch).toEqual(original.sketch)
})
