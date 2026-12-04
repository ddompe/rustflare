import { ReactNode, useEffect, useState } from 'react'
import { api, Optics, Status, reportError } from '../api'
import { Display } from '../display'
import { Disclosure, ErrorLine, Field, RangeField, Switch, useAction } from './ui'
import { FolderTags } from './FolderTags'
import { Stacking, stackSummary, useStackInfo } from './Stacking'
import { StorageSettings } from './Storage'
import { useStretch } from '../stretch'
import { SessionLog } from './SessionLog'
import { EclipseSettings } from './EclipseSettings'
import { useSetting } from '../settings'
import { noun, profileOf, why } from '../profile'
import { Why } from './Profile'
import { OpticalSetupPicker } from './OpticalSetups'
import { SamplingReport } from './SamplingReport'
import { PowerSettings } from './PowerSettings'
import { PlateSolveSettings } from './PlateSolveSettings'
import { canLocate, locate } from './SiteHelp'

function SiteSettings({ status }: { status: Status | null }) {
  const [lat, setLat] = useState(status?.site ? String(status.site.latitude) : '')
  const [lon, setLon] = useState(status?.site ? String(status.site.longitude) : '')
  const { err, busy, run } = useAction()
  const save = () => run(() => api('PUT', '/site', { latitude: parseFloat(lat), longitude: parseFloat(lon) }))
  const here = () => run(async () => { const p = await locate(); setLat(p.latitude.toFixed(5)); setLon(p.longitude.toFixed(5)) })
  const secure = canLocate()
  const ntp = status?.clock?.ntp_synchronized
  return (
    <div>
      <Field label="Latitude (degrees, north positive)">{(id) => <input id={id} inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />}</Field>
      <Field label="Longitude (degrees, east positive)">{(id) => <input id={id} inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} />}</Field>
      <div className="btnrow tight">
        {secure && <button type="button" onClick={here}>Use this device's location</button>}
        <button type="button" className="grow" disabled={busy || isNaN(parseFloat(lat)) || isNaN(parseFloat(lon))} onClick={save}>Save site</button>
      </div>
      {!secure && <p className="hint-text" role="note">Type the coordinates: using this device’s location needs HTTPS, and this page is plain http. See Phone setup in the guide (run <code>sudo rustflare-tls</code> on the Pi).</p>}
      <div className="hint-text">Clock: {ntp === true ? 'synchronised to a time server' : ntp === false ? 'NOT synchronised: the Sun position may be off' : 'unknown'}. The site stays on the Pi and is used for Go to Sun.</div>
      <ErrorLine error={err} />
    </div>
  )
}

function DisplaySettings({ d, set, reset, status }: { d: Display; set: (p: Partial<Display>) => void; reset: () => void; status: Status | null }) {
  const [stretch, setStretch] = useStretch()
  const prof = profileOf(status)
  const noCorona = why(prof, 'corona')
  const noCircle = why(prof, 'edgeCircle')
  const Nn = noun(prof)[0].toUpperCase() + noun(prof).slice(1)
  return (
    <div>
      <h2 className="subhead">Image</h2>
      <Switch label="Auto-stretch" checked={stretch} onChange={setStretch} hint="Brightens dim 16-bit frames (everyone's preview)." />
      <Switch label="Prominence view (software coronagraph)" checked={!!status?.coronagraph?.enabled} disabled={!status?.sun || !!noCorona} describedBy="why-corona" onChange={(on) => api('PUT', '/coronagraph', { enabled: on, scale: status?.coronagraph?.scale ?? 1.03 }).catch((e) => reportError(e, 'Prominence view'))} hint={status?.sun ? 'Blacks out the Sun disc in the live view so the faint prominences and limb show. Viewing only: recordings are untouched.' : 'Needs the Sun in view.'} />
      <Why id="why-corona" text={noCorona} subject="Prominence view" />
      {status?.coronagraph?.enabled && <RangeField label="Mask size" value={status.coronagraph.scale} min={0.9} max={1.2} step={0.005} show={`${Math.round(status.coronagraph.scale * 100)}% of the disc`} onChange={(v) => api('PUT', '/coronagraph', { enabled: true, scale: v }).catch((e) => reportError(e, 'Prominence view'))} />}
      <RangeField label="Brightness" value={d.brightness} min={0.3} max={4} step={0.05} show={d.brightness.toFixed(2)} onChange={(v) => set({ brightness: v })} />
      <RangeField label="Contrast" value={d.contrast} min={0.3} max={4} step={0.05} show={d.contrast.toFixed(2)} onChange={(v) => set({ contrast: v })} />
      <RangeField label="Gamma" value={d.gamma} min={0.3} max={3} step={0.05} show={d.gamma.toFixed(2)} onChange={(v) => set({ gamma: v })} />
      <Field label="Colour">
        {(id) => (
          <select id={id} value={d.tint} onChange={(e) => set({ tint: e.target.value as Display['tint'] })}>
            <option value="none">Grayscale</option><option value="orange">H-alpha orange</option><option value="red">Deep red</option>
          </select>
        )}
      </Field>
      <Switch label="Invert" checked={d.invert} onChange={(on) => set({ invert: on })} />
      <h2 className="subhead">Overlays</h2>
      <Switch label="Crosshair" checked={d.crosshair} onChange={(on) => set({ crosshair: on })} />
      <Switch label="Rule-of-thirds grid" checked={d.grid} onChange={(on) => set({ grid: on })} />
      <Switch label="Show overlays" checked={d.overlays} onChange={(on) => set({ overlays: on })} hint="Off shows the bare image (also the eye button on the live view)." />
      <Switch label={`${Nn} edge circle`} checked={d.sunOutline} disabled={!!noCircle} describedBy="why-circle" onChange={(on) => set({ sunOutline: on })} />
      <Why id="why-circle" text={noCircle} subject={`${Nn} edge circle`} />
      <Switch label={`${Nn} centre dot and arrow`} checked={d.sunCentre} onChange={(on) => set({ sunCentre: on })} />
      <RangeField label="Bullseye rings" value={d.rings} min={0} max={8} step={1} show={d.rings ? String(d.rings) : 'off'} onChange={(v) => set({ rings: Math.round(v) })} />
      <RangeField label="Ring size" value={d.ringSize} min={3} max={50} step={1} show={`${d.ringSize}%`} onChange={(v) => set({ ringSize: Math.round(v) })} />
      <h2 className="subhead">Stream</h2>
      <Field label="Preview fps" hint="Lower saves Wi-Fi.">
        {(id) => <select id={id} value={d.fps} onChange={(e) => set({ fps: parseInt(e.target.value) })}>{[2, 5, 10, 15, 30].map((f) => <option key={f} value={f}>{f}</option>)}</select>}
      </Field>
      <p className="hint-text">Zoom: use the + and − buttons on the live view, or wheel to zoom, drag to pan, double-click to reset ({d.zoom.toFixed(1)}×).</p>
      <button type="button" className="wide" onClick={reset}>Reset display</button>
    </div>
  )
}

const BODY: Record<string, string> = { sun_white: 'Sun', sun_ha: 'Sun', moon: 'Moon', planet: 'planet', other: 'target' }
const differs = (o: Optics) => o.suggested_multiplier != null && o.focal_length_mm != null && Math.abs(o.suggested_multiplier / o.focal_multiplier - 1) > 0.03

/** Compares the Barlow/reducer factor entered with the one the measured size of the target implies, and offers to adopt it. */
function BarlowCheck({ o, onApply, body }: { o: Optics; onApply: (focal: number | null, mult: number) => void; body: string }) {
  const sm = o.suggested_multiplier
  const eff = o.suggested_effective_focal_mm
  if (o.focal_length_mm == null) {
    return eff != null ? (
      <div className="measure">
        <p className="hint-text">No focal length entered, but the measured size of the {body} implies an effective focal length of about {eff.toFixed(0)} mm.</p>
        <button type="button" className="wide" onClick={() => onApply(Math.round(eff), 1)}>Set effective focal length to {eff.toFixed(0)} mm</button>
      </div>
    ) : null
  }
  if (sm == null) return null
  if (!differs(o)) return <p className="hint-text measure ok-line">Barlow/reducer matches the size of the {body} ({o.focal_multiplier}×).</p>
  const rough = o.expected_radius_px != null && o.expected_radius_px > 1400
  return (
    <div className="measure">
      <p className="measure-line">Size check: the edge of the {body} in the picture fits a radius of <b>{o.measured_radius_px?.toFixed(0)} px</b>, but this setup ({o.focal_length_mm} mm × {o.focal_multiplier}) predicts <b>{o.expected_radius_px?.toFixed(0)} px</b>. That would mean a Barlow/reducer factor of <b>{sm.toFixed(2)}×</b> instead of {o.focal_multiplier}×{eff != null && <> (effective about {eff.toFixed(0)} mm)</>}.</p>
      {rough && <p className="hint-text">The {body} is bigger than the picture here, so only a short arc of its edge is seen and the radius from it is rough. Trust it only after checking on a whole disc, or with a longer arc.</p>}
      <p className="hint-text">A Barlow's real factor depends on the spacing between the lens and the sensor: extension tubes raise it, and a reducer gives its stated factor only at its specified back-focus distance. The measured value is the one to trust.</p>
      <button type="button" className="primary wide" onClick={() => onApply(o.focal_length_mm, Math.round(sm * 1000) / 1000)}>Use measured {sm.toFixed(2)}×</button>
    </div>
  )
}

/** The optical setup: one dropdown, one Manage button, one line of what is in use (the form lives in the Manage dialog). */
function OpticsSettings({ status, openOptics, opticsOpen }: { status: Status | null; openOptics: () => void; opticsOpen: boolean }) {
  const o = status?.optics
  const { err, run } = useAction()
  if (!o) return null
  const sun = status?.sun
  const mismatch = sun && o.expected_radius_px && Math.abs(sun.radius / o.expected_radius_px - 1) > 0.1
  return (
    <div>
      <OpticalSetupPicker status={status} openManager={openOptics} modalOpen={opticsOpen} />
      {!o.expected_radius_px && <p className="hint-text">Choose or create an optical setup with the telescope's focal length (and the pixel size if the camera does not report it) so partial-disc tracking knows how big the Sun is.</p>}
      <BarlowCheck body={BODY[profileOf(status)] ?? 'target'} o={o} onApply={(focal, mult) => run(async () => { await api('PUT', '/optics', { focal_length_mm: focal, focal_multiplier: mult, pixel_size_um: o.pixel_size_override_um, binning: o.binning }) })} />
      <SamplingReport status={status} />
      {mismatch && <div className="warn">Measured radius {sun!.radius.toFixed(0)} px differs from expected {o.expected_radius_px!.toFixed(0)} px: check focal length, reducer/barlow and binning.</div>}
      <ErrorLine error={err} />
    </div>
  )
}

function BufferSettings({ status }: { status: Status | null }) {
  const [bufMb, setBufMb] = useState('')
  const { err, run } = useAction()
  const c = status?.capture
  const cam = status?.camera
  const busy = !!c && c.state !== 'idle'
  const frameBytes = cam ? cam.width * cam.height * (cam.bits / 8) : 0
  const bufFrames = frameBytes ? Math.floor(((c?.buffer_mb ?? 1024) * 1048576) / frameBytes) : 0
  return (
    <div>
      <div className="btnrow tight">
        <div className="numwrap grow"><input className="num" inputMode="numeric" aria-label="RAM buffer in MB" value={bufMb || String(c?.buffer_mb ?? 1024)} onChange={(e) => setBufMb(e.target.value)} /><span className="unit" aria-hidden="true">MB</span></div>
        <button type="button" disabled={busy || !bufMb} aria-describedby={busy || !bufMb ? 'why-set-buffer' : undefined} onClick={() => run(async () => { await api('PUT', '/capture/buffer', { mb: parseFloat(bufMb) }); setBufMb('') })}>Set buffer</button>
      </div>
      {(busy || !bufMb) && <p className="hint-text gate-why" id="why-set-buffer" role="note">{busy ? 'Set buffer is off while a recording runs.' : 'Set buffer is off until you type a new size in MB.'}</p>}
      <p className="hint-text">
        Frames are captured into memory and written to storage in the background. {c?.ram_available_mb ? `${c.ram_available_mb} MB of RAM free; the buffer is capped to 70% of that. ` : ''}
        {bufFrames > 0 && `Holds ≈ ${bufFrames} frames at the current size.`}
      </p>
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
export function MoreTab({ status, display, setDisplay, resetDisplay, focus, openFiles, openOptics, opticsOpen, openGuides }: { openGuides: () => void; status: Status | null; display: Display; setDisplay: (p: Partial<Display>) => void; resetDisplay: () => void; focus: { id: string; nonce: number } | null; openFiles: (path?: string) => void; openOptics: () => void; opticsOpen: boolean }) {
  const [saved, setSaved] = useSetting('ui.more_open', '')
  const [open, setOpen] = useState<string | null>(focus?.id ?? (saved || null))
  useEffect(() => { if (focus) setOpen(focus.id) }, [focus?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps
  const [stackInfo, reloadStack] = useStackInfo()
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
      {!lockSeen && (
        <div className="needs" role="note">
          At the telescope: set the phone's Auto-Lock to Never (Settings, Display and Brightness) for the session, and use Share, Add to Home Screen for a full-screen app.
          <div className="btnrow tight"><button type="button" className="grow" onClick={() => setLockSeen(true)}>Got it</button></div>
        </div>
      )}
      {item('display', 'Display', `${display.tint === 'none' ? 'grayscale' : display.tint === 'orange' ? 'H-alpha orange' : 'deep red'} · ${display.rings ? `${display.rings} rings` : 'no rings'}`, <DisplaySettings d={display} set={setDisplay} reset={resetDisplay} status={status} />)}
      {item('optics', 'Optical setup', (o?.setup?.active ? `${o.setup.active}${o.setup.modified ? ' (modified)' : ''} · ` : '') + (o && differs(o) ? `size check suggests ${o.suggested_multiplier!.toFixed(2)}× (entered ${o.focal_multiplier}×)` : mismatch ? 'check radius' : o?.focal_length_mm ? `${o.focal_length_mm}${o.focal_multiplier !== 1 ? ` × ${o.focal_multiplier}` : ''} mm${o.scale_arcsec_per_px ? ` · ${o.scale_arcsec_per_px.toFixed(2)}″/px` : ''}` : 'not set'), <OpticsSettings status={status} openOptics={openOptics} opticsOpen={opticsOpen} />)}
      {item('site', 'Site', status?.site ? `${status.site.latitude.toFixed(2)}°, ${status.site.longitude.toFixed(2)}°` : 'not set', <SiteSettings status={status} />)}
      {item('stacking', 'Stacking', stackSummary(stackInfo), <Stacking info={stackInfo} reload={reloadStack} onOpenFiles={() => openFiles('stacks')} />)}
      {item('storage', 'Storage', 'where captures are saved', <StorageSettings status={status} />)}
      {item('foldernames', 'Folder names', 'camera and setup tags', <FolderTags />)}
      {(pw?.battery || pw?.pi || pw?.can_sleep || pw?.has_lid) && item('power', 'Power and computer', pw.battery ? `battery ${Math.round(pw.battery.percent)}%${pw.battery.charging || pw.battery.on_ac ? ' · mains' : ''}` : pw.pi?.undervoltage_now ? 'under-voltage' : pw.pi?.input_v != null ? `${pw.pi.input_v.toFixed(2)} V` : pw.awake_held ? 'keeping awake' : '', <PowerSettings status={status} />)}
      {item('platesolve', 'Plate solving', status?.solver ? (status.solver.download.running ? `downloading ${Math.round(100 * status.solver.download.bytes_done / Math.max(1, status.solver.download.bytes_total))}%` : status.solver.ready ? 'ready' : status.solver.program ? 'needs index files' : 'solver not installed') : '', <PlateSolveSettings status={status} />)}
      {item('buffer', 'RAM buffer', status?.capture ? `${status.capture.buffer_mb} MB` : '', <BufferSettings status={status} />)}
      {item('eclipse', 'Eclipse', `${status?.eclipse_settings?.mode ?? 'auto'}${status?.eclipse ? ' · eclipse now' : ''}${status?.eclipse_settings?.trace_running ? ' · tracing' : ''}`, <EclipseSettings status={status} />)}
      {item('sessionlog', 'Session log', status?.session_log?.enabled ? 'recording' : 'off', <SessionLog status={status} />)}
      {item('guides', 'Guides and glossary', 'tour of the app, what the words mean', <div><p className="hint-text">Short tours that light up the control being explained, in order of complexity, and a glossary of the words the app uses. The ? in the header opens the same list.</p><button type="button" className="wide" onClick={openGuides}>Open the guides</button></div>)}
      {item('startup', 'Startup', status?.startup.enabled ? 'reconnects' : 'manual', <Startup status={status} />)}
    </>
  )
}
