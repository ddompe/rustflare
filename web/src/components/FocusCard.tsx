import { useState } from 'react'
import { api, Status } from '../api'
import { useCard } from '../pictureCard'
import { ErrorLine, Segmented, useAction } from './ui'
import { PictureCard } from './PictureCard'

const STEPS = ['10', '50', '200', '1000'] as const

/** The focuser (ZWO EAF) on the stage: where it is and small moves in and out, with Stop. The rest (autofocus, saved position, settings) is on the Focus tab. */
export function FocusCard({ status }: { status: Status | null }) {
  const [open, , closeIt] = useCard('focus')
  const { err, run } = useAction()
  const [step, setStep] = useState<(typeof STEPS)[number]>('50')
  if (!open) return null
  const f = status?.focuser ?? null
  const recording = !!status && status.capture.state !== 'idle'
  const off = !f ? 'No focuser is connected (Focus tab).' : recording ? 'The focuser does not move while a recording runs.' : f.hand_control ? 'The focuser is being turned with its hand controller.' : null
  const n = parseInt(step, 10)
  const move = (by: number) => run(() => api('POST', '/focuser/move', { by }))
  const halt = f?.moving ? <button type="button" className="danger solve-stop" onClick={() => run(() => api('POST', '/focuser/halt'))}>Stop</button> : null
  return (
    <PictureCard id="focus" home="left" title="Focuser" testId="focus-card" onClose={closeIt} extra={halt}>
      {f && (
        <output className="focus-pos" aria-live="polite"><b>{f.position}</b> of {f.max_step}{f.moving ? <span className="muted"> · moving{f.target != null ? ` to ${f.target}` : ''}…</span> : null}</output>
      )}
      <Segmented label="Focuser step" value={step} onChange={setStep} options={STEPS.map((s) => ({ id: s, label: s }))} />
      <div className="btnrow tight">
        <button type="button" className="grow" disabled={!!off || (f?.position ?? 0) <= 0} aria-label={`Move ${n} steps down`} onClick={() => move(-n)}>− {n}</button>
        <button type="button" className="grow" disabled={!!off || (f != null && f.position >= f.max_step)} aria-label={`Move ${n} steps up`} onClick={() => move(n)}>+ {n}</button>
        <button type="button" className="danger" disabled={!f?.moving} onClick={() => run(() => api('POST', '/focuser/halt'))}>Stop</button>
      </div>
      {off && <p className="gate-why hint-text" role="note">{off}</p>}
      <ErrorLine error={err} />
    </PictureCard>
  )
}
