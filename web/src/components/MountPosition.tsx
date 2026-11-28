import { Status } from '../api'

const pad2 = (n: number) => String(n).padStart(2, '0')
/** Right ascension in hours as 05h 12m 03s. */
export const hms = (h: number) => {
  const t = Math.round((((h % 24) + 24) % 24) * 3600)
  return `${pad2(Math.floor(t / 3600) % 24)}h ${pad2(Math.floor(t / 60) % 60)}m ${pad2(t % 60)}s`
}
/** Declination in degrees as +21° 32′. */
export const dms = (d: number) => {
  const m = Math.round(Math.abs(d) * 60)
  return `${d < 0 ? '−' : '+'}${Math.floor(m / 60)}° ${pad2(m % 60)}′`
}
export const spanText = (m: number) => {
  const a = Math.abs(m)
  return a >= 90 ? `${Math.floor(a / 60)} h ${pad2(Math.round(a % 60))} min` : `${Math.round(a)} min`
}

/** How long until the mount's own pointing crosses the meridian, and what the automatic flip will do about it. Null without a reading and a saved site. */
export function meridianText(status: Status | null): { text: string; tone: 'warn' | '' } | null {
  const m = status?.mount?.pointing?.minutes_to_meridian
  if (m == null) return null
  const af = status?.auto_flip
  const armed = !!af?.enabled && af.stage !== 'off'
  if (m >= 0) {
    const flipAt = armed ? ` · automatic flip ${spanText(m + (af?.flip_min ?? 0))} from now` : ''
    return { text: `Meridian in ${spanText(m)}${flipAt}`, tone: m < 10 && !armed ? 'warn' : '' }
  }
  return { text: `Past the meridian by ${spanText(m)}${armed ? '' : ': flip soon, most mounts stop tracking a little past it'}`, tone: armed ? '' : 'warn' }
}

/** Where the mount says it points and how long until the meridian flip, with fixed rows so nothing moves under the thumb (ADR 0022). */
export function MountPosition({ status }: { status: Status }) {
  const p = status.mount?.pointing
  const mer = meridianText(status)
  return (
    <div className="mount-pos" data-tour="mount-position" aria-live="polite">
      <div className="mp-title">Mount points at</div>
      <div className="mp-row">
        {p ? (
          <>RA <b>{hms(p.ra_hours)}</b> · Dec <b>{dms(p.dec_deg)}</b>{p.altitude_deg != null && p.azimuth_deg != null && <> · Alt <b>{p.altitude_deg.toFixed(0)}°</b> Az <b>{p.azimuth_deg.toFixed(0)}°</b></>}</>
        ) : <span className="muted">Not reported yet</span>}
      </div>
      <div className={`mp-row ${mer?.tone ?? ''}`}>{mer ? mer.text : <span className="muted">{p ? 'Set your site (More) to see the time to the meridian' : ' '}</span>}</div>
    </div>
  )
}
