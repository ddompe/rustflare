import { expect, test } from '@playwright/test'
import { resetSimulators } from './reset'

// More, Send diagnostics: the page that makes and downloads the file we ask for when something does not work. On the test server the Debian package is not
// installed, so the collector is not there: the page says so, and the API refuses to start it.

test.beforeEach(async ({ page }) => { await resetSimulators(page) })

test('Send diagnostics explains itself and says why it cannot run where the package is not installed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: /^More/ }).click()
  const d = page.locator('details.disc', { has: page.locator('.disc-title', { hasText: /^Send diagnostics$/ }) })
  await expect(d).toBeVisible()
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator('summary').click()
  await expect(d).toContainText('installed package')
  const r = await page.request.get('/api/diag')
  expect((await r.json()).available).toBe(false)
  expect((await page.request.post('/api/diag/collect', { data: { camera_test: false } })).status()).toBe(400)
  expect((await page.request.get('/api/diag/download')).status()).toBe(404)
})
