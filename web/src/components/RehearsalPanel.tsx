import { useState } from 'react'
import { api, Status } from '../api'
import { ErrorLine, Segmented, useAction } from './ui'

type Mode = 'total' | 'annular' | 'partial'
const TOTALITY = ['60', '120', '240', '360'] as const
const DEPTH = ['10', '30', '60', '90'] as const
const SPEED = ['1', '5', '10', '30', '60'] as const

/** The simulator's geometry: the Moon covers the whole Sun for this share of the time from first to last contact (see `eclipse_rehearsal` in the engine). */
const SPAN = 0.1 / 2.1
const SPAN_ANNULAR = 0.05 / 1.95 // the Moon (0.95 of the Sun's radius) is wholly inside the Sun for this share
const LEAD = 20, TAIL = 40, PARTIAL_S = 1800

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const PHASE: Record<string, string> = { lead: 'Before first contact', partial: 'Partial phase, the Moon is moving onto the Sun', totality: 'Totality', annular: 'Annular: the Moon is inside the Sun, a ring is left', partial_out: 'Partial phase, the Moon is leaving', tail: 'The Moon has gone: the end is being seen' }

/**
 * Rehearse an eclipse: the simulated Moon crosses the simulated Sun at the pace of a real eclipse, or faster, and the real tracker, guider, Moon model,
 * chip, checklist and debug trace all run on it as they would on the day. The Moon moves at one pace from first to last contact, as the real one does,
 * so a long totality has long partial phases around it, and the speed shortens the whole of it.
 */
export function RehearsalPanel({ status }: { status: Status | null }) {
  const { err, run } = useAction()
  const [mode, setMode] = useState<Mode>('total')
  const [tot, setTot] = useState<(typeof TOTALITY)[number]>('240')
  const [depth, setDepth] = useState<(typeof DEPTH)[number]>('30')
  const [speed, setSpeed] = useState<(typeof SPEED)[number]>('10')
  const r = status?.rehearsal
  const sim = status?.camera?.driver === 'simulator'
  const why = !status?.camera ? 'Open the simulated solar camera (Camera tab) to rehearse: a rehearsal moves the simulated Moon over the simulated Sun.' : !sim ? 'A rehearsal drives the simulated camera. Close this camera and open the Simulated solar camera to rehearse.' : null
  const sp = parseInt(speed, 10)
  const scenario = mode === 'total' ? parseInt(tot, 10) / SPAN : mode === 'annular' ? parseInt(tot, 10) / SPAN_ANNULAR : PARTIAL_S
  const wall = LEAD + scenario / sp + TAIL
  const start = () => run(() => api('POST', '/eclipse/rehearsal', { action: 'start', mode, totality_s: parseInt(tot, 10), depth_pct: parseInt(depth, 10), speed: sp }))
  return (
    <div className="rehearsal">
      <h3>Rehearse an eclipse</h3>
      {r ? (
        <div role="status" aria-live="polite">
          <p><b>{PHASE[r.phase] ?? r.phase}</b> · {r.mode === 'total' ? `a total eclipse, ${Math.round((r.totality_s ?? 0) / 60 * 10) / 10} min of totality` : r.mode === 'annular' ? `an annular eclipse, ${Math.round((r.totality_s ?? 0) / 60 * 10) / 10} min of ring` : `a partial eclipse, ${r.depth_pct}% at the middle`} · {r.speed}× · {mmss(Math.max(0, r.wall_total_s - r.wall_elapsed_s))} left</p>
          <div className="focuser-bar" aria-hidden="true"><div style={{ width: `${Math.min(100, (r.wall_elapsed_s / r.wall_total_s) * 100)}%` }} /></div>
          <button type="button" className="wide danger" onClick={() => run(() => api('POST', '/eclipse/rehearsal', { action: 'stop' }))}>Stop the rehearsal</button>
        </div>
      ) : (
        <>
          <Segmented<Mode> label="Kind of eclipse" value={mode} onChange={setMode} disabled={!!why} options={[{ id: 'total', label: 'Total' }, { id: 'annular', label: 'Annular' }, { id: 'partial', label: 'Partial' }]} />
          {mode !== 'partial'
            ? <Segmented label={mode === 'annular' ? 'The ring lasts' : 'Totality lasts'} value={tot} onChange={setTot} disabled={!!why} options={TOTALITY.map((t) => ({ id: t, label: `${parseInt(t, 10) / 60} min` }))} />
            : <Segmented label="Covers at the middle" value={depth} onChange={setDepth} disabled={!!why} options={DEPTH.map((d) => ({ id: d, label: `${d}%` }))} />}
          <Segmented label="Speed" value={speed} onChange={setSpeed} disabled={!!why} options={SPEED.map((x) => ({ id: x, label: `${x}×` }))} />
          <p className="hint-text">It takes about {Math.round(wall / 60)} min at this speed{mode !== 'partial' ? `: the Moon moves at one pace, as the real one does, so ${parseInt(tot, 10) / 60} min of ${mode === 'annular' ? 'ring' : 'totality'} has about ${Math.round(scenario / 60)} min between first and last contact` : ''}. The chip, the checklist and the debug trace work as on the day.</p>
          <button type="button" className="wide" disabled={!!why} aria-describedby={why ? 'reh-why' : undefined} onClick={start}>Start the rehearsal</button>
          {why && <p className="gate-why hint-text" id="reh-why" role="note">{why}</p>}
        </>
      )}
      <ErrorLine error={err} />
    </div>
  )
}
