import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { useSetting } from '../settings'
import { Disclosure, Segmented, ToneIcon } from './ui'

interface Suggestion { kind: string; label: string; new_scale_arcsec: number; new_f_ratio: number | null; pixels_across_detail: number; verdict: string; fits: boolean | null; note: string }
interface Report {
  ready: boolean
  message?: string
  scale_arcsec_per_px?: number
  f_ratio?: number | null
  detail_arcsec?: number
  pixels_across_detail?: number
  verdict?: 'under' | 'good' | 'over' | 'well_over'
  headline?: string
  details?: string[]
  field_of_view_arcmin?: [number, number] | null
  target?: { name: string; size_px: number; fits: boolean | null } | null
  suggestions?: Suggestion[]
  needs_aperture?: boolean
}
type Seeing = 'good' | 'average' | 'poor'

const VERDICT: Record<string, { word: string; tone: 'ok' | 'info' | 'warn' }> = {
  under: { word: 'under-sampled', tone: 'warn' },
  good: { word: 'about right', tone: 'ok' },
  over: { word: 'a little over-sampled', tone: 'info' },
  well_over: { word: 'well over-sampled', tone: 'info' },
}

/**
 * Is the camera and telescope combination under-sampled, about right or over-sampled for what is imaged and the seeing there is? Written to be
 * encouraging, not strict: the "about right" band is wide, over-sampling is described as a cost and not a fault, and nothing here changes anything
 * (a suggestion is a suggestion). Computed by the recorder (`GET /api/optics/sampling`), drawn here.
 */
export function SamplingReport({ status }: { status: Status | null }) {
  const [seeing, setSeeing] = useSetting<Seeing>('optics.seeing', 'average')
  const [r, setR] = useState<Report | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const o = status?.optics
  // asked again when what it is made from changes
  const key = [o?.effective_focal_mm, o?.pixel_size_um, o?.binning, status?.profile, o?.setup?.active, status?.camera?.width, status?.camera?.height, o?.target_radius_arcsec, seeing].join('|')
  useEffect(() => {
    let live = true
    api<Report>('GET', `/optics/sampling?seeing=${seeing}`).then((x) => { if (live) { setR(x); setErr(null) } }).catch((e: Error) => { if (live) setErr(e.message) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return null
  const v = r?.ready && r.verdict ? VERDICT[r.verdict] : null
  return (
    <Disclosure title="Sampling report" summary={v ? v.word : r && !r.ready ? 'needs more information' : ''}>
      <p className="hint-text">Are your pixels the right size for the detail the telescope and the air allow? Two to three pixels across the smallest detail is what it needs; a wide range around that is fine.</p>
      <Segmented<Seeing> label="Seeing tonight" value={seeing} onChange={setSeeing} options={[{ id: 'good', label: 'Good, about 1″' }, { id: 'average', label: 'Average, about 2″' }, { id: 'poor', label: 'Poor, about 3.5″' }]} />
      {err && <p className="hint-text" role="note">Could not make the report: {err}</p>}
      {r && !r.ready && <p className="hint-text" role="note">{r.message}</p>}
      {r?.ready && v && (
        <div className="sampling" role="region" aria-label="Sampling report">
          <p className="sampling-head"><ToneIcon tone={v.tone} size={14} /> <b>{r.headline}</b></p>
          <p className="hint-text">Image scale <b>{r.scale_arcsec_per_px}″ per pixel</b>{r.f_ratio ? <>, f/<b>{r.f_ratio}</b></> : null}; {r.pixels_across_detail} pixels across the smallest detail ({r.detail_arcsec}″).{r.field_of_view_arcmin ? <> Field of view {r.field_of_view_arcmin[0]}′ by {r.field_of_view_arcmin[1]}′.</> : null}</p>
          {r.details?.map((d, i) => <p key={i} className="hint-text">{d}</p>)}
          {(!r.suggestions || r.suggestions.length === 0) && !r.details?.some((d) => /Nothing to change/.test(d)) && (
            <p className="hint-text sampling-none" role="note">
              <ToneIcon tone={r.verdict === 'good' ? 'ok' : 'info'} size={14} /> {r.verdict === 'good' && r.target?.fits !== false
                ? <b>Nothing to change: this combination is about right for what you are imaging and the seeing.</b>
                : <b>No option we know of would improve this with the equipment listed here: it is the best this setup can do.</b>}
            </p>
          )}
          {r.suggestions && r.suggestions.length > 0 && (
            <>
              <p className="hint-text"><b>Options that would change it</b> (suggestions, nothing is changed for you):</p>
              <ul className="sampling-sugg">
                {r.suggestions.map((s, i) => (
                  <li key={i}>
                    <b>{s.label}</b>: {s.new_scale_arcsec}″ per pixel{s.new_f_ratio ? `, f/${s.new_f_ratio}` : ''}, {s.pixels_across_detail} pixels across the detail ({VERDICT[s.verdict]?.word ?? s.verdict}){s.fits === true ? ', the whole target fits' : s.fits === false ? ', the target still does not fit' : ''}. <span className="muted">{s.note}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Disclosure>
  )
}
