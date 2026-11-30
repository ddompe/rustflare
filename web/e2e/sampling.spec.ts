import { expect, Page, test } from '@playwright/test'
import { resetSimulators, stopCapture } from './reset'

// The sampling report in More > Optics (issue #182): a verdict in words that do not scold, the seeing choice, the options that would change it, and the
// numbers from the recorder's own calculation (checked on its own in the unit tests).
const put = (page: Page, path: string, body: unknown) => page.request.put(`/api${path}`, { data: body })
const setUi = (page: Page, key: string, value: unknown) => put(page, '/ui', { key, value })
const del = (page: Page, name: string) => page.request.delete(`/api/optics/setups/${encodeURIComponent(name)}`)

const summaryOf = (page: Page, title: string) => page.locator('details.disc > summary', { has: page.locator('.disc-title', { hasText: new RegExp(`^${title}$`) }) })

async function openSampling(page: Page) {
  await page.goto('/')
  await page.getByRole('tab', { name: /^More/ }).click()
  for (const title of ['Optical setup', 'Sampling report']) {
    const sum = summaryOf(page, title)
    if (!(await sum.evaluate((e) => (e.parentElement as HTMLDetailsElement).open))) await sum.click()
  }
  return page.getByRole('region', { name: 'Sampling report' })
}

test.beforeEach(async ({ page }) => {
  await resetSimulators(page)
  await setUi(page, 'optics.seeing', 'average')
  await setUi(page, 'ui.tab', 'camera')
})
test.afterEach(async ({ page }) => {
  await del(page, 'C11 test')
  await put(page, '/optics', { focal_length_mm: null, focal_multiplier: 1, pixel_size_um: null, binning: 1 })
  await put(page, '/profile', { id: 'sun_ha' })
  await setUi(page, 'optics.seeing', 'average')
  await setUi(page, 'ui.tab', 'camera')
  await stopCapture(page)
})

test('a C11 at its native focal length is about right on an average night, and poor seeing makes it a little over-sampled with binning as the cheap option', async ({ page }) => {
  await put(page, '/profile', { id: 'planet' })
  await put(page, '/optics/setups/C11 test', { focal_length_mm: 2800, pixel_size_um: 3.76, aperture_mm: 280, profile: 'planet' })
  await page.request.post('/api/optics/setups/C11%20test/apply', { data: {} })
  const report = await openSampling(page)
  await expect(report).toContainText('About right', { timeout: 10_000 })
  await expect(report).toContainText('0.28″ per pixel')
  await expect(report).toContainText('f/10')
  await expect(report).toContainText('Nothing to change')
  // the summary of the section says it too, without opening it
  await expect(summaryOf(page, 'Sampling report')).toContainText('about right')
  // poor seeing: over-sampled, said as a cost, with the cheap option first
  await page.getByRole('radio', { name: /^Poor/ }).check()
  await expect(report).toContainText('A little over-sampled')
  await expect(report).toContainText('Nothing is lost')
  await expect(report).toContainText('Bin 2x2 in the camera')
  // the choice is remembered (saved a moment after it is made)
  await expect.poll(async () => JSON.stringify(await (await page.request.get('/api/ui')).json())).toContain('"optics.seeing":"poor"')
  await openSampling(page)
  await expect(page.getByRole('radio', { name: /^Poor/ })).toBeChecked()
})

test('the Sun that does not fit the frame is said plainly, and a missing pixel size is asked for, not guessed', async ({ page }) => {
  await put(page, '/profile', { id: 'sun_white' })
  await put(page, '/optics/setups/C11 test', { focal_length_mm: 2800, pixel_size_um: 3.76, aperture_mm: 280, profile: 'sun_white' })
  await page.request.post('/api/optics/setups/C11%20test/apply', { data: {} })
  const report = await openSampling(page)
  await expect(report).toContainText('does not fit', { timeout: 10_000 })
  await expect(report).toContainText(/reducer/i)
  // without a focal length the report says what it needs
  await put(page, '/optics', { focal_length_mm: null, focal_multiplier: 1, pixel_size_um: null, binning: 1 })
  await openSampling(page)
  await expect(page.getByText(/The report needs the focal length/)).toBeVisible({ timeout: 10_000 })
})
