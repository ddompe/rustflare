import { useEffect, useRef, useState } from 'react'
import { api, reportError, Status } from '../api'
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
          <p className="hint-text">Press <b>Expose</b> (the record button) for one {label(seconds)} picture, stretched so faint stars show. Use it to find stars for a plate solve, or to frame a dim object. The mount keeps tracking; a longer exposure shows fainter stars but trails if the tracking drifts.</p>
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

/** How far into the exposure the camera is, while one runs (long exposure mode, after Expose): seconds in and the whole exposure; otherwise null. */
export function useExposureProgress(status: Status | null): { into: number; total: number } | null {
  const cam = status?.camera
  const exp = cam?.controls.find((c) => c.id === 'exposure_us')
  const exposing = !!cam?.exposing
  const since = useRef(Date.now())
  const was = useRef(false)
  const [, tick] = useState(0)
  if (exposing && !was.current) since.current = Date.now()
  was.current = exposing
  useEffect(() => { if (!exposing) return; const t = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(t) }, [exposing])
  if (!exposing || !exp) return null
  const total = exp.value / 1e6
  return { into: Math.min(total, (Date.now() - since.current) / 1000), total }
}

/** The bar's content, for the Exposure widget on the stage. */
export function ExposureBar({ p }: { p: { into: number; total: number } }) {
  return (
    <div className="exp-progress-body" role="status" aria-live="off" data-testid="exposure-progress">
      <div className="exp-bar"><div style={{ width: `${(100 * p.into) / p.total}%` }} /></div>
      <span>{p.into >= p.total ? 'Waiting for the picture…' : `Exposing ${p.into.toFixed(0)} of ${label(p.total)}`}</span>
    </div>
  )
}

/** Video or Long, beside the record control on every tab. Switching sets the exposure and the stretch of the mode (see exposureMode.ts). */
export function ModeSwitch({ status }: { status: Status | null }) {
  const [mode, setMode] = useExposureMode()
  const [stretch] = useStretch()
  const exp = status?.camera?.controls.find((c) => c.id === 'exposure_us')
  const idle = status?.capture.state === 'idle'
  // the server follows this browser's choice (it is off after a camera is opened, and another browser may have changed it)
  const want = mode === 'long'
  const have = status?.camera?.manual_exposure
  const sent = useRef<boolean | null>(null)
  useEffect(() => {
    if (!status?.camera || have === undefined || have === want || !idle) { if (have === want) sent.current = null; return }
    if (sent.current === want) return
    sent.current = want
    api('PUT', '/camera/manual-exposure', { enabled: want }).catch((e) => { reportError(e, 'Long exposure mode'); if (want) setMode('video') })
  }, [want, have, idle, !!status?.camera]) // eslint-disable-line react-hooks/exhaustive-deps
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

