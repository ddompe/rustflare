import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { ErrorLine, useAction } from './ui'

interface Found { driver: string; id: string; name: string }

export const CAP: Record<string, string> = { closed: 'Closed', open: 'Open', moving: 'Moving…', stuck: 'Stuck: it did not get there', unknown: 'Unknown' }

/**
 * The flat cover on the Camera tab: connect one and see where its cap is. The cap and light buttons are on the picture: once a cover is connected a Flat
 * cover button appears in the rail (FlatCoverCard). Nothing moves by itself.
 */
export function FlatCoverPanel({ status }: { status: Status | null }) {
  const c = status?.flat_cover ?? null
  const { err, run } = useAction()
  const [list, setList] = useState<Found[]>([])
  const [sel, setSel] = useState('')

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

  const moving = c.cap === 'moving' || c.target_open != null
  return (
    <div className="flatcover">
      {c.driver === 'gemini' && <p className="hint-text" role="note">This driver for the Gemini flip-flat has been tried on one unit only. Watch the first moves.</p>}
      <p className="hint-text" aria-live="polite">
        Cap: <b>{moving && c.target_open != null ? (c.target_open ? 'Opening…' : 'Closing…') : CAP[c.cap] ?? c.cap}</b>
        {c.has_light && <> · light <b>{c.light_on ? 'on' : 'off'}</b>{c.brightness != null ? <> ({c.brightness} of {c.brightness_max})</> : null}</>}
      </p>
      <p className="hint-text">The cap and light buttons are in the rail beside the picture (Flat cover).</p>
      <div className="btnrow tight">
        <button type="button" className="quiet" onClick={() => run(() => api('POST', '/flat-cover/disconnect'))}>Disconnect</button>
      </div>
      <ErrorLine error={err} />
    </div>
  )
}
