import { useEffect, useState } from 'react'
import { api, reportError, Status } from '../api'
import { ErrorLine, Segmented, Switch, useAction } from './ui'
import { Modal } from './Modal'
import { Flats } from './Flats'
import { Darks } from './Darks'

interface LibraryFile {
  file: string
  kind: 'dark' | 'flat'
  written_utc: string
  frames: number | null
  /** The saved master (a 32-bit float picture of the average of the frames); null for an older entry that has only its frames. */
  master?: string | null
  master_bytes?: number | null
  /** The individual frames are still on the drive (an older entry, or the setting keeps them). */
  frames_kept?: boolean
  frame_bytes?: number
  settings: { exposure_us: number | null; gain: number | null; setup: string | null; /** the filter a flat was taken through; none when no wheel was open or the master is older than filters */ filter?: string | null }
  /** A flat: the exposure it was taken at (its settings carry the imaging exposure restored afterwards) and the dark that goes with it. */
  flat_exposure_us?: number | null
  flat_dark?: { file: string | null; match: 'exact' | 'temperature' | 'nearest' | 'none'; differs: string[] } | null
  /** A dark taken for one flat (its .ser). */
  flat_for?: string | null
  differs: string[]
  matches: boolean
  chosen: boolean
  in_live_view: boolean
}
interface Pick { file: string | null; match: 'exact' | 'temperature' | 'nearest' | 'none'; differs: string[] }
export interface Library { camera: string | null; dark: Pick | null; flat: Pick | null; files: LibraryFile[]; keep_frames?: boolean }

/** The camera's calibration library with what differs from the camera now (`GET /calibration`: the matcher the recorder uses). */
export function useLibrary(status: Status | null, live = true, reload = 0): Library | null {
  const [lib, setLib] = useState<Library | null>(null)
  const key = `${status?.camera?.name ?? ''}|${status?.darks?.name ?? ''}|${status?.flats?.name ?? ''}|${status?.capture.state ?? ''}`
  const exp = status?.camera?.controls?.map((c) => c.value).join(',') ?? ''
  useEffect(() => {
    if (!live || !status?.camera) { setLib(null); return }
    let on = true
    api<Library>('GET', '/calibration').then((l) => on && setLib(l)).catch((e) => reportError(e, 'Reading the calibration library'))
    return () => { on = false }
  }, [live, key, exp, reload]) // eslint-disable-line react-hooks/exhaustive-deps
  return lib
}

const baseName = (p: string) => p.split('/').slice(-1)[0].replace(/(_master\.fits|\.ser)$/, '')
const mb = (b: number) => `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const ms = (us: number | null) => (us == null ? null : `${(us / 1000).toFixed(us < 10000 ? 2 : 0)} ms`)

/** The one line of the Camera tab's row: what is applied to the live view and whether it fits the camera now. */
export function calibrationLine(status: Status | null): string {
  const f = status?.flats, d = status?.darks
  const parts: string[] = []
  parts.push(f?.available ? (f.applied ? 'Flat applied' : 'Flat off') : 'No flat')
  parts.push(d?.available ? (d.applied ? 'Dark applied' : 'Dark off') : 'No dark')
  const bad: string[] = []
  if (f?.available && f.applied && f.differs.length) bad.push(`flat differs: ${f.differs.join(', ')}`)
  if (d?.available && d.applied && !d.matches_camera) bad.push(`dark differs: ${d.differs.join(', ') || 'a setting'}`)
  if (bad.length) return `${parts.join(' · ')} · ${bad.join(' · ')}`
  if (f?.available && d?.available && f.applied && d.applied) return `${parts.join(' · ')} · both match`
  return parts.join(' · ')
}

/** What a flat row says about its flat dark: the dark at the flat's own exposure, or that the flat carries its dark current. */
function FlatDarkLine({ f }: { f: LibraryFile }) {
  const d = f.flat_dark
  if (d?.file && d.match === 'exact') return <div className="hint-text" data-testid="flat-dark-line">Flat dark: matches ({baseName(d.file)}). It is taken off the flat first.</div>
  if (d?.file) return <div className="hint-text" data-testid="flat-dark-line">Flat dark: none that fits (nearest {baseName(d.file)} differs in {d.differs.join(', ')}). The flat carries its dark current.</div>
  return <div className="hint-text" data-testid="flat-dark-line">Flat dark: none: the flat carries its dark current.</div>
}

function Rows({ kind, lib }: { kind: 'dark' | 'flat'; lib: Library | null }) {
  const pick = kind === 'dark' ? lib?.dark : lib?.flat
  const files = (lib?.files ?? []).filter((f) => f.kind === kind)
  const word = kind === 'dark' ? 'dark' : 'flat'
  return (
    <div>
      <div className="cal-auto" role="status">
        <b>{kind === 'flat' ? 'Automatic: newest flat that fits' : 'Automatic: best match'}</b>
        <div className="hint-text">
          {!lib ? 'Reading the library…'
            : pick?.file ? <>The recorder uses <b>{baseName(pick.file)}</b>{pick.match === 'exact' ? ' (settings match)' : pick.match === 'temperature' ? ' (taken at another sensor temperature: still applied)' : ` (nearest: differs in ${pick.differs.join(', ')}, so it is not applied to stacks)`}.</>
            : <>No {word} in this camera's library yet. Recordings are stacked without one.</>}
        </div>
      </div>
      {files.length > 0 && (
        <ul className="setup-list cal-list" aria-label={`${cap(word)}s in the library`}>
          {files.map((f) => (
            <li key={f.file} className="setup-row">
              <div className="setup-row-head">
                <b>{baseName(f.file)}</b>
                <span className={`tag ${f.matches ? 'ok' : 'warn'}`}>{f.matches ? 'Matches' : `Differs: ${f.differs.join(', ')}`}</span>
                {f.chosen && <span className="tag">{kind === 'flat' ? 'Newest that fits' : 'Automatic pick'}</span>}
                {f.in_live_view && <span className="tag">In the live view</span>}
                {kind === 'dark' && f.flat_for && <span className="tag">Flat dark</span>}
              </div>
              <div className="hint-text">{f.written_utc ? f.written_utc.slice(0, 10) : ''}{f.frames != null ? (f.master ? ` · master of ${f.frames} frames` : ` · ${f.frames} frames, not yet saved as a master`) : ''}{f.master && f.frames_kept ? ` · the frames are kept too (${mb(f.frame_bytes ?? 0)})` : ''}{kind === 'dark' && ms(f.settings.exposure_us) ? ` · ${ms(f.settings.exposure_us)}` : ''}{f.settings.gain != null ? ` · gain ${Math.round(f.settings.gain)}` : ''}{kind === 'flat' && f.settings.setup ? ` · ${f.settings.setup}` : ''}{kind === 'flat' ? (f.settings.filter ? ` · through ${f.settings.filter}` : ' · no filter recorded') : ''}{kind === 'flat' && ms(f.flat_exposure_us ?? null) ? ` · taken at ${ms(f.flat_exposure_us ?? null)}` : ''}</div>
              {kind === 'flat' && <FlatDarkLine f={f} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface Report { dry_run: boolean; items: { action: string; remove_frames: boolean }[]; converted: number; already_masters: number; skipped: number; frames_removed: number; frame_bytes: number; master_bytes_new: number; freed: number }

/** How the library is stored: only the stacked master of a flat or dark is kept (the frames are deleted once it is saved and read back),
 *  unless this is switched on. Older entries that still have their frames can be converted: look first, then do. */
function Storage({ lib, onChanged }: { lib: Library | null; onChanged: () => void }) {
  const { err, busy, run } = useAction()
  const [report, setReport] = useState<Report | null>(null)
  const [confirm, setConfirm] = useState(false)
  const old = (lib?.files ?? []).filter((f) => f.frames_kept)
  const oldBytes = old.reduce((n, f) => n + (f.frame_bytes ?? 0), 0)
  const convert = (remove: boolean) => run(async () => { await api('POST', '/calibration/masters', { dry_run: false, remove_frames: remove }); setReport(null); setConfirm(false); onChanged() })
  return (
    <div data-testid="cal-storage">
      <h3 className="cal-h">Storage</h3>
      <Switch label="Keep the individual frames of new flats and darks" checked={!!lib?.keep_frames} disabled={!lib}
        onChange={(on) => run(async () => { await api('PUT', '/calibration/keep-frames', { enabled: on }); onChanged() })}
        hint="Off: a new flat or dark is saved as its stacked master only, and its frames are deleted once the master is saved and checked. If saving the master fails, the frames stay. On: the frames are kept next to it (for finding a problem)." />
      {old.length > 0 && (
        <div>
          <p className="hint-text">{old.length} {old.length === 1 ? 'entry still has' : 'entries still have'} its individual frames ({mb(oldBytes)}). Converting makes the stacked master of each; it never runs by itself.</p>
          <div className="btnrow tight">
            <button type="button" className="grow" disabled={busy} onClick={() => run(async () => { setReport(await api<Report>('POST', '/calibration/masters', { dry_run: true, remove_frames: true })) })}>Check what converting would free</button>
          </div>
          {report && (
            <p className="hint-text" role="status" data-testid="cal-convert-report">
              {report.converted} to convert, {report.already_masters} already have a master{report.skipped ? `, ${report.skipped} left alone` : ''}. Deleting the frames would free {mb(Math.max(0, report.freed))} (frames {mb(report.frame_bytes)}, masters {mb(report.master_bytes_new)}). Nothing has been changed.
            </p>
          )}
          {report && !confirm && (
            <div className="btnrow tight">
              <button type="button" className="grow" disabled={busy} onClick={() => convert(false)}>Make masters, keep the frames</button>
              <button type="button" className="grow" disabled={busy} onClick={() => setConfirm(true)}>Make masters and delete the frames</button>
            </div>
          )}
          {confirm && (
            <div className="confirm" role="alertdialog" aria-label="Delete the frames">
              <p>Each master is saved and read back first; the frames of an entry whose master fails are kept. The deleted frames cannot be brought back.</p>
              <div className="btnrow tight">
                <button type="button" className="grow" onClick={() => setConfirm(false)}>Cancel</button>
                <button type="button" className="primary grow" disabled={busy} onClick={() => convert(true)}>Delete the frames</button>
              </div>
            </div>
          )}
        </div>
      )}
      <ErrorLine error={err} />
    </div>
  )
}

/** Flats and darks of the open camera: its library with a match tag for each master, the live-view switches and taking new ones. */
export function CalibrationModal({ status, onClose, start = 'flat' }: { status: Status | null; onClose: () => void; start?: 'flat' | 'dark' }) {
  const [seg, setSeg] = useState<'flat' | 'dark'>(start)
  const [reload, setReload] = useState(0)
  const lib = useLibrary(status, true, reload)
  // while flats or darks run the picture is needed free: the bar shows the progress
  useEffect(() => { if (status?.capture.state === 'flats') onClose() }, [status?.capture.state]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="Flats and darks" onClose={onClose}>
      <div className="modal-view">
        <div className="modal-body">
          <p className="hint-text" role="status">{calibrationLine(status)}</p>
          <Segmented label="Flats or darks" value={seg} options={[{ id: 'flat', label: 'Flats' }, { id: 'dark', label: 'Darks' }]} onChange={setSeg} />
          <Rows kind={seg} lib={lib} />
          <h3 className="cal-h">Live view and new ones</h3>
          {seg === 'flat' ? <Flats status={status} /> : <Darks status={status} />}
          <Storage lib={lib} onChanged={() => setReload((n) => n + 1)} />
          <p className="hint-text">Recordings stay raw. Stacking picks the best match from this library by itself; a fixed pick is only a fallback (More &gt; Stacking).</p>
        </div>
      </div>
    </Modal>
  )
}
