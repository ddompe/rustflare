import { api, Status, reportError } from '../api'
import { Display } from '../display'
import { Field, RangeField, Switch } from './ui'
import { useStretch } from '../stretch'
import { noun, profileOf, why } from '../profile'
import { Why } from './Profile'
import { PictureCard } from './PictureCard'
import { useCard } from '../pictureCard'

/** How the picture is shown (display only: recordings are untouched). Opened from the picture's rail; it used to be a row in More. */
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

/** A card on the picture, so the picture stays in view while it is adjusted. */
export function DisplayCard({ status, display, setDisplay, reset }: { status: Status | null; display: Display; setDisplay: (p: Partial<Display>) => void; reset: () => void }) {
  const [open, , closeIt] = useCard('display')
  if (!open) return null
  return (
    <PictureCard id="display" title="Display" label="Display" testId="display-card" home="right" onClose={closeIt}>
      <DisplaySettings d={display} set={setDisplay} reset={reset} status={status} />
    </PictureCard>
  )
}
