import { expect, test } from '@playwright/test'
import { resetSimulators, stopCapture } from './reset'

// Issue #326: a small phone or an enlarged Android display (320 x 556 CSS px) squeezed the title, cut the record button and left the picture a
// quarter of the width. The rail is narrower, the header buttons are icons, and the Start label shortens or wraps; nothing goes off screen.
for (const [w, h] of [[320, 556], [360, 640]] as const) {
  test.describe(`${w} x ${h} portrait phone`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
    test.beforeEach(async ({ page }, info) => { test.skip(info.project.name !== 'phone', 'the phone layout only'); await resetSimulators(page) })
    test.afterEach(async ({ page }, info) => { if (info.project.name === 'phone') await stopCapture(page) })

    test('title, header buttons, rail and Start button fit the screen', async ({ page }) => {
      await page.goto('/')
      const quick = page.locator('.quick-rec')
      await expect(quick).toBeVisible()
      // no sideways scrolling
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      // the title (and the logo) is on screen and not under a button
      const title = await page.locator('.top h1').boundingBox()
      expect(title!.width).toBeGreaterThan(60)
      const firstBtn = await page.locator('.top .helpbtn').boundingBox()
      expect(title!.x + title!.width).toBeLessThanOrEqual(firstBtn!.x + 1)
      expect(await page.locator('.top h1').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
      await expect(page.locator('.top .mark')).toBeVisible()
      // the header buttons are icons here, all inside the screen, and still touch sized
      for (const sel of ['.top .helpbtn', '.top .hfiles', '.top .themebtn', '.top .hidebtn']) {
        const b = await page.locator(sel).boundingBox()
        expect(b!.x + b!.width, sel).toBeLessThanOrEqual(w)
        expect(b!.x, sel).toBeGreaterThanOrEqual(0)
        expect(b!.width, sel).toBeGreaterThanOrEqual(40)
        expect(b!.height, sel).toBeGreaterThanOrEqual(40)
      }
      // the rail is 52 px, not 72
      const rail = await page.locator('.rail').boundingBox()
      expect(rail!.width).toBeLessThanOrEqual(56)
      expect(rail!.width).toBeGreaterThanOrEqual(48)
      // the Start button ends inside the screen and its words are not clipped (they wrap rather than end in "...")
      const q = await quick.boundingBox()
      expect(q!.x + q!.width).toBeLessThanOrEqual(w)
      await expect(quick).toContainText('Start')
      const clipped = await quick.evaluate((b) => [...b.querySelectorAll('.qr-main, .qr-keep')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))
      expect(clipped).toEqual([])
      // the neighbours (Video / Still, Snap) are on screen too
      const snap = await page.locator('.quick').getByRole('button', { name: 'Snap' }).boundingBox()
      expect(snap!.x + snap!.width).toBeLessThanOrEqual(w)
      // every tab still renders inside the width
      for (const t of ['Camera', 'Focus', 'Aim', 'Track', 'Record', 'More']) {
        await page.getByRole('tab', { name: new RegExp('^' + t) }).click()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), t).toBe(true)
      }
    })

    test('Hide controls still hides the controls (an icon, with its name for a screen reader)', async ({ page }) => {
      await page.goto('/')
      await page.getByRole('button', { name: 'Hide controls' }).click()
      await expect(page.locator('.app[data-full]')).toHaveCount(1)
    })
  })
}
