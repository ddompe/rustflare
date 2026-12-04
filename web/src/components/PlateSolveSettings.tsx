import { useEffect, useState } from 'react'
import { api, Status } from '../api'
import { ErrorLine, useAction } from './ui'

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`)
const band = (s: number) => `${s}`

/** Plate solving's index files: the longest focal length and the storage the user can give, what that comes to, and the background download. */
export function PlateSolveSettings({ status }: { status: Status | null }) {
  const sv = status?.solver
  const { err, busy, run } = useAction()
  const [fl, setFl] = useState('')
  const [st, setSt] = useState('')
  useEffect(() => { if (sv) { setFl(String(sv.settings.max_focal_length_mm)); setSt(String(sv.settings.max_storage_gb)) } }, [sv?.settings.max_focal_length_mm, sv?.settings.max_storage_gb]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!sv) return null
  const d = sv.download
  const dirty = parseFloat(fl) !== sv.settings.max_focal_length_mm || parseFloat(st) !== sv.settings.max_storage_gb
  const valid = parseFloat(fl) >= 100 && parseFloat(st) >= 0.1
  const save = () => run(() => api('PUT', '/solver/settings', { ...sv.settings, max_focal_length_mm: parseFloat(fl), max_storage_gb: parseFloat(st) }))
  const have = sv.installed.reduce((a, i) => a + i.bytes, 0)
  const missing = sv.plan.series.filter((s) => { const i = sv.installed.find((x) => x.series === s); return !i || i.files < i.of })
  const pct = d.bytes_total > 0 ? Math.min(100, Math.round((d.bytes_done / d.bytes_total) * 100)) : 0
  return (
    <div className="solver-settings">
      <p className="hint-text">Plate solving finds where the telescope points from the stars in a picture. It needs the free <code>astrometry.net</code> program and its star index files, which are large: a longer focal length sees a smaller piece of sky and needs bigger index files. Tell it the longest focal length you will solve at, and the storage you can spare.</p>
      {!sv.program && <p className="gate-why hint-text" role="note"><b>The solver is not installed.</b> On the computer: <code>sudo apt install astrometry.net</code></p>}
      <div className="solver-fields">
        <label><span>Longest focal length (mm)</span><input type="number" inputMode="decimal" min={100} max={20000} step={100} value={fl} onChange={(e) => setFl(e.target.value)} aria-label="Longest focal length for plate solving in millimetres" /></label>
        <label><span>Storage for index files (GB)</span><input type="number" inputMode="decimal" min={0.1} max={200} step={1} value={st} onChange={(e) => setSt(e.target.value)} aria-label="Storage for plate solving index files in gigabytes" /></label>
      </div>
      <div className="btnrow"><button type="button" disabled={!dirty || !valid || busy} onClick={() => void save()}>Save</button></div>
      <p className="hint-text" role="status">
        At {sv.settings.max_focal_length_mm} mm the picture is about <b>{sv.plan.field_arcmin.toFixed(1)}′</b> high. Needs about <b>{gb(sv.plan.bytes)}</b> ({sv.plan.series.length ? `index ${sv.plan.series.map(band).join(', ')}` : 'nothing fits'}).
        {sv.plan.limited && <> <b>The storage limit leaves out</b> bands that would help: for the best chance, allow about {gb(sv.plan.recommended_bytes)}.</>}
      </p>
      <p className="hint-text">Installed: {sv.installed.length ? `${gb(have)}, index ${sv.installed.map((i) => `${i.series}${i.files < i.of ? ` (${i.files}/${i.of})` : ''}`).join(', ')}` : 'nothing yet'}. Folder: <code>{sv.dir}</code></p>
      {d.running || missing.length > 0 ? (
        <div role="group" aria-label="Download of the index files">
          {d.running && (
            <>
              <progress max={100} value={pct} aria-label="Download progress" style={{ width: '100%' }} />
              <p className="hint-text" role="status">{d.paused ? 'Paused while a recording runs. ' : ''}{d.files_done} of {d.files_total} files, {gb(d.bytes_done)} of {gb(d.bytes_total)}{d.file ? ` · ${d.file}` : ''}. It goes on by itself after a restart.</p>
            </>
          )}
          {d.error && <p className="solve-fail" role="alert">{d.error}</p>}
          <div className="btnrow">
            {d.running
              ? <button type="button" disabled={busy} onClick={() => void run(() => api('POST', '/solver/download', { action: 'stop' }))}>Stop the download</button>
              : <button type="button" disabled={busy || !sv.program || sv.plan.series.length === 0 || dirty} onClick={() => void run(() => api('POST', '/solver/download', { action: 'start' }))}>{have > 0 ? 'Continue the download' : 'Download the index files'}</button>}
          </div>
          {!d.running && dirty && <p className="hint-text">Save the numbers first.</p>}
        </div>
      ) : <p className="hint-text"><b>Everything planned is installed.</b></p>}
      <ErrorLine error={err} />
    </div>
  )
}
