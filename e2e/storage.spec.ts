import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

const browserOnly = 'http://127.0.0.1:4292/'
const tabOnly = 'http://127.0.0.1:4293/'
const temporaryGuests = 'http://127.0.0.1:4294/'
const browserGuests = 'http://127.0.0.1:4295/'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

function sidebar(page: Page) {
  return page.getByRole('complementary')
}

async function expectWorkspace(page: Page, name: string) {
  await expect(sidebar(page).getByText(name, { exact: true })).toBeVisible()
}

async function rename(page: Page, name: string) {
  await button(page, 'Settings').click()
  await page.getByLabel('Workspace name').fill(name)
  await button(page, 'Save').click()
  await expectWorkspace(page, name)
}

async function saveName(page: Page, name: string) {
  await rename(page, name)
  await expect(page.getByRole('button', { name: /^Saved / })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
}

async function leave(page: Page, guest = false) {
  await button(page, 'Settings').click()
  await button(page, guest ? 'Return to sign in' : 'Sign out').click()
  await expect(page.getByRole('heading', { name: 'Sign in to Olla' })).toBeVisible()
}

function recordStorageRequests(page: Page) {
  const requests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/^\/api\/(workspace|history)(\/|$)/.test(path)) requests.push(request.method() + ' ' + path)
  })
  return requests
}

for (const mode of [
  { label: 'browser', url: browserOnly, guest: browserGuests, badge: 'This browser', shared: true },
  { label: 'temporary', url: tabOnly, guest: temporaryGuests, badge: 'Temporary session', shared: false },
]) {
  test(`${mode.label} mode preserves edits on reload and uses the correct tab scope`, async ({
    page,
    context,
  }) => {
    const requests = recordStorageRequests(page)
    await page.goto(mode.url)
    await expect(sidebar(page).getByText(mode.badge, { exact: true })).toBeVisible()
    await saveName(page, 'Offline workspace')
    await page.reload()
    await expectWorkspace(page, 'Offline workspace')

    const other = await context.newPage()
    const otherRequests = recordStorageRequests(other)
    await other.goto(mode.url)
    await expectWorkspace(other, mode.shared ? 'Offline workspace' : 'My workspace')
    expect([...requests, ...otherRequests]).toEqual([])
  })

  test(`${mode.label} guests can leave and return without a server workspace`, async ({ page, context }) => {
    const requests = recordStorageRequests(page)
    await page.goto(mode.guest)
    await button(page, 'Continue as guest').click()
    await expect(sidebar(page).getByText(mode.badge, { exact: true })).toBeVisible()
    await saveName(page, 'Guest sketches')
    await page.reload()
    await expectWorkspace(page, 'Guest sketches')
    await leave(page, true)
    await button(page, 'Continue as guest').click()
    await expectWorkspace(page, 'Guest sketches')

    const other = await context.newPage()
    const otherRequests = recordStorageRequests(other)
    await other.goto(mode.guest)
    await button(other, 'Continue as guest').click()
    await expectWorkspace(other, mode.shared ? 'Guest sketches' : 'My workspace')
    expect([...requests, ...otherRequests]).toEqual([])
  })
}

test('a stale browser tab can export its edits without overwriting a newer save', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await Promise.all([page.goto(browserOnly), other.goto(browserOnly)])
  await expectWorkspace(other, 'My workspace')
  await saveName(page, 'Latest changes')
  await rename(other, 'Unsynced changes')
  const error = other.getByRole('alert')
  await expect(error).toContainText(/another tab/i)
  const download = other.waitForEvent('download')
  await error.getByRole('button', { name: 'Export backup' }).click()
  expect((await download).suggestedFilename()).toBe('Unsynced changes.olla.json')
  await page.reload()
  await expectWorkspace(page, 'Latest changes')
})

test('accounts isolate saved work, including after a session changes in another tab', async ({
  page,
  context,
}) => {
  const first = randomUUID() + '@example.test'
  const second = randomUUID() + '@example.test'
  const password = randomUUID()
  async function authenticate(email: string, signup: boolean) {
    if (signup) await button(page, 'Create an account').click()
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await button(page, signup ? 'Sign up' : 'Sign in').click()
    await expect(sidebar(page).getByText(email, { exact: true })).toBeVisible()
  }

  await page.goto(temporaryGuests)
  await authenticate(first, true)
  await saveName(page, 'First account')
  const other = await context.newPage()
  await other.goto(temporaryGuests)
  await expectWorkspace(other, 'First account')
  await leave(page)
  await authenticate(second, true)
  await expectWorkspace(page, 'My workspace')
  await saveName(page, 'Second account')

  // Both accounts now have revision 1. The stale tab must not write to the
  // second account, even though its browser cookie points at that account.
  await rename(other, 'Old session edit')
  await expect(other.getByRole('alert')).toContainText(/session changed/i)
  await page.reload()
  await expectWorkspace(page, 'Second account')
  await leave(page)
  await authenticate(first, false)
  await expectWorkspace(page, 'First account')
  await leave(page)
  await button(page, 'Continue as guest').click()
  await expectWorkspace(page, 'My workspace')
})

for (const [mode, port] of [
  ['browser', 4296],
  ['temporary', 4297],
] as const) {
  test(
    'signed-in workspaces use ' + mode + ' storage when the administrator disables sync',
    async ({ page, context }) => {
      const url = 'http://127.0.0.1:' + port + '/'
      const calls = recordStorageRequests(page)
      await page.goto(url)
      await expect(page.getByText(/don’t sync across devices/)).toBeVisible()
      await button(page, 'Create an account').click()
      await page.getByLabel('Email', { exact: true }).fill(randomUUID() + '@example.test')
      await page.getByLabel('Password', { exact: true }).fill(randomUUID())
      await button(page, 'Sign up').click()
      await saveName(page, 'Device only')
      await page.reload()
      await expectWorkspace(page, 'Device only')
      const other = await context.newPage()
      const otherCalls = recordStorageRequests(other)
      await other.goto(url)
      await expectWorkspace(other, mode === 'browser' ? 'Device only' : 'My workspace')
      expect([...calls, ...otherCalls]).toEqual([])
      await leave(page)
    },
  )
}

test('the storage indicator cannot report a failed save as saved', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('olla.workspace.')) throw new DOMException('Full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await page.goto(browserOnly)
  await page.getByRole('tab', { name: 'Notes' }).click()
  await page.locator('.notes-title').fill('Keep this work')
  await expect(page.getByRole('alert')).toContainText('Browser storage is full')
  await expect(page.locator('.save-icon')).toHaveAttribute('aria-label', /^Unsaved changes/)
  await expect(page.getByRole('alert').getByRole('button', { name: 'Export backup' })).toBeVisible()
})
