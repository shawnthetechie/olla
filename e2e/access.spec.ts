import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const inviteServer = 'http://127.0.0.1:4298/'
const closedServer = 'http://127.0.0.1:4299/'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const input = (p: Page, name: string) => p.getByLabel(name, { exact: true })

function code(operation: 'invite' | 'reset-password', email: string) {
  const result = execFileSync(
    'target/debug/olla',
    [
      '--mode',
      'accounts',
      '--registration',
      'invite',
      '--data-dir',
      join(process.env.OLLA_TEST_DATA!, '4298'),
      operation,
      email,
    ],
    { encoding: 'utf8' },
  )
  const value = result.trim().split('\n').at(-1)!
  expect(value).toMatch(/^[0-9a-f]{64}$/)
  return value
}

async function register(page: Page, email: string, password: string) {
  await page.goto(inviteServer)
  await button(page, 'Use invitation').click()
  await input(page, 'Email').fill(email)
  await input(page, 'Invitation code').fill(code('invite', email))
  await input(page, 'Password').fill(password)
  await button(page, 'Sign up').click()
  await expect(page.locator('.workspace-info')).toContainText(email)
}
async function login(page: Page, email: string, password: string) {
  await input(page, 'Email').fill(email)
  await input(page, 'Password').fill(password)
  await button(page, 'Sign in').click()
}
async function logout(page: Page) {
  await button(page, 'Settings').click()
  await button(page, 'Sign out').click()
  await expect(button(page, 'Sign in')).toBeVisible()
}

test('closed registration still offers recovery and blocks new accounts', async ({ page }) => {
  await page.goto(closedServer)
  await expect(button(page, 'Sign in')).toBeVisible()
  await expect(button(page, 'Create an account')).toHaveCount(0)
  await expect(button(page, 'Use invitation')).toHaveCount(0)
  await button(page, 'Forgot password?').click()
  await expect(input(page, 'Reset code')).toBeVisible()
  await button(page, 'Back to sign in').click()
  await expect(input(page, 'Password')).toBeVisible()
})
test('admin invitation and recovery keep workspace content intact', async ({ page }) => {
  const email = randomUUID() + '@example.test'
  const next = randomUUID()
  await register(page, email, randomUUID())
  await button(page, 'Settings').click()
  await input(page, 'Workspace name').fill('Test library')
  await button(page, 'Save').click()
  await logout(page)
  await button(page, 'Forgot password?').click()
  await input(page, 'Email').fill(email)
  await input(page, 'Reset code').fill(code('reset-password', email))
  await input(page, 'New password').fill(next)
  await input(page, 'Confirm password').fill('intentionally-different')
  await button(page, 'Reset password').click()
  await expect(page.getByRole('alert')).toContainText('match')
  await input(page, 'Confirm password').fill(next)
  await button(page, 'Reset password').click()
  await expect(page.getByRole('status')).toContainText('Password updated')
  await expect(input(page, 'Password')).toHaveValue('')
  await login(page, email, next)
  await expect(page.locator('.workspace-info')).toContainText('Test library')
})

test('password change and global sign-out invalidate sessions in other browsers', async ({
  page,
  browser,
}) => {
  const email = randomUUID() + '@example.test'
  const password = randomUUID(),
    newPassword = randomUUID()
  const other = await browser.newPage()
  try {
    await register(page, email, password)
    await other.goto(inviteServer)
    await login(other, email, password)
    await expect(other.locator('.workspace-info')).toContainText(email)
    await button(page, 'Settings').click()
    await button(page, 'Change password').click()
    await input(page, 'Current password').fill(password)
    await input(page, 'New password').fill(newPassword)
    await input(page, 'Confirm password').fill(newPassword)
    await button(page, 'Update password').click()
    await expect(button(page, 'Sign in')).toBeVisible()
    await other.reload()
    await expect(button(other, 'Sign in')).toBeVisible()
    await login(page, email, newPassword)
    await login(other, email, newPassword)
    await expect(other.locator('.workspace-info')).toContainText(email)
    await button(page, 'Settings').click()
    await button(page, 'Sign out everywhere').click()
    await button(page, 'Sign out everywhere').click()
    await expect(button(page, 'Sign in')).toBeVisible()
    await other.reload()
    await expect(button(other, 'Sign in')).toBeVisible()
  } finally {
    await other.close()
  }
})
