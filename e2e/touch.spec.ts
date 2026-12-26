import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })

test('tap to select, align and distribute diagram items on a small touchscreen', async ({ page }) => {
  await page.goto('http://127.0.0.1:4292/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const item = (id: string) => page.locator(`.paper [data-item="${id}"]`)
  const box = async (id: string) => (await item(id).boundingBox())!
  const multi = button('Select multiple')
  const arrange = button('Align and distribute')
  const spread = button('Space horizontally')

  await multi.tap()
  await item('start').tap()
  await item('signup').tap()
  await arrange.tap()
  await expect(spread).toBeDisabled()
  await button('Align top').tap()
  expect((await box('start')).y).toBeCloseTo((await box('signup')).y, 1)

  await item('resend').tap()
  await item('signup').tap()
  await expect(page.getByRole('status')).toContainText('2 selected')
  await item('signup').tap()
  await arrange.tap()
  await spread.tap()
  const left = await box('start'),
    middle = await box('signup'),
    right = await box('resend')
  expect(middle.x - left.x - left.width).toBeCloseTo(right.x - middle.x - middle.width, 1)

  await multi.tap()
  await expect(multi).toHaveAttribute('aria-pressed', 'false')
  await button('Undo').tap()
  expect((await box('signup')).x).toBeLessThan(middle.x)
})
