import { useEffect } from 'react'
import { api, Status } from '../api'
import { useCard } from '../pictureCard'
import { ErrorLine, useAction } from './ui'
import { PictureCard } from './PictureCard'

/**
 * The filter wheel on the stage: one button per slot, named as the owner named them. Its rail button exists only while a wheel is connected; the
 * connection, the names and the slot count are on the Camera tab. The wheel does not turn while a recording runs (a frame taken during the turn is
 * spoiled), and says why.
 */
export function FilterWheelCard({ status }: { status: Status | null }) {
  const [open, , closeIt] = useCard('filterwheel')
  const { err, run } = useAction()
  const w = status?.filter_wheel ?? null
  // a wheel that is gone takes its card with it
  useEffect(() => { if (open && !w) closeIt() }, [open, w]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !w) return null
  const recording = !!status && status.capture.state !== 'idle'
  const off = recording ? 'The filter wheel does not turn while a recording runs: it would spoil the frames being taken. Stop the recording first.' : null
  return (
    <PictureCard id="filterwheel" home="left" title="Filter wheel" testId="filterwheel-card" onClose={closeIt}>
      <p className="hint-text" aria-live="polite" title={w.identity ? `Serial ${w.identity}` : undefined}>
        {w.moving ? <>Turning{w.target != null ? <> to <b>{w.filters[w.target]}</b></> : ''}…</> : <>In the light path: <b>{w.filter ?? '?'}</b> (slot {(w.position ?? 0) + 1} of {w.slots})</>}
      </p>
      <div className="btnrow tight wrap" role="group" aria-label="Filters">
        {w.filters.map((f, i) => (
          <button key={i} type="button" className={w.position === i ? 'primary' : undefined} aria-pressed={w.position === i} disabled={!!off || w.moving} aria-describedby={off ? 'efw-why' : undefined} onClick={() => run(() => api('POST', '/filter-wheel/select', { slot: i }))}>{f}</button>
        ))}
      </div>
      {off && <p className="gate-why hint-text" id="efw-why" role="note">{off}</p>}
      {w.stuck && (
        <div role="alert">
          <p className="hint-text">The wheel has not said it arrived after 15 s. Reconnect it: it turns to find its reference, then the filters can be chosen again.</p>
          <div className="btnrow tight">
            <button type="button" className="primary grow" onClick={() => run(async () => { await api('POST', '/filter-wheel/close'); await api('POST', '/filter-wheel/open', { driver: w.driver, id: w.id }) })}>Reconnect filter wheel</button>
          </div>
        </div>
      )}
      <ErrorLine error={err} />
    </PictureCard>
  )
}
