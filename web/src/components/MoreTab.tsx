import { ReactNode, useEffect, useState } from 'react'
import { api, Status } from '../api'
import { Disclosure, ErrorLine, Field, Switch, useAction } from './ui'
import { FolderTags } from './FolderTags'
import { Stacking, stackSummary, useStackInfo } from './Stacking'
import { gb, StorageSettings, useStorage } from './Storage'
import { SequenceSettings } from './SequenceSettings'
import { ReadyCard } from './ReadyCard'
import { SessionLog } from './SessionLog'
import { Diagnostics } from './Diagnostics'
import { EclipseSettings } from './EclipseSettings'
import { useSetting } from '../settings'
import { OpticalSetupPicker } from './OpticalSetups'
import { SamplingReport } from './SamplingReport'
import { PowerSettings } from './PowerSettings'
import { PlateSolveSettings } from './PlateSolveSettings'
import { differs, MeasuredScale } from './MeasuredScale'
import { canLocate, locate } from './SiteHelp'

function SiteSettings({ status }: { status: Status | null }) {
  const [lat, setLat] = useState(status?.site ? String(status.site.latitude) : '')
  const [lon, setLon] = useState(status?.site ? String(status.site.longitude) : '')
  const { err, busy, run } = useAction()
  const [saved, setSaved] = useState(false)
  const save = () => run(async () => { await api('PUT', '/site', { latitude: parseFloat(lat), longitude: parseFloat(lon) }); setSaved(true) })
  const here = () => run(async () => { const p = await locate(); setLat(p.latitude.toFixed(5)); setLon(p.longitude.toFixed(5)) })
  const secure = canLocate()
  const ntp = status?.clock?.ntp_synchronized
  return (
    <div>
      <Field label="Latitude (degrees, north positive)">{(id) => <input id={id} inputMode="decimal" value={lat} onChange={(e) => { setLat(e.target.value); setSaved(false) }} />}</Field>
      <Field label="Longitude (degrees, east positive)">{(id) => <input id={id} inputMode="decimal" value={lon} onChange={(e) => { setLon(e.target.value); setSaved(false) }} />}</Field>
      <div className="btnrow tight">
        {secure && <button type="button" onClick={here}>Use this device's location</button>}
        <button type="button" className="grow" disabled={busy || isNaN(parseFloat(lat)) || isNaN(parseFloat(lon))} onClick={save}>Save</button>
      </div>
      {saved && <p className="hint-text" role="status">Saved</p>}
      {!secure && <p className="hint-text" role="note">Type the coordinates: using this device’s location needs HTTPS, and this page is plain http. See Phone setup in the guide (run <code>sudo rustflare-tls</code> on the Pi).</p>}
      <div className="hint-text">Clock: {ntp === true ? 'synchronised to a time server' : ntp === false ? 'NOT synchronised: the Sun position may be off' : 'unknown'}. The site stays on the Pi and is used for Go to Sun.</div>
      <ErrorLine error={err} />
    </div>
  )
}

/** The optical setup: one dropdown, one Manage button, one line of what is in use (the form lives in the Manage dialog). */
function OpticsSettings({ status, openOptics, opticsOpen }: { status: Status | null; openOptics: () => void; opticsOpen: boolean }) {
  const o = status?.optics
  const { err } = useAction()
  if (!o) return null
  const sun = status?.sun
  const mismatch = sun && o.expected_radius_px && Math.abs(sun.radius / o.expected_radius_px - 1) > 0.1
  return (
    <div>
      <OpticalSetupPicker status={status} openManager={openOptics} modalOpen={opticsOpen} />
      {!o.expected_radius_px && <p className="hint-text">Choose or create an optical setup with the telescope's focal length (and the pixel size if the camera does not report it) so partial-disc tracking knows how big the Sun is.</p>}
      <MeasuredScale status={status} />
      <SamplingReport status={status} />
      {mismatch && <div className="warn">Measured radius {sun!.radius.toFixed(0)} px differs from expected {o.expected_radius_px!.toFixed(0)} px: check focal length, reducer/barlow and binning.</div>}
      <ErrorLine error={err} />
    </div>
  )
}

function BufferSettings({ status }: { status: Status | null }) {
  const [bufMb, setBufMb] = useState('')
  const [saved, setSaved] = useState(false)
  const { err, run } = useAction()
  const c = status?.capture
  const cam = status?.camera
  const busy = !!c && c.state !== 'idle'
  const frameBytes = cam ? cam.width * cam.height * (cam.bits / 8) : 0
  const bufFrames = frameBytes ? Math.floor(((c?.buffer_mb ?? 1024) * 1048576) / frameBytes) : 0
  return (
    <div>
      <div className="btnrow tight">
        <div className="numwrap grow"><input className="num" inputMode="numeric" aria-label="RAM buffer in MB" value={bufMb || String(c?.buffer_mb ?? 1024)} onChange={(e) => { setBufMb(e.target.value); setSaved(false) }} /><span className="unit" aria-hidden="true">MB</span></div>
        <button type="button" disabled={busy || !bufMb} aria-describedby={busy || !bufMb ? 'why-set-buffer' : undefined} onClick={() => run(async () => { await api('PUT', '/capture/buffer', { mb: parseFloat(bufMb) }); setBufMb(''); setSaved(true) })}>Save</button>
      </div>
      {(busy || !bufMb) && <p className="hint-text gate-why" id="why-set-buffer" role="note">{busy ? 'Save is off while a recording runs.' : 'Save is off until you type a new size in MB.'}</p>}
      {saved && <p className="hint-text" role="status">Saved</p>}
      <p className="hint-text">
        Frames are captured into memory and written to storage in the background. {c?.ram_available_mb ? `${c.ram_available_mb} MB of RAM free; the buffer is capped to 70% of that. ` : ''}
        {bufFrames > 0 && `Holds ≈ ${bufFrames} frames at the current size.`}
      </p>
      {status?.memory?.app_rss_mb != null && (
        <p className="hint-text" data-testid="memory-line">
          Memory now: the recorder holds {status.memory.app_rss_mb} MB{status.memory.stacker_rss_mb != null ? `, the stacker ${status.memory.stacker_rss_mb} MB` : ''}{status.memory.ring_mb != null ? `, the frame ring ${status.memory.ring_mb} MB (${status.memory.ring_frames} frames, sized when the recording started)` : ''}.
        </p>
      )}
      {status?.after_burst && (
        <p className="hint-text">
          Frames wait in a ring in shared memory, so the stacker can read a burst while the camera keeps going. Stacker: {status.after_burst.stacker_connected ? 'connected' : 'not running'}{status.after_burst.stacking ? `, ${status.after_burst.stacking} burst(s) being stacked` : ''}. After each burst: {status.after_burst.mode.replace('_', ' ')}.
        </p>
      )}
      <ErrorLine error={err} />
    </div>
  )
}

function Startup({ status }: { status: Status | null }) {
  const { err, run } = useAction()
  return (
    <div>
      <Switch label="Reconnect camera and mount at startup" checked={status?.startup.enabled ?? true} onChange={(on) => run(() => api('PUT', '/startup', { enabled: on }))} hint="Mount tracking is never switched on automatically." />
      {status?.startup.retrying && <div className="hint-text">Reconnecting {status.startup.camera ?? ''} {status.startup.mount ?? ''}…</div>}
      <ErrorLine error={err} />
    </div>
  )
}

/** Everything that is set once and left alone, one collapsed line each. */
export function MoreTab({ status, focus, openFiles, openOptics, opticsOpen, openGuides }: { openGuides: () => void; status: Status | null; focus: { id: string; nonce: number } | null; openFiles: (path?: string) => void; openOptics: () => void; opticsOpen: boolean }) {
  const [saved, setSaved] = useSetting('ui.more_open', '')
  // rows that were folded into others keep working for a remembered or requested id
  const MOVED: Record<string, string> = { buffer: 'advanced', startup: 'advanced', sessionlog: 'foldernames', display: '' }
  const norm = (id: string | null | undefined) => (id == null ? null : id in MOVED ? MOVED[id] || null : id)
  const [open, setOpenRaw] = useState<string | null>(norm(focus?.id) ?? norm(saved))
  const setOpen = (v: string | null | ((cur: string | null) => string | null)) => setOpenRaw((cur) => norm(typeof v === 'function' ? v(cur) : v))
  useEffect(() => { if (focus) setOpen(focus.id) }, [focus?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps
  const [stackInfo, reloadStack] = useStackInfo()
  const { data: storage } = useStorage()
  const [lockSeen, setLockSeen] = useSetting('ui.autolock_seen', false)
  const o = status?.optics
  const sun = status?.sun
  const mismatch = !!(sun && o?.expected_radius_px && Math.abs(sun.radius / o.expected_radius_px - 1) > 0.1)
  const pw = status?.power
  const item = (id: string, title: string, summary: string, body: ReactNode) => (
    <Disclosure key={id} tour={`more-${id}`} title={title} summary={summary} open={open === id} onToggle={(isOpen) => { setOpen((cur) => (isOpen ? id : cur === id ? null : cur)); if (isOpen) setSaved(id); else if (open === id) setSaved('') }}>{open === id ? body : null}</Disclosure>
  )
  return (
    <>
      <ReadyCard status={status} storage={storage} open={setOpen} extra={!lockSeen && <div className="ready-note" role="note">At the telescope: set the phone's Auto-Lock to Never for the session. <button type="button" className="quiet" onClick={() => setLockSeen(true)}>Got it</button></div>} />
      <h2 className="more-group">Before you start (set once)</h2>
      {item('optics', 'Optical setup', (o?.setup?.active ? `${o.setup.active}${o.setup.modified ? ' (modified)' : ''} · ` : '') + (o && differs(o) ? `size check suggests ${o.suggested_multiplier!.toFixed(2)}× (entered ${o.focal_multiplier}×)` : mismatch ? 'check radius' : o?.focal_length_mm ? `${o.focal_length_mm}${o.focal_multiplier !== 1 ? ` × ${o.focal_multiplier}` : ''} mm${o.scale_arcsec_per_px ? ` · ${o.scale_arcsec_per_px.toFixed(2)}″/px` : ''}` : 'not set'), <OpticsSettings status={status} openOptics={openOptics} opticsOpen={opticsOpen} />)}
      {item('site', 'Site and clock', status?.site ? `${status.site.latitude.toFixed(2)}°, ${status.site.longitude.toFixed(2)}°` : 'not set', <SiteSettings status={status} />)}
      {item('storage', 'Storage', storage ? `${gb(storage.current.free)} free${storage.current.problem || storage.current.max_file_bytes != null ? ' · check' : ''}` : '', <StorageSettings status={status} />)}
      {item('stacking', 'Stacking', stackSummary(stackInfo), <Stacking info={stackInfo} status={status} reload={reloadStack} onOpenFiles={() => openFiles('stacks')} />)}
      {item('platesolve', 'Plate solving', status?.solver ? (status.solver.download.running ? `downloading ${Math.round(100 * status.solver.download.bytes_done / Math.max(1, status.solver.download.bytes_total))}%` : status.solver.ready ? 'ready' : status.solver.program ? 'needs index files' : 'solver not installed') : '', <PlateSolveSettings status={status} />)}
      <h2 className="more-group">This session</h2>
      {item('eclipse', 'Eclipse', `${status?.eclipse_settings?.mode ?? 'auto'}${status?.eclipse ? ' · eclipse now' : ''}${status?.eclipse_settings?.trace_running ? ' · tracing' : ''}`, <EclipseSettings status={status} />)}
      {item('sequences', 'Sequences', status?.capture.auto_resume ? `resume by itself: ${status.capture.auto_resume.enabled ? 'on' : 'off'}` : '', <SequenceSettings status={status} />)}
      <h2 className="more-group">Computer</h2>
      {(pw?.battery || pw?.pi || pw?.can_sleep || pw?.has_lid) && item('power', 'Power and computer', pw.battery ? `battery ${Math.round(pw.battery.percent)}%${pw.battery.charging || pw.battery.on_ac ? ' · mains' : ''}` : pw.pi?.undervoltage_now ? 'under-voltage' : pw.pi?.input_v != null ? `${pw.pi.input_v.toFixed(2)} V` : pw.awake_held ? 'keeping awake' : '', <PowerSettings status={status} />)}
      {item('advanced', 'Advanced', `RAM buffer ${status?.capture ? `${status.capture.buffer_mb} MB` : 'automatic'} · ${status?.startup.enabled ?? true ? 'reconnects at startup' : 'manual startup'}`, <div><p className="hint-text">Defaults that rarely need a change. A change applies when you press Save or leave the field.</p><h2 className="subhead">RAM buffer</h2><BufferSettings status={status} /><h2 className="subhead">Startup</h2><Startup status={status} /></div>)}
      <h2 className="more-group">Help and records</h2>
      {item('guides', 'Guides and glossary', 'tours and the glossary', <div><p className="hint-text">At the telescope: set the phone's Auto-Lock to Never (Settings, Display and Brightness) for the session, and use Share, Add to Home Screen for a full-screen app.</p><p className="hint-text">Short tours that light up the control being explained, in order of complexity, and a glossary of the words the app uses. The ? in the header opens the same list.</p><button type="button" className="wide" onClick={openGuides}>Open the guides</button></div>)}
      {item('diagnostics', 'Send diagnostics', 'when something does not work', <Diagnostics status={status} />)}
      {item('foldernames', 'Logs and folder names', `${status?.session_log?.enabled ? 'log recording' : 'log off'} · tags in the names`, <div><h2 className="subhead">Session log</h2><SessionLog status={status} /><h2 className="subhead">Folder names</h2><FolderTags /></div>)}
    </>
  )
}
