import { expect, Page, test } from '@playwright/test'
import { resetSimulators } from './reset'

// The filter wheel, the rotator and the flat cover connect on their own: the Camera tab shows them with no camera open, and the
// "What are you imaging?" picker keeps its place at the top whether a camera is open or not.
const post = (page: Page, path: string, body: unknown = {}) => page.request.post(`/api${path}`, { data: body })
const status = async (page: Page) => (await page.request.get('/api/status')).json()

test.beforeEach(async ({ page }) => {
  await resetSimulators(page)
  await post(page, '/filter-wheel/close'); await post(page, '/rotator/close')
})
test.afterEach(async ({ page }) => { await post(page, '/filter-wheel/close'); await post(page, '/rotator/close') })

test('with no camera the Camera tab still offers the filter wheel, the rotator and the flat cover', async ({ page }) => {
  expect((await post(page, '/camera/close')).ok()).toBe(true)
  await expect.poll(async () => (await status(page)).camera, { timeout: 10_000 }).toBeNull()
  await page.goto('/')
  await page.getByRole('tab', { name: /^Camera/ }).click()
  await expect(page.getByRole('button', { name: 'Open camera' })).toBeVisible()
  for (const title of ['Filter wheel', 'Rotator', 'Flat cover']) {
    await expect(page.locator('summary', { hasText: title })).toBeVisible()
  }
  // the wheel connects with no camera open
  await page.locator('summary', { hasText: 'Filter wheel' }).click()
  expect((await post(page, '/filter-wheel/open', { driver: 'simulator', id: '0' })).ok()).toBe(true)
  await expect.poll(async () => (await status(page)).filter_wheel?.name, { timeout: 10_000 }).toBeTruthy()
  expect((await status(page)).camera).toBeNull()
})

test('the profile picker sits in the same place with and without a camera', async ({ page }) => {
  const offset = async () => {
    await page.goto('/')
    await page.getByRole('tab', { name: /^Camera/ }).click()
    const pick = page.getByLabel('What are you imaging?')
    await expect(pick).toBeVisible()
    const [a, b] = await Promise.all([pick.boundingBox(), page.getByRole('tabpanel').boundingBox()])
    return (a?.y ?? 0) - (b?.y ?? 0)
  }
  expect((await post(page, '/camera/close')).ok()).toBe(true)
  await expect.poll(async () => (await status(page)).camera, { timeout: 10_000 }).toBeNull()
  const closed = await offset()
  expect((await post(page, '/camera/open', { driver: 'simulator', id: 'sim0' })).ok()).toBe(true)
  await expect.poll(async () => (await status(page)).camera?.name, { timeout: 15_000 }).toBeTruthy()
  const open = await offset()
  expect(Math.abs(open - closed)).toBeLessThan(6)
})
