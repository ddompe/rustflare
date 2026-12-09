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

// The drop itself is not made here: it would count as USB trouble in the status bar for an hour and disturb every test after it. The engine tests
// (crates/server/src/engine.rs, sequence_resume_tests) make real drops and restarts on the simulators; this shows what the screen does with the state.
async function patchStatusLive(page: Page, patch: (s: any) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any
  await page.routeWebSocket(/\/api\/ws/, (ws) => {
    const server = ws.connectToServer()
    server.onMessage((m) => { try { const s = JSON.parse(String(m)); patch(s); ws.send(JSON.stringify(s)) } catch { ws.send(m) } })
    ws.onMessage((m) => server.send(m))
  })
}

test('a pending resume is a chip on the picture and a bar with Cancel; Cancel asks the server to forget the sequence', async ({ page }) => {
  let cancels = 0
  await page.route('**/api/capture/resume-pending/cancel', (route) => { cancels++; return route.fulfill({ json: {} }) })
  await patchStatusLive(page, (s) => { s.capture.resume_pending = { after: 'camera_drop', in_s: 7.4, waiting_for: null, burst: 45, bursts_total: 100, attempts: 0 } })
  await page.goto('/')
  await expect(page.locator('.recbar')).toContainText('Resuming in 8 s')
  await expect(page.locator('.recbar')).toContainText('The camera dropped · burst 45 of 100, same name')
  await expect(page.locator('.chips .chip.resume')).toContainText('Resuming in 8 s')
  await page.locator('.recbar').getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(() => cancels).toBe(1)
})

test('while the camera or the drive is awaited the same chip says what it waits for', async ({ page }) => {
  await patchStatusLive(page, (s) => { s.capture.resume_pending = { after: 'restart', in_s: null, waiting_for: 'tracking', burst: 12, bursts_total: null, attempts: 1 } })
  await page.goto('/')
  await expect(page.locator('.recbar')).toContainText('Resuming: waiting for tracking')
  await expect(page.locator('.recbar')).toContainText('The app restarted · burst 12, same name')
  await expect(page.locator('.chips .chip.resume')).toContainText('Resuming: waiting for tracking')
})
