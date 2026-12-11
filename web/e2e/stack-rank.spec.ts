import { expect, test } from '@playwright/test'

// ADR 0036: the file view ranks the stacks of a folder, sorts them by quality, brightness and sharpness, and picks the poor ones for the
// usual Delete. The simulators make no stacks, so the folder listing and the stacker's routes are answered by the test.

const DAY = 'stacks/2026-12-08'
const stack = (n: number, extra: Record<string, unknown>) => ({
  name: `stack_seq_${n}.fits`, path: `${DAY}/stack_seq_${n}.fits`, dir: false, type: 'stack', size: 11_000_000, files: 1, capped: false, modified: 1_796_000_000 + n * 60,
  from: { source: `2026-12-08/seq_${n}.ser`, info: { frames: 100, kept: 10, seconds: 12, dark: false, flat: false } }, measured: true, ...extra,
})
const good = (n: number, quality = 95) => stack(n, { quality, grade: 'good', reason: '', level_rel: 1, sharp_rel: 1 })
const listing = [
  good(1), good(2), good(3),
  stack(4, { quality: 12, grade: 'dark', reason: "level 20 % of this folder's median", level_rel: 0.2, sharp_rel: 0.9 }),
  stack(5, { quality: 45, grade: 'dim', reason: "level 55 % of this folder's median", level_rel: 0.55, sharp_rel: 1.1 }),
  stack(6, { quality: 30, grade: 'soft', reason: "sharpness 30 % of this folder's median", level_rel: 1.0, sharp_rel: 0.3 }),
  stack(7, { quality: 80, grade: 'noisy', reason: "noise 2.5 times this folder's median", level_rel: 1.0, sharp_rel: 1.0 }),
]

async function open(page: import('@playwright/test').Page, entries: unknown[], deleted: string[] = [], posts: string[] = []) {
  await page.addInitScript((d) => { sessionStorage.setItem('rf-fm-cwd', d); localStorage.setItem('rf-fm-view', 'list') }, DAY)
  await page.route('**/api/files/list?**', (route) => {
    const u = new URL(route.request().url())
    if (u.searchParams.get('path') === DAY) return route.fulfill({ json: { path: DAY, entries } })
    return route.continue()
  })
  await page.route('**/api/files/delete', (route) => { deleted.push(JSON.parse(route.request().postData() ?? '{}').path); return route.fulfill({ json: { freed: 1 } }) })
  await page.route('**/api/stack/measure', (route) => {
    if (route.request().method() === 'POST') { posts.push(route.request().postData() ?? ''); return route.fulfill({ json: { queued: 2, already_measured: 5 } }) }
    return route.fulfill({ json: { measure: { queued: 0, done: 2, failed: 0, current: null, last_error: null } } })
  })
  await page.route('**/api/stack/thumb/**', (route) => route.fulfill({ status: 404, body: '' }))
  await page.goto('/')
  await page.getByRole('tab', { name: /^Record/ }).click()
  await page.getByRole('button', { name: /Files/ }).first().click()
  const fm = page.getByRole('dialog', { name: 'Files' })
  await expect(fm.locator('.fm-row[data-type="stack"]')).not.toHaveCount(0)
  return fm
}

test('stacks are tagged, sorted worst first by quality, and the poor ones are picked for the usual Delete', async ({ page }) => {
  const deleted: string[] = []
  const fm = await open(page, listing, deleted)
  // the tags, with the reason as the tooltip, and the small number
  const dark = fm.locator('.fm-row', { hasText: 'stack_seq_4.fits' })
  await expect(dark.locator('.fm-grade')).toHaveText('Dark')
  await expect(dark.locator('.fm-grade')).toHaveAttribute('title', "level 20 % of this folder's median")
  await expect(dark.locator('.fm-q')).toHaveText('12')
  await expect(fm.locator('.fm-row', { hasText: 'stack_seq_1.fits' }).locator('.fm-grade')).toHaveCount(0)
  await expect(fm.locator('.fm-row', { hasText: 'stack_seq_7.fits' }).locator('.fm-grade')).toHaveText('Noisy')
  // sort by quality: the worst first, flip for the best first
  await fm.getByLabel('Sort').selectOption('quality')
  const names = () => fm.locator('.fm-row[data-type="stack"] .fm-name').allTextContents()
  expect((await names())[0]).toBe('stack_seq_4.fits')
  expect((await names())[1]).toBe('stack_seq_6.fits')
  await fm.getByRole('button', { name: 'Worst first' }).click()
  expect((await names())[0]).toBe('stack_seq_1.fits')
  await fm.getByRole('button', { name: 'Best first' }).click()
  await fm.getByLabel('Sort').selectOption('bright')
  expect((await names())[0]).toBe('stack_seq_4.fits')
  await fm.getByLabel('Sort').selectOption('sharp')
  expect((await names())[0]).toBe('stack_seq_6.fits')
  // one tap picks the dark, dim and soft ones (not the noisy one), and Delete still asks
  await fm.getByRole('button', { name: /Select the poor stacks \(3\)/ }).click()
  await expect(fm.locator('.fm-row.sel')).toHaveCount(3)
  await fm.getByRole('button', { name: /^Delete 3 items/ }).click()
  await expect(fm.getByRole('alertdialog', { name: 'Confirm delete' })).toBeVisible()
  expect(deleted).toEqual([])
  await fm.getByRole('alertdialog', { name: 'Confirm delete' }).getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => deleted.sort()).toEqual([`${DAY}/stack_seq_4.fits`, `${DAY}/stack_seq_5.fits`, `${DAY}/stack_seq_6.fits`])
})

test('stacks without measurements say so and the Measure button asks the stacker', async ({ page }) => {
  const posts: string[] = []
  const fm = await open(page, [good(1), good(2), stack(8, { measured: false }), stack(9, { measured: false })], [], posts)
  await expect(fm.getByText(/2 stacks here are not measured yet/)).toBeVisible()
  await fm.getByRole('button', { name: 'Measure' }).click()
  await expect(fm.getByText(/Measuring the stacks/)).toBeVisible()
  expect(JSON.parse(posts[0]).path).toBe(DAY)
  await expect(fm.getByText('Measuring is over.')).toBeVisible({ timeout: 8000 })
})

test('a folder with no grades has no quality sorts and no poor-stacks button', async ({ page }) => {
  const fm = await open(page, [stack(1, { measured: false })])
  await expect(fm.getByRole('button', { name: /Select the poor stacks/ })).toHaveCount(0)
  await expect(fm.getByLabel('Sort').locator('option[value="quality"]')).toHaveCount(0)
})

test('a patchwork stack is tagged Patchy with its reason, and is not one of the poor stacks', async ({ page }) => {
  const reason = 'the tiles of the picture differ in brightness by 9 % (a patchwork)'
  const fm = await open(page, [good(1), good(2), good(3), stack(10, { quality: 55, grade: 'patchy', reason, level_rel: 0.95, sharp_rel: 1.0 })])
  await expect(fm.getByText('Patchy').first()).toBeVisible()
  await expect(fm.getByText(reason).first()).toBeVisible()
  await expect(fm.getByRole('button', { name: /Select the poor stacks/ })).toHaveCount(0)
})
