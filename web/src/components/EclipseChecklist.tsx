import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { clockNote } from '../mountclock'
import { useSetting } from '../settings'

interface Next { found: boolean; kind?: 'partial' | 'total' | 'annular'; c1?: number; c2?: number | null; max?: number; c3?: number | null; c4?: number; totality_s?: number | null; magnitude?: number; obscuration?: number; sun_altitude_deg?: number; accuracy_s?: number; now?: number; searched_days?: number }

const two = (n: number) => String(n).padStart(2, '0')
/** A time as the browser's own clock reads it, with the date, and in UTC: the clock of a travelling owner is not the site's. */
function when(unix: number): string {
  const d = new Date(unix * 1000)
  const local = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
  const off = -d.getTimezoneOffset()
  const tz = `UTC${off >= 0 ? '+' : '-'}${Math.floor(Math.abs(off) / 60)}${Math.abs(off) % 60 ? ':' + two(Math.abs(off) % 60) : ''}`
  return `${local} (${tz}), ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} UTC`
}
const span = (s: number) => `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`

type Item = { key: string; state: 'ok' | 'todo' | 'info'; text: string }

/**
 * The next eclipse at the site, with its contact times (good to about a minute), and a checklist: what the app can check itself (site, clock, profile,
 * optics, tracking, mode, trace) and what only the owner can (the filter, the exposure plan, space, power). The ticks are kept on the Pi.
 */
export function EclipseChecklist({ status }: { status: Status | null }) {
  const [next, setNext] = useState<Next | null>(null)
  const [why, setWhy] = useState('')
  const site = status?.site
  useEffect(() => {
    let live = true
    setWhy('')
    if (!site) { setNext(null); return }
    api<Next>('GET', '/eclipse/next?days=1500').then((n) => { if (live) setNext(n) }).catch((e: Error) => { if (live) setWhy(e.message) })
    return () => { live = false }
  }, [site?.latitude, site?.longitude]) // eslint-disable-line react-hooks/exhaustive-deps
  const [ticks, setTicks] = useSetting<Record<string, boolean>>('eclipse.checklist', {})
  const tick = (k: string) => setTicks({ ...ticks, [k]: !ticks[k] })

  const sunProfile = status?.profile === 'sun_white' || status?.profile === 'sun_ha'
  const clock = status ? clockNote(status) : null
  const mountSite = status?.mount?.site_time
  const items: Item[] = [
    { key: 'site', state: site ? 'ok' : 'todo', text: site ? 'The site is set.' : 'Set the site (More, Site): the times below and the check against the ephemeris need it.' },
    { key: 'clock', state: status?.mount ? (mountSite && !clock ? 'ok' : 'todo') : 'info', text: status?.mount ? (clock ?? (mountSite ? "The mount's clock and place match the Pi's." : 'The mount has not been asked for its clock yet (Aim, Mount time and place).')) : "No mount is connected: the Pi's clock is used. Check it is right." },
    { key: 'profile', state: sunProfile ? 'ok' : 'todo', text: sunProfile ? 'The profile is a Sun profile.' : 'Choose a Sun profile (Camera, What are you imaging): the Moon is only fitted across the Sun.' },
    { key: 'optics', state: status?.optics.effective_focal_mm && status.optics.pixel_size_um ? 'ok' : 'todo', text: status?.optics.effective_focal_mm && status.optics.pixel_size_um ? "The optical setup gives the Sun's size." : "Set the optical setup (More, Optical setup): the Sun's size in the picture is what the Moon is fitted against." },
    { key: 'camera', state: status?.camera ? 'ok' : 'todo', text: status?.camera ? 'The camera is open.' : 'Open the camera.' },
    { key: 'tracking', state: status?.guiding.state === 'guiding' ? 'ok' : 'todo', text: status?.guiding.state === 'guiding' ? 'The Sun is held in the picture.' : 'Track the Sun and press Hold position (Track): through totality the model carries on, but only if it was holding the Sun before.' },
    { key: 'mode', state: status?.eclipse_settings?.mode === 'off' ? 'todo' : 'ok', text: status?.eclipse_settings?.mode === 'off' ? 'Eclipse mode is Off: the Moon is not fitted or drawn. Set it to Auto.' : `Eclipse mode is ${status?.eclipse_settings?.mode ?? 'auto'}.` },
    { key: 'trace', state: status?.eclipse_settings?.trace === false ? 'todo' : 'ok', text: status?.eclipse_settings?.trace === false ? 'The debug trace is off: switch it on to be able to look back at what the software saw.' : 'The debug trace will start by itself when the eclipse becomes possible.' },
  ]
  const manual: [string, string][] = [
    ['filter', 'The solar filter is on the telescope. Take it off only for totality and put it back before it ends: never look at the Sun without proper eclipse glasses outside totality.'],
    ['plan', 'Exposure and gain are decided for the partial phase and for totality (the corona is far dimmer than the Sun), and tried beforehand.'],
    ['space', 'There is enough free space on the drive for the whole eclipse (Files shows it).'],
    ['power', 'Power is enough for the whole eclipse: battery, cables, the camera and focuser on their USB link.'],
  ]
  const nextTimes: [string, number | null | undefined][] = next?.found ? [['First contact', next.c1], ['Totality begins', next.c2], ['Greatest eclipse', next.max], ['Totality ends', next.c3], ['Last contact', next.c4]] : []
  const days = next?.found && next.max && next.now ? Math.round((next.max - next.now) / 86400) : null
  return (
    <div className="eclipse-check">
      <h3>Next eclipse at your site</h3>
      {!site && <p className="hint-text">Set the site (More, Site) to see when the next eclipse is, and how deep.</p>}
      {site && !next && !why && <p className="hint-text">Looking…</p>}
      {why && <p className="hint-text" role="alert">{why}</p>}
      {next && !next.found && <p className="hint-text">No eclipse of the Sun above the horizon at your site in the next {Math.round((next.searched_days ?? 0) / 365.25 * 10) / 10} years.</p>}
      {next?.found && (
        <div>
          <p><b>{next.kind === 'total' ? 'Total' : next.kind === 'annular' ? 'Annular' : 'Partial'} eclipse{days != null ? `, in ${days} day${days === 1 ? '' : 's'}` : ''}</b>: the Moon covers {Math.round((next.obscuration ?? 0) * 100)}% of the Sun at the middle{next.totality_s ? `, ${next.kind === 'total' ? 'totality' : 'the ring'} lasts about ${span(next.totality_s)}` : ''}; the Sun is {Math.round(next.sun_altitude_deg ?? 0)}° high then.</p>
          <dl className="specs">{nextTimes.filter(([, t]) => t != null).map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{when(t!)}</dd></div>)}</dl>
          <p className="hint-text">Good to about a minute (the ephemeris, checked against NASA's published times for 2024), not to the second: for the exact times use a published table for your exact spot.</p>
        </div>
      )}
      <h3>Checklist</h3>
      <ul className="checklist" aria-label="Eclipse checklist">
        {items.map((i) => (
          <li key={i.key} className={`ck-${i.state}`}>
            <span className="ck-mark" aria-hidden="true">{i.state === 'ok' ? '✓' : i.state === 'todo' ? '!' : '○'}</span>
            <span className="sr-only">{i.state === 'ok' ? 'Done: ' : i.state === 'todo' ? 'To do: ' : 'Note: '}</span>
            <span>{i.text}</span>
          </li>
        ))}
        {manual.map(([k, text]) => (
          <li key={k} className={ticks[k] ? 'ck-ok' : 'ck-manual'}>
            <label><input type="checkbox" checked={!!ticks[k]} onChange={() => tick(k)} /> <span>{text}</span></label>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setTicks({})} disabled={!Object.values(ticks).some(Boolean)}>Clear my ticks (for the next eclipse)</button>
    </div>
  )
}
