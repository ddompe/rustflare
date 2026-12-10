import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { ErrorLine, useAction } from './ui'

interface Found { driver: string; id: string; name: string }

const CAP: Record<string, string> = { closed: 'Closed', open: 'Open', moving: 'Moving…', stuck: 'Stuck: it did not get there', unknown: 'Unknown' }

/**
 * The flat cover on the Camera tab: connect one, open or close its cap, and switch its flat light. Nothing moves by itself, and neither the cap
 * nor the light changes while a recording runs: the buttons are greyed with the reason written under them.
 */
export function FlatCoverPanel({ status }: { status: Status | null }) {
  const c = status?.flat_cover ?? null
  const { err, run } = useAction()
  const recording = !!status && status.capture.state !== 'idle'
  const [list, setList] = useState<Found[]>([])
  const [sel, setSel] = useState('')
  const [level, setLevel] = useState<string | null>(null)

  const rescan = () => run(async () => {
    const l = await api<Found[]>('GET', '/flat-covers')
    setList(l)
    setSel((cur) => (cur && l.some((d) => `${d.driver}|${d.id}` === cur) ? cur : l.length ? (([d]) => `${d.driver}|${d.id}`)([l.find((d) => d.driver !== 'simulator') ?? l[0]]) : ''))
  })
  const missing = !c
  useEffect(() => { if (missing) rescan() }, [missing]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) {
    return (
      <div>
        <p className="hint-text">No flat cover is connected. A Gemini flip-flat is on a USB serial port: choose its port and connect (it beeps as it restarts; the cap does not move). A port that is not a flip-flat is refused.</p>
        <div className="field">
          <label htmlFor="cover-pick">Flat cover</label>
          <select id="cover-pick" value={sel} onChange={(e) => setSel(e.target.value)}>
            {list.length === 0 && <option value="">no flat covers found</option>}
            {list.map((d) => <option key={d.driver + d.id} value={`${d.driver}|${d.id}`}>{d.name} [{d.driver}]</option>)}
          </select>
        </div>
        <div className="btnrow">
          <button type="button" onClick={rescan}>Rescan</button>
          <button type="button" className="primary grow" disabled={!sel} onClick={() => { const [driver, id] = sel.split('|'); run(() => api('POST', '/flat-cover/connect', { driver, id })) }}>Connect flat cover</button>
        </div>
        <ErrorLine error={err} />
      </div>
    )
  }

  const off = recording ? 'The flat cover does not move and its light does not change while a recording runs: it would spoil the frames being taken. Stop the recording first.' : null
  const moving = c.cap === 'moving' || c.target_open != null
  const shown = level ?? String(c.brightness ?? '')
  return (
    <div className="flatcover">
      {c.driver === 'gemini' && <p className="hint-text" role="note">Beta: this driver for the Gemini flip-flat has been tried on one unit only. Watch the first moves.</p>}
      <p className="hint-text" aria-live="polite">
        Cap: <b>{moving && c.target_open != null ? (c.target_open ? 'Opening…' : 'Closing…') : CAP[c.cap] ?? c.cap}</b>
        {c.has_light && <> · light <b>{c.light_on ? 'on' : 'off'}</b>{c.brightness != null ? <> ({c.brightness} of {c.brightness_max})</> : null}</>}
      </p>
      <div className="btnrow tight" role="group" aria-label="Cap">
        <button type="button" className={c.cap === 'open' ? 'primary' : undefined} aria-pressed={c.cap === 'open'} disabled={!!off || moving} aria-describedby={off ? 'cover-why' : undefined} onClick={() => run(() => api('POST', '/flat-cover/cap', { open: true }))}>Open cap</button>
        <button type="button" className={c.cap === 'closed' ? 'primary' : undefined} aria-pressed={c.cap === 'closed'} disabled={!!off || moving} aria-describedby={off ? 'cover-why' : undefined} onClick={() => run(() => api('POST', '/flat-cover/cap', { open: false }))}>Close cap</button>
      </div>
      {c.has_light && (
        <>
          <div className="btnrow tight" role="group" aria-label="Flat light">
            <button type="button" className={c.light_on ? 'primary' : undefined} aria-pressed={c.light_on} disabled={!!off} aria-describedby={off ? 'cover-why' : undefined} onClick={() => run(() => api('POST', '/flat-cover/light', { on: !c.light_on }))}>{c.light_on ? 'Light off' : 'Light on'}</button>
          </div>
          <div className="field">
            <label htmlFor="cover-level">Brightness (0 to {c.brightness_max})</label>
            <input id="cover-level" className="num" inputMode="numeric" disabled={!!off} value={shown}
              onChange={(e) => setLevel(e.target.value)}
              onBlur={() => { const v = parseInt(level ?? '', 10); if (!Number.isNaN(v)) run(() => api('POST', '/flat-cover/light', { brightness: Math.min(c.brightness_max, Math.max(0, v)) })); setLevel(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
          </div>
        </>
      )}
      {off && <p className="gate-why hint-text" id="cover-why" role="note">{off}</p>}
      <div className="btnrow tight">
        <button type="button" className="quiet" onClick={() => run(() => api('POST', '/flat-cover/disconnect'))}>Disconnect</button>
      </div>
      <ErrorLine error={err} />
    </div>
  )
}
