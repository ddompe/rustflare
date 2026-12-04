import { expect, Page, test } from '@playwright/test'
import { resetSimulators } from './reset'

// Controls on the picture (docs/project/proposal-picture-controls.md): the slew pad, the Go to card, one card at a time, the mode switch and
// the record control. On the simulators.

const noonSite = () => {
  const utcH = (Date.now() % 86_400_000) / 3_600_000
  const lon = (((11 - utcH) * 15 + 180) % 360 + 360) % 360 - 180
  return { latitude: 20, longitude: lon }
}
const status = async (page: Page) => (await (await page.request.get('/api/status')).json()) as { goto: unknown }

test.describe('Controls on the picture', () => {
  test.beforeEach(async ({ page }) => { await resetSimulators(page) })
  test.afterEach(async ({ page }) => {
    await page.request.post('/api/mount/stop')
    await page.request.put('/api/profile', { data: { id: 'sun_ha' } })
    await page.request.put('/api/ui', { data: { key: 'ui.tab', value: 'camera' } })
    await page.request.post('/api/notices/ack', { data: {} })
  })

  test('the slew pad is on the picture on every tab, closes with Close and Escape, and the Aim tab points to it', async ({ page }) => {
    await page.goto('/')
    const chip = page.getByRole('button', { name: 'Slew pad' })
    await expect(chip).toBeVisible()
    await chip.click()
    const card = page.getByRole('dialog', { name: 'Slew pad' })
    await expect(card).toBeVisible()
    await expect(card.getByRole('button', { name: 'STOP' })).toBeVisible()
    await expect(card.getByRole('button', { name: 'North: hold to move' })).toBeEnabled()
    await card.getByRole('button', { name: 'Close' }).click()
    await expect(card).toBeHidden()
    await chip.click()
    await expect(card).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card).toBeHidden()
    await page.getByRole('tab', { name: /^Aim/ }).click()
    await expect(page.getByRole('button', { name: 'Slew pad', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Open the slew pad' }).click()
    await expect(card).toBeVisible()
  })

  test('only one card is open on the picture: opening the plate solve card closes the slew pad', async ({ page }) => {
    await page.request.put('/api/profile', { data: { id: 'moon' } })
    await page.goto('/')
    await page.getByRole('button', { name: 'Slew pad' }).click()
    await expect(page.getByRole('dialog', { name: 'Slew pad' })).toBeVisible()
    await page.getByTestId('solve-open').click()
    await expect(page.getByTestId('solve-card')).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Slew pad' })).toBeHidden()
  })

  test('a Go to shows its card with where it goes and how far is left; Close keeps a chip; STOP ends it', async ({ page }) => {
    test.setTimeout(60_000)
    expect((await page.request.put('/api/site', { data: noonSite() })).ok()).toBe(true)
    await page.goto('/')
    expect((await page.request.post('/api/mount/goto', { data: { target: 'sun', confirm: true, allow_unsynced_clock: true, allow_below_horizon: false } })).ok()).toBe(true)
    const card = page.getByRole('dialog', { name: 'Go to' })
    await expect(card).toBeVisible({ timeout: 10_000 })
    await expect(card).toContainText('Going to the Sun')
    await expect(card.getByText('Left')).toBeVisible()
    await expect(card.getByRole('button', { name: 'STOP' })).toBeVisible()
    // Close hides the card, the Go to goes on, a chip stays
    await card.getByRole('button', { name: 'Close' }).click()
    await expect(card).toBeHidden()
    expect((await status(page)).goto).not.toBeNull()
    const chip = page.getByTestId('goto-open')
    await expect(chip).toContainText('Going to the Sun')
    await chip.click()
    await expect(card).toBeVisible()
    await card.getByRole('button', { name: 'STOP' }).click()
    await expect.poll(async () => (await status(page)).goto, { timeout: 10_000 }).toBeNull()
  })

  test('the mode switch is beside the record button on every tab, and Snap is only there in video mode', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => localStorage.removeItem('rf.exposureMode'))
    await page.reload()
    const mode = page.getByRole('radiogroup', { name: 'Exposure mode' })
    await expect(mode).toBeVisible()
    await expect(page.getByRole('button', { name: 'Snap', exact: true })).toBeVisible()
    await mode.getByRole('radio', { name: 'Long exposure' }).click()
    await expect(page.getByRole('button', { name: 'Snap', exact: true })).toHaveCount(0)
    await page.getByRole('tab', { name: /^Aim/ }).click()
    await expect(mode).toBeVisible()
    await mode.getByRole('radio', { name: 'Video' }).click()
    await expect(page.getByRole('button', { name: 'Snap', exact: true })).toBeVisible()
  })
})
