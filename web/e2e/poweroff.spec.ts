import { expect, Page, test } from '@playwright/test'
import { resetSimulators, stopCapture } from './reset'

// Power the Pi off when a recording finishes by itself. The test server runs with RUSTFLARE_POWER_OFF_DRY_RUN (see playwright.config.ts): the power-off is
// announced with a notice and never done, and the countdown is 4 s instead of 60.

const status = async (page: Page) => (await (await page.request.get('/api/status')).json()) as { notices: { text: string; acked: boolean }[]; power_off: { phase: string } | null; capture: { state: string } }
// acknowledged notices stay in the list: only the new ones count
const fresh = async (page: Page) => JSON.stringify((await status(page)).notices.filter((n) => !n.acked))
const power = (page: Page) => page.getByRole('switch', { name: 'Power off the Pi when the recording finishes by itself' })

test.describe('Power off the Pi when the recording finishes by itself', () => {
  test.beforeEach(async ({ page }) => { await resetSimulators(page) })
  test.afterEach(async ({ page }) => {
    await stopCapture(page)
    await page.request.put('/api/power-off-when-done', { data: { enabled: false } })
    await page.request.post('/api/notices/ack', { data: {} }) // the notices would stay on the status bar for the tests after this one
  })

  test('armed, the recording finishes by itself: a countdown, then the power-off (a dry run here)', async ({ page }) => {
    test.setTimeout(90_000)
    await page.goto('/')
    await page.getByRole('tab', { name: /^Record/ }).click()
    await expect(power(page)).toBeEnabled()
    await power(page).click()
    await expect(power(page)).toBeChecked()
    await expect(page.getByRole('button', { name: /Will power off after the recording/ })).toBeVisible()
    expect((await page.request.post('/api/capture/sequence', { data: { name: 'poweroff', frames: 5, format: 'ser' } })).ok()).toBe(true)
    // it finished by itself: the mount goes home, the stacking is done, and the countdown says so everywhere (the chip)
    await expect(page.getByRole('button', { name: /Power off in \d+ s/ })).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => fresh(page), { timeout: 20_000 }).toContain('Dry run: the Pi would be powered off now')
    await expect(power(page)).not.toBeChecked()
  })

  test('stopping the recording by hand disarms it, and says so', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/')
    await page.getByRole('tab', { name: /^Record/ }).click()
    await power(page).click()
    await expect(power(page)).toBeChecked()
    expect((await page.request.post('/api/capture/sequence', { data: { name: 'poweroff-stop', frames: 100000, format: 'ser', on_full: 'drop' } })).ok()).toBe(true)
    await expect.poll(async () => (await status(page)).capture.state, { timeout: 15_000 }).not.toBe('idle')
    await stopCapture(page)
    await expect(power(page)).not.toBeChecked({ timeout: 15_000 })
    await expect.poll(() => fresh(page), { timeout: 10_000 }).toContain('stopped or failed before it finished by itself')
    // and nothing was powered off
    await page.waitForTimeout(6000)
    expect(await fresh(page)).not.toContain('Dry run')
  })
})
