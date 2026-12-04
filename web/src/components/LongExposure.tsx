import { useEffect, useRef, useState } from 'react'
import { api, Status } from '../api'
import { useExposureMode } from '../exposureMode'
import { useStretch } from '../stretch'
import { ErrorLine, Segmented, useAction } from './ui'

const PRESETS = [2, 5, 10, 20, 30, 60]
const label = (s: number) => (s >= 1 ? `${Number.isInteger(s) ? s : s.toFixed(1)} s` : `${Math.round(s * 1000)} ms`)

/** Video or long exposure, with the presets of the long one, a button to keep the picture as a FITS file, and what it is for. */
export function LongExposure({ status }: { status: Status | null }) {
  const [mode] = useExposureMode()
  const { err, busy, run } = useAction()
  const cam = status?.camera
  const exp = cam?.controls.find((c) => c.id === 'exposure_us')
  if (!cam || !exp) return null
  const seconds = exp.value / 1e6
  const idle = status?.capture.state === 'idle'
  const setExposure = (s: number) => run(() => api('PUT', '/camera/control', { id: 'exposure_us', value: Math.min(exp.max, Math.max(exp.min, s * 1e6)) }))
  return (
    <div className="longexp">
      {mode === 'long' ? (
        <>
          <Segmented<string> label="Long exposure time" value={PRESETS.includes(Math.round(seconds * 10) / 10) ? String(Math.round(seconds * 10) / 10) : ''} onChange={(v) => void setExposure(parseFloat(v))}
            options={PRESETS.map((p) => ({ id: String(p), label: label(p) }))} />
          <p className="hint-text">One picture every {label(seconds)}, stretched so faint stars show. Use it to find stars for a plate solve, or to frame a dim object. The mount keeps tracking; a longer exposure shows fainter stars but trails if the tracking drifts.</p>
          <div className="btnrow">
            <button type="button" className="grow" disabled={!idle || busy} onClick={() => void run(() => api('POST', '/capture/single', { format: 'fits' }))}>Keep the next picture (FITS)</button>
          </div>
        </>
      ) : (
        <p className="hint-text">Short exposures, many pictures a second: for the Sun, the Moon and the planets. Choose <b>Long</b> next to the record button for stars.</p>
      )}
      <ErrorLine error={err} />
    </div>
  )
}

/** A bar on the picture while a long exposure runs: how far into this picture, and how long ago the last one came. */
export function ExposureProgress({ status }: { status: Status | null }) {
  const [mode] = useExposureMode()
  const cam = status?.camera
  const exp = cam?.controls.find((c) => c.id === 'exposure_us')
  const lastFrames = useRef<number | undefined>(undefined)
  const arrived = useRef(Date.now())
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t) }, [])
  if (cam?.frames !== lastFrames.current) { lastFrames.current = cam?.frames; arrived.current = Date.now() }
  if (mode !== 'long' || !cam || !exp || exp.value < 1e6) return null
  const total = exp.value / 1e6
  const into = Math.min(total, (Date.now() - arrived.current) / 1000)
  return (
    <div className="exp-progress" role="status" aria-live="off" data-testid="exposure-progress">
      <div className="exp-bar"><div style={{ width: `${(100 * into) / total}%` }} /></div>
      <span>{into >= total ? 'Waiting for the picture…' : `Exposing ${into.toFixed(0)} of ${label(total)}`}</span>
    </div>
  )
}

/** Video or Long, beside the record control on every tab. Switching sets the exposure and the stretch of the mode (see exposureMode.ts). */
export function ModeSwitch({ status }: { status: Status | null }) {
  const [mode, setMode] = useExposureMode()
  const [stretch] = useStretch()
  const exp = status?.camera?.controls.find((c) => c.id === 'exposure_us')
  const idle = status?.capture.state === 'idle'
  if (!exp) return null
  const opt = (id: 'video' | 'long', text: string, name: string) => (
    <button type="button" role="radio" aria-checked={mode === id} aria-label={name} className={mode === id ? 'on' : ''} disabled={!idle} onClick={() => setMode(id, exp.value, stretch)}>{text}</button>
  )
  return (
    <div className="seg mode-seg" role="radiogroup" aria-label="Exposure mode" data-tour="exposure-mode">
      {opt('video', 'Video', 'Video')}
      {opt('long', 'Long', 'Long exposure')}
    </div>
  )
}

/** How far into the picture being exposed (0 to 1), for the ring on the record control; null in video mode or for short exposures. */
export function useExposureFraction(status: Status | null): number | null {
  const [mode] = useExposureMode()
  const cam = status?.camera
  const exp = cam?.controls.find((c) => c.id === 'exposure_us')
  const lastFrames = useRef<number | undefined>(undefined)
  const arrived = useRef(Date.now())
  const [, tick] = useState(0)
  const on = mode === 'long' && !!exp && exp.value >= 1e6
  useEffect(() => { if (!on) return; const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t) }, [on])
  if (cam?.frames !== lastFrames.current) { lastFrames.current = cam?.frames; arrived.current = Date.now() }
  if (!on || !exp) return null
  return Math.min(1, (Date.now() - arrived.current) / exp.value * 1000)
}
