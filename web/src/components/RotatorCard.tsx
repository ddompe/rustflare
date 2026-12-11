import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { useCard } from '../pictureCard'
import { ErrorLine, Switch, useAction } from './ui'
import { PictureCard } from './PictureCard'

const STEPS = [-90, -10, -1, 1, 10, 90] as const

const norm = (d: number) => ((d % 360) + 360) % 360
const fmt = (d: number) => `${norm(d).toFixed(1)}°`

/** The compass: 0 at the top, clockwise, the needle at the sky angle. Pressing it puts the angle under the pointer into the Go to field. */
function Dial({ sky, onPick }: { sky: number; onPick: (deg: number) => void }) {
  const ticks = Array.from({ length: 12 }, (_, i) => i * 30)
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
    if (dx === 0 && dy === 0) return
    onPick(Math.round(norm((Math.atan2(dx, -dy) * 180) / Math.PI)))
  }
  return (
    <svg className="rot-dial" viewBox="-60 -60 120 120" role="img" aria-label={`Rotator dial at ${fmt(sky)}`} onClick={pick}>
      <circle r="54" className="rot-ring" />
      {ticks.map((t) => (
        <g key={t} transform={`rotate(${t})`}>
          <line y1="-54" y2={t % 90 === 0 ? -44 : -49} className="rot-tick" />
          {t % 90 === 0 && <text y="-34" textAnchor="middle" className="rot-num" transform={`rotate(${-t} 0 -34)`}>{t}</text>}
        </g>
      ))}
      <g transform={`rotate(${norm(sky)})`}>
        <path d="M0 -46 L6 0 L-6 0 Z" className="rot-needle" />
        <path d="M0 40 L4 0 L-4 0 Z" className="rot-tail" />
      </g>
      <circle r="4" className="rot-hub" />
    </svg>
  )
}

/**
 * The rotator (ZWO CAA) on the stage: the sky angle on a dial and as a number, step buttons, Go to angle, Halt, the direction and the sky angle the
 * picture is at now. Its rail button exists only while a rotator is connected; the connection itself is on the Camera tab. The rotator does not turn
 * while a recording runs (it would spoil the frames), and says why; Halt always works.
 */
export function RotatorCard({ status }: { status: Status | null }) {
  const [open, , closeIt] = useCard('rotator')
  const { err, run } = useAction()
  const r = status?.rotator ?? null
  const [to, setTo] = useState('')
  const [sync, setSync] = useState('')
  // a rotator that is gone takes its card with it (and the card does not come back by itself when it does)
  useEffect(() => { if (open && !r) closeIt() }, [open, r]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !r) return null
  const recording = !!status && status.capture.state !== 'idle'
  const from = r.target_deg ?? r.angle_deg
  const off = recording ? 'The rotator does not turn while a recording runs: it would spoil the frames being taken. Stop the recording first.' : r.hand_control ? 'The rotator is being turned with its hand control.' : r.stuck ? 'The rotator has not said it arrived. Halt it, or disconnect and connect it again on the Camera tab.' : null
  const reachable = (by: number) => from + by >= r.min_deg - 0.05 && from + by <= r.max_deg + 0.05
  const toNum = parseFloat(to)
  const target = r.target_deg != null ? norm(r.target_deg + r.offset_deg) : null
  const halt = r.moving ? <button type="button" className="danger solve-stop" onClick={() => run(() => api('POST', '/rotator/halt'))}>Halt</button> : null
  return (
    <PictureCard id="rotator" home="left" title={r.label ?? 'Rotator'} label="Rotator" testId="rotator-card" onClose={closeIt} extra={halt}>
      <div className="rot-top">
        <Dial sky={r.sky_pa_deg} onPick={(d) => setTo(String(d))} />
        <output className="rot-read" aria-live="polite" data-testid="rotator-angle">
          <b>{fmt(r.sky_pa_deg)}</b>
          <span className="muted"> sky angle</span>
          <span className="muted rot-sub">{r.moving ? <>turning{target != null ? <> to {fmt(target)}</> : ''}…</> : <>rotator {fmt(r.angle_deg)}</>}</span>
        </output>
      </div>
      <div className="rot-steps" role="group" aria-label="Turn by">
        {STEPS.map((s) => (
          <button key={s} type="button" disabled={!!off || !reachable(s)} aria-label={`Turn by ${s} degrees`} onClick={() => run(() => api('POST', '/rotator/move', { by: s }))}>{s < 0 ? '−' : '+'}{Math.abs(s)}</button>
        ))}
      </div>
      <form className="rot-go" onSubmit={(e) => { e.preventDefault(); if (Number.isFinite(toNum)) run(() => api('POST', '/rotator/move', { sky: norm(toNum) })) }}>
        <label htmlFor="rot-to">Angle (degrees)</label>
        <input id="rot-to" type="number" inputMode="decimal" step="0.1" min={0} max={360} value={to} placeholder={r.sky_pa_deg.toFixed(1)} onChange={(e) => setTo(e.target.value)} />
        <button type="submit" className="primary" disabled={!!off || !Number.isFinite(toNum)}>Go to angle</button>
        <button type="button" className="danger" disabled={!r.moving} onClick={() => run(() => api('POST', '/rotator/halt'))}>Halt</button>
      </form>
      {off && <p className="gate-why hint-text" role="note">{off}</p>}
      {r.reverse != null && <Switch checked={r.reverse} disabled={r.moving} label="Reverse direction" hint="Check which way the picture turns after changing it, and set the sky angle again." onChange={(v) => run(() => api('PUT', '/rotator/settings', { reverse: v }))} />}
      <details className="rot-sync">
        <summary>Set sky angle…</summary>
        <form onSubmit={(e) => { e.preventDefault(); const v = parseFloat(sync); if (Number.isFinite(v)) run(async () => { await api('POST', '/rotator/sync', { sky: norm(v) }); setSync('') }) }}>
          <p className="hint-text">Tell the app which sky position angle the picture is at right now (nothing turns). It is kept for this rotator and written into every recording.</p>
          <label htmlFor="rot-sync">Sky angle now (degrees)</label>
          <div className="btnrow tight">
            <input id="rot-sync" type="number" inputMode="decimal" step="0.1" min={0} max={360} value={sync} onChange={(e) => setSync(e.target.value)} />
            <button type="submit" disabled={r.moving || !Number.isFinite(parseFloat(sync))}>Set sky angle</button>
          </div>
        </form>
      </details>
      <ErrorLine error={err} />
    </PictureCard>
  )
}
