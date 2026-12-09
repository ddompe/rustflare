import { expect, Page, test } from '@playwright/test'
import { resetSimulators, stopCapture } from './reset'

const post = (page: Page, path: string, body: unknown = {}) => page.request.post(`/api${path}`, { data: body })
const put = (page: Page, path: string, body: unknown) => page.request.put(`/api${path}`, { data: body })
const capture = async (page: Page) => (await (await page.request.get('/api/status')).json()).capture

test.beforeEach(async ({ page }) => { await resetSimulators(page) })
test.afterEach(async ({ page }) => { await put(page, '/capture/auto-resume', { enabled: true, window_min: 15 }); await stopCapture(page) })

async function openMoreItem(page: Page, title: string) {
  const d = page.locator('details.disc', { has: page.locator('.disc-title', { hasText: new RegExp(`^${title}$`) }) })
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator('summary').click()
}

test('More has the switch for resuming an interrupted sequence, on by default, and it is saved', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: /^More/ }).click()
  await openMoreItem(page, 'Sequences')
  const sw = page.getByRole('switch', { name: 'Resume an interrupted sequence by itself' })
  await expect(sw).toBeChecked()
  await sw.click()
  await expect.poll(async () => (await capture(page)).auto_resume.enabled).toBe(false)
  await expect(sw).not.toBeChecked()
  await sw.click()
  await expect.poll(async () => (await capture(page)).auto_resume.enabled).toBe(true)
  expect((await put(page, '/capture/auto-resume', { window_min: 0 })).status()).toBe(400)
  expect((await capture(page)).auto_resume.window_min).toBe(15)
})

test('after a camera drop the pending resume is a chip and a bar with Cancel; Cancel forgets the sequence', async ({ page }) => {
  await page.goto('/')
  await expect.poll(async () => (await post(page, '/capture/bursts', { name: 'rs', frames: 3, interval_s: 3, bursts: 50, format: 'ser' })).ok(), { timeout: 10_000 }).toBe(true)
  await expect.poll(async () => (await capture(page)).burst ?? 0, { timeout: 15_000 }).toBeGreaterThanOrEqual(1)
  expect((await capture(page)).plan?.name).toBe('rs')
  expect((await post(page, '/debug/sim-camera-drop')).ok()).toBe(true)
  await expect.poll(async () => (await capture(page)).resume_pending?.waiting_for, { timeout: 10_000 }).toBe('the camera')
  await expect(page.locator('.recbar')).toContainText('Resuming: waiting for the camera')
  // the camera is back (a reconnect on a real system): a countdown, shown as a chip on the picture and on the bar
  await expect.poll(async () => (await post(page, '/camera/open', { driver: 'simulator', id: 'sim0' })).ok(), { timeout: 10_000 }).toBe(true)
  await expect(page.locator('.recbar')).toContainText(/Resuming in \d+ s/, { timeout: 15_000 })
  await expect(page.locator('.chips, .picture-chips, [class*="chip"]').filter({ hasText: /Resuming in \d+ s/ }).first()).toBeVisible()
  await page.locator('.recbar').getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(async () => (await capture(page)).resume_pending, { timeout: 5_000 }).toBeNull()
  expect((await capture(page)).plan).toBeNull()
  await page.waitForTimeout(1500)
  expect((await capture(page)).state).toBe('idle')
})

test('left alone, the pending resume starts the next burst with the numbering carried on', async ({ page }) => {
  await page.goto('/')
  await expect.poll(async () => (await post(page, '/capture/bursts', { name: 'rs2', frames: 3, interval_s: 3, bursts: 50, format: 'ser' })).ok(), { timeout: 10_000 }).toBe(true)
  await expect.poll(async () => (await capture(page)).burst ?? 0, { timeout: 15_000 }).toBeGreaterThanOrEqual(1)
  await post(page, '/debug/sim-camera-drop')
  const cut = (await capture(page)).plan.burst as number
  // the camera is opened again once the buffer of the cut-off burst is written (a real system reconnects by itself)
  await expect.poll(async () => (await post(page, '/camera/open', { driver: 'simulator', id: 'sim0' })).ok(), { timeout: 10_000 }).toBe(true)
  await expect.poll(async () => (await capture(page)).burst, { timeout: 30_000 }).toBe(cut + 1)
  expect((await capture(page)).last_resume.after).toBe('camera_drop')
})
