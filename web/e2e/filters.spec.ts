import { expect, Page, test } from '@playwright/test'
import { resetSimulators, stopCapture } from './reset'

// Issue 319: a filter per recording and per HDR lane, on the simulated filter wheel (5 slots, 0.4 s a slot).
const post = (page: Page, path: string, body: unknown = {}) => page.request.post(`/api${path}`, { data: body })
const put = (page: Page, path: string, body: unknown) => page.request.put(`/api${path}`, { data: body })
const status = async (page: Page) => (await page.request.get('/api/status')).json()
const openRow = (page: Page, title: string) => page.locator('.rec-row', { hasText: title }).click()
const NAMES = ['L', 'Ha', 'OIII', 'SII', 'R']

test.beforeEach(async ({ page }) => {
  await resetSimulators(page); await post(page, '/filter-wheel/close')
  await put(page, '/ui', { key: 'capture.kind', value: 'plain' }); await put(page, '/ui', { key: 'capture.filter', value: '' })
  await put(page, '/ui', { key: 'capture.lanes', value: JSON.stringify([{ name: 'short', exposure_ms: '0.2', gain: '', frames: '200' }, { name: 'mid', exposure_ms: '1', gain: '', frames: '200' }]) }) // the Record tab's settings are kept between visits
})
test.afterEach(async ({ page }) => { await stopCapture(page); await post(page, '/filter-wheel/close') })

const connectWheel = async (page: Page) => {
  expect((await post(page, '/filter-wheel/open', { driver: 'simulator', id: '0' })).ok()).toBe(true)
  expect((await put(page, '/filter-wheel/settings', { names: NAMES })).ok()).toBe(true)
  await expect.poll(async () => (await status(page)).filter_wheel?.filters?.[1], { timeout: 10_000 }).toBe('Ha')
}

test('with no wheel the filter choice is greyed with its reason, and a recording through a filter is refused', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: /^Record/ }).click()
  await openRow(page, 'What to record')
  const pick = page.getByLabel('Filter', { exact: true })
  await expect(pick).toBeVisible()
  await expect(pick).toBeDisabled()
  await expect(page.getByText('No filter wheel is connected: connect one on the Camera tab (Filter wheel) to choose a filter here.')).toBeVisible()
  // lanes: one choice per lane, greyed the same way
  await page.getByRole('radio', { name: 'HDR lanes' }).check()
  await expect(page.getByLabel('Lane 1 filter')).toBeDisabled()
  await expect(page.getByLabel('Lane 2 filter')).toBeDisabled()
  await page.getByRole('radio', { name: 'Sequence' }).check()
  const r = await post(page, '/capture/sequence', { frames: 3, format: 'ser', filter: 'Ha' })
  expect(r.status()).toBe(400)
  expect(await r.text()).toContain('no filter wheel is connected')
  expect((await status(page)).capture.state).toBe('idle')
})

test('the Record tab chooses the filter of a recording and of each lane, and the wheel is turned to it', async ({ page }) => {
  await connectWheel(page)
  await page.goto('/')
  await page.getByRole('tab', { name: /^Record/ }).click()
  await openRow(page, 'What to record')
  const pick = page.getByLabel('Filter', { exact: true })
  await expect(pick).toBeEnabled()
  await expect(pick.locator('option')).toHaveText(['No change (now L)', ...NAMES])
  await pick.selectOption('OIII')
  await expect(page.getByText('The wheel turns to it and is read back before the first frame')).toBeVisible()
  await page.getByRole('radio', { name: 'HDR lanes' }).check()
  await page.getByLabel('Lane 1 filter').selectOption('Ha')
  await page.getByLabel('Lane 2 filter').selectOption('SII')
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.rec-row', { hasText: 'What to record' })).toContainText('Ha / SII')

  // the lanes recording through the API with the same filters: the wheel turns between the lanes, and the names say so
  const lanes = [{ name: 'a', exposure_us: 1000, frames: 3, filter: 'Ha' }, { name: 'b', exposure_us: 2000, frames: 3, filter: 'sii' }]
  await expect.poll(async () => (await post(page, '/capture/lanes', { name: 'f319', cycles: 1, format: 'ser', lanes })).ok(), { timeout: 15_000 }).toBe(true)
  await expect.poll(async () => (await status(page)).capture.state, { timeout: 60_000 }).toBe('idle')
  const st = await status(page)
  expect(st.filter_wheel.filter).toBe('SII')
  expect(st.filter_wheel.position).toBe(3)
  expect(st.capture.last_file as string).toMatch(/lane-b\/b_SII_c001/)
})

test('a plain recording turns the wheel before its first frame and says so in the status line', async ({ page }) => {
  await connectWheel(page)
  await post(page, '/filter-wheel/select', { name: 'L' })
  await expect.poll(async () => (await status(page)).filter_wheel.position, { timeout: 10_000 }).toBe(0)
  const bad = await post(page, '/capture/sequence', { frames: 3, format: 'ser', filter: 'Luminance' })
  expect(bad.status()).toBe(400)
  expect(await bad.text()).toContain('no filter called Luminance')
  await expect.poll(async () => (await post(page, '/capture/sequence', { name: 'f319seq', frames: 3, format: 'ser', filter: 'oiii' })).ok(), { timeout: 15_000 }).toBe(true)
  await expect.poll(async () => (await status(page)).capture.state, { timeout: 60_000 }).toBe('idle')
  const st = await status(page)
  expect(st.filter_wheel.filter).toBe('OIII')
  expect(st.capture.last_file as string).toMatch(/seq_\d{6}_OIII_f319seq/)
})
