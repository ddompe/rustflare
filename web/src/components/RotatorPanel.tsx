import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { openCard } from '../pictureCard'
import { ErrorLine, useAction } from './ui'
import { Term } from './Term'

interface Found { driver: string; id: string; name: string }

/**
 * The rotator on the Camera tab: find one, connect, disconnect, reconnect, and give it a name. This is the place for detection; once a rotator is
 * connected a Rotator button appears in the rail beside the picture and opens its dial. Nothing turns from here, and a rotator that is unplugged
 * is found again by itself (by its serial number).
 */
export function RotatorPanel({ status }: { status: Status | null }) {
  const r = status?.rotator ?? null
  const { err, run } = useAction()
  const [list, setList] = useState<Found[]>([])
  const [sel, setSel] = useState('')
  const [label, setLabel] = useState('')
  const [scanned, setScanned] = useState(false)
  useEffect(() => { setLabel(r?.label ?? '') }, [r?.identity, r?.label]) // eslint-disable-line react-hooks/exhaustive-deps

  const rescan = () => run(async () => {
    const l = await api<Found[]>('GET', '/rotators')
    setList(l)
    setScanned(true)
    setSel((cur) => (cur && l.some((d) => `${d.driver}|${d.id}` === cur) ? cur : l.length ? (([d]) => `${d.driver}|${d.id}`)([l.find((d) => d.driver !== 'simulator') ?? l[0]]) : ''))
  })
  const missing = !r
  useEffect(() => { if (missing) rescan() }, [missing]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!r) {
    return (
      <div>
        <p className="hint-text">A <Term id="rotator">rotator</Term> (a ZWO CAA camera angle adjuster) is found through ZWO's library when it is plugged in. Once it is connected a Rotator button appears beside the picture.</p>
        <div className="field">
          <label htmlFor="rot-pick">Rotator</label>
          <select id="rot-pick" value={sel} onChange={(e) => setSel(e.target.value)}>
            {list.length === 0 && <option value="">{scanned ? 'no rotators found' : 'looking…'}</option>}
            {list.map((d) => <option key={d.driver + d.id} value={`${d.driver}|${d.id}`}>{d.name} [{d.driver}]</option>)}
          </select>
        </div>
        {scanned && list.length === 0 && <p className="hint-text" role="note">None found. Plug it in and press Rescan.</p>}
        <div className="btnrow">
          <button type="button" onClick={rescan}>Rescan</button>
          <button type="button" className="primary grow" disabled={!sel} onClick={() => { const [driver, id] = sel.split('|'); run(() => api('POST', '/rotator/open', { driver, id })) }}>Connect rotator</button>
        </div>
        <ErrorLine error={err} />
      </div>
    )
  }

  return (
    <div className="rotator-panel">
      {r.driver === 'caa' && <p className="hint-text" role="note">Beta: this driver for the ZWO CAA has not been tried on a real unit yet. Watch the first turns and tell us how it went.</p>}
      <p className="hint-text" aria-live="polite" title={r.identity ? `Serial ${r.identity}: the sky angle and direction are kept for this rotator, on any USB port` : undefined}>
        {r.name}{r.firmware ? <> · firmware {r.firmware}</> : null}: {r.moving ? <>turning{r.target_deg != null ? <> to {r.target_deg.toFixed(1)}°</> : ''}…</> : <>at <b>{r.sky_pa_deg.toFixed(1)}°</b> sky angle (rotator {r.angle_deg.toFixed(1)}°)</>}
      </p>
      {r.stuck && (
        <div role="alert">
          <p className="hint-text">The rotator has not said it arrived. Halt it, or reconnect it.</p>
          <div className="btnrow tight">
            <button type="button" className="grow" onClick={() => run(() => api('POST', '/rotator/halt'))}>Halt rotator</button>
            <button type="button" className="primary grow" onClick={() => run(async () => { await api('POST', '/rotator/close'); await api('POST', '/rotator/open', { driver: r.driver, id: r.id }) })}>Reconnect rotator</button>
          </div>
        </div>
      )}
      <div className="field">
        <label htmlFor="rot-label">Name</label>
        <input id="rot-label" maxLength={24} value={label} placeholder={r.name} onChange={(e) => setLabel(e.target.value)} onBlur={() => { if ((r.label ?? '') !== label.trim()) run(() => api('PUT', '/rotator/settings', { label })) }} />
      </div>
      <div className="btnrow tight">
        <button type="button" className="grow" onClick={() => openCard('rotator')}>Open the dial</button>
        <button type="button" className="quiet" onClick={() => run(() => api('POST', '/rotator/close'))}>Disconnect</button>
      </div>
      <ErrorLine error={err} />
    </div>
  )
}
