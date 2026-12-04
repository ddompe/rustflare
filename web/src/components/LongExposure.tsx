import { useEffect, useRef, useState } from 'react'
import { api, Status } from '../api'
import { useExposureMode } from '../exposureMode'
import { useStretch } from '../stretch'
import { ErrorLine, Segmented, useAction } from './ui'

const PRESETS = [2, 5, 10, 20, 30, 60]
const label = (s: number) => (s >= 1 ? `${Number.isInteger(s) ? s : s.toFixed(1)} s` : `${Math.round(s * 1000)} ms`)

/** Video or long exposure, with the presets of the long one, a button to keep the picture as a FITS file, and what it is for. */
export function LongExposure({ status }: { status: Status | null }) {
  const [mode, setMode] = useExposureMode()
  const [stretch] = useStretch()
  const { err, busy, run } = useAction()
  const cam = status?.camera
  const exp = cam?.controls.find((c) => c.id === 'exposure_us')
  if (!cam || !exp) return null
  const seconds = exp.value / 1e6
  const idle = status?.capture.state === 'idle'
  const setExposure = (s: number) => run(() => api('PUT', '/camera/control', { id: 'exposure_us', value: Math.min(exp.max, Math.max(exp.min, s * 1e6)) }))
  return (
    <div className="longexp" data-tour="exposure-mode">
      <Segmented<'video' | 'long'> label="Exposure mode" value={mode} onChange={(m) => setMode(m, exp.value, stretch)}
        options={[{ id: 'video', label: 'Video' }, { id: 'long', label: 'Long exposure' }]} />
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
        <p className="hint-text">Short exposures, many pictures a second: for the Sun, the Moon and the planets. Choose <b>Long exposure</b> for stars.</p>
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
