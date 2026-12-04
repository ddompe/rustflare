import { expect, Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { resetSimulators, stopCapture } from './reset'

const tour = JSON.parse(readFileSync(path.resolve('src/content/tour.json'), 'utf8'))
const glossary = JSON.parse(readFileSync(path.resolve('src/content/glossary.json'), 'utf8')) as { id: string }[]

const put = (page: Page, path: string, body: unknown) => page.request.put(`/api${path}`, { data: body })
test.beforeEach(async ({ page }) => { await resetSimulators(page) })
test.afterEach(async ({ page }) => { await put(page, '/ui', { key: 'ui.tour_seen', value: true }); await stopCapture(page) })

const openGuides = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Guides/ }).click()
  await expect(page.getByRole('dialog', { name: 'Guides' })).toBeVisible()
}

// steps whose control only exists in some states of the simulators: the tour then leaves its caption in the middle
// Calibrate, Hold position and the guiding settings appear once tracking runs
const BEFORE: Record<string, (page: Page) => Promise<unknown>> = { calibrate: (page) => page.request.post('/api/tracking/start', { data: { mode: 'limb' } }), solve: (page) => page.request.put('/api/profile', { data: { id: 'moon' } }) }
const MAY_BE_MISSING: Record<string, string> = { connect: 'the Connect button is not there once the mount is connected' }

for (const wide of [false, true]) test(`every step of every guide points at a control that is on the screen${wide ? ' (wide fonts)' : ''}`, async ({ page }) => {
  test.setTimeout(240_000)
  if (wide) await page.addInitScript(() => { const st = document.createElement('style'); st.textContent = '* { font-family: Verdana, "DejaVu Sans", sans-serif !important; letter-spacing: .02em !important }'; document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st)) })
  const levels = tour.levels as { id: string; title: string; steps: { id: string; target?: string; title: string }[] }[]
  for (const level of levels) {
    await openGuides(page)
    await page.getByRole('dialog', { name: 'Guides' }).getByRole('button', { name: new RegExp(level.title) }).click()
    for (const [i, step] of level.steps.entries()) {
      if (BEFORE[step.id]) await BEFORE[step.id](page)
      const card = page.locator('.tour-card')
      await expect(card.getByRole('heading', { name: step.title })).toBeVisible()
      if (step.target && !MAY_BE_MISSING[step.id]) {
        await expect(page.locator('.tour-hole'), `${level.id}/${step.id}: ${step.target} is not on the screen`).toBeVisible({ timeout: 5000 })
      }
      // a step that points at a collapsed section opens it
      if (step.target && !MAY_BE_MISSING[step.id]) {
        const isSection = await page.locator(step.target).first().evaluate((el) => el instanceof HTMLDetailsElement).catch(() => false)
        if (isSection) await expect.poll(() => page.locator(step.target!).first().evaluate((el) => (el as HTMLDetailsElement).open), { message: `${level.id}/${step.id}: ${step.target} is a section and should be open`, timeout: 5000 }).toBe(true)
      }
      await page.locator('.tour-btns .primary').click({ timeout: 8000 }).catch((e) => { throw new Error(`${level.id}/${step.id}: ${String(e).split('\n').slice(0, 6).join(' | ')}`) })
      if (i === level.steps.length - 1) await expect(page.locator('.tour')).toHaveCount(0)
    }
  }
})

test('the first run asks what you want to do and does not come back', async ({ page }) => {
  await put(page, '/ui', { key: 'ui.tour_seen', value: false })
  await page.goto('/')
  const welcome = page.getByRole('dialog', { name: 'Welcome to RustFlare' })
  await expect(welcome).toBeVisible()
  await welcome.getByRole('button', { name: 'Just record a video' }).click()
  await expect(page.locator('.tour-head')).toContainText('Capture a video')
  await page.keyboard.press('Escape')
  await expect(page.locator('.tour')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Welcome to RustFlare' })).toHaveCount(0)
})

test('a jargon word opens its meaning and the glossary finds it', async ({ page }) => {
  await openGuides(page)
  await page.getByRole('dialog', { name: 'Guides' }).getByRole('button', { name: /Capture a video/ }).click()
  await page.locator('.tour-btns .primary').click() // the brightness step has exposure, histogram, clipping and gain in it
  await page.getByRole('button', { name: 'What is Clipping?' }).click()
  const bubble = page.getByRole('dialog', { name: 'Clipping' })
  await expect(bubble).toContainText('pure white')
  await page.locator('.tour-card h2').click() // a tap elsewhere closes it
  await expect(bubble).toHaveCount(0)
  await page.keyboard.press('Escape')
  await openGuides(page)
  await page.getByRole('dialog', { name: 'Guides' }).getByRole('button', { name: 'Glossary of terms' }).click()
  await page.getByLabel('Find a term').fill('dead band')
  await expect(page.locator('.glossary dt')).toHaveText(['Dead band'])
})

test('the guides can be opened again from More as well as from the ? in the header', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: /^More/ }).click()
  await page.getByText('Guides and glossary', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Open the guides' }).click()
  await expect(page.getByRole('dialog', { name: 'Guides' })).toBeVisible()
})

test('every [[term]] in the tour is in the glossary', async () => {
  const ids = new Set(glossary.map((g) => g.id))
  const used = JSON.stringify(tour).match(/\[\[([a-z0-9-]+)/g)!.map((m) => m.slice(2))
  for (const id of used) expect(ids.has(id), `[[${id}]] has no glossary entry`).toBe(true)
})
