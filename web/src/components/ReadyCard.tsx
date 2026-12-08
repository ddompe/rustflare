import { ReactNode } from 'react'
import { Status } from '../api'
import { gb, StorageData } from './Storage'
import { useLibrary } from './CalibrationModal'

type Tone = 'ok' | 'warn' | 'idle'
interface Check { id: string; label: string; state: string; tone: Tone }

/**
 * "Ready to record?": one line per thing that is set once, each a state in words and a tap to its row. Warnings that used to live only
 * inside a row (FAT32, USB 3, no flat, a clock that is not synchronised) show here too.
 */
export function ReadyCard({ status, storage: data, open, extra }: { status: Status | null; storage: StorageData | null; open: (id: string) => void; extra?: ReactNode }) {
  const lib = useLibrary(status)
  const o = status?.optics
  const cur = data?.current
  const checks: Check[] = []

  checks.push(o?.setup?.active
    ? { id: 'optics', label: 'Optical setup', state: `${o.setup.active}${o.setup.modified ? ' (modified)' : ''}`, tone: 'ok' }
    : o?.focal_length_mm ? { id: 'optics', label: 'Optical setup', state: `${o.focal_length_mm} mm, not saved under a name`, tone: 'ok' }
    : { id: 'optics', label: 'Optical setup', state: 'not set', tone: 'warn' })

  const ntp = status?.clock?.ntp_synchronized
  const clock = ntp === true ? 'clock synchronised' : ntp === false ? 'clock NOT synchronised' : 'clock unknown'
  checks.push(status?.site
    ? { id: 'site', label: 'Site and clock', state: `site set, ${clock}`, tone: ntp === false ? 'warn' : 'ok' }
    : { id: 'site', label: 'Site and clock', state: `site not set, ${clock}`, tone: 'warn' })

  if (cur) {
    const bad = cur.problem || cur.warning || cur.max_file_bytes != null
    const why = cur.problem ?? (cur.max_file_bytes != null ? 'FAT32: files stop at 4 GB' : cur.warning ? 'check the USB connection' : '')
    checks.push({ id: 'storage', label: 'Storage', state: `${cur.label || 'drive'}: ${gb(cur.free)} free${why ? `, ${why}` : ''}`, tone: bad || !cur.available ? 'warn' : 'ok' })
  } else checks.push({ id: 'storage', label: 'Storage', state: 'reading…', tone: 'idle' })

  if (!status?.camera) checks.push({ id: 'stacking', label: 'Calibration', state: 'open a camera to check', tone: 'idle' })
  else if (!lib) checks.push({ id: 'stacking', label: 'Calibration', state: 'reading…', tone: 'idle' })
  else {
    const word = (name: string, p: { file: string | null; match: string } | null) => (!p || !p.file ? `no ${name}` : p.match === 'exact' ? `${name} matches` : `${name} differs`)
    const d = word('dark', lib.dark), f = word('flat', lib.flat)
    checks.push({ id: 'stacking', label: 'Calibration', state: `${d}, ${f}`, tone: d.startsWith('dark matches') && f.startsWith('flat matches') ? 'ok' : 'warn' })
  }

  const todo = checks.filter((c) => c.tone === 'warn').length
  return (
    <section className="ready-card" aria-label="Ready to record?" data-tour="more-ready">
      <h2 className="ready-h">Ready to record? <span className="ready-sum">{todo ? `${todo} to look at` : 'all set'}</span></h2>
      <ul className="ready-list">
        {checks.map((c) => (
          <li key={c.id}>
            <button type="button" className={`ready-row ${c.tone}`} onClick={() => open(c.id)} aria-label={`${c.label}: ${c.state}. Opens it.`}>
              <span className="ready-dot" aria-hidden="true" />
              <span className="ready-label">{c.label}</span>
              <span className="ready-state">{c.state}</span>
            </button>
          </li>
        ))}
      </ul>
      {extra}
    </section>
  )
}
