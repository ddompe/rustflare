import { api, Optics, Status } from '../api'
import { profileOf } from '../profile'
import { ErrorLine, useAction } from './ui'

const BODY: Record<string, string> = { sun_white: 'Sun', sun_ha: 'Sun', moon: 'Moon', planet: 'planet', other: 'target' }
export const differs = (o: Optics) => o.suggested_multiplier != null && o.focal_length_mm != null && Math.abs(o.suggested_multiplier / o.focal_multiplier - 1) > 0.03

/**
 * The one place that compares the optical setup with what the picture says and offers to adopt it. What the picture says comes from the stars (a plate
 * solve measured the scale: the better number, no disc needed) or, failing that, from the size of the Sun, Moon or planet in it; the server picks
 * (`optics.measured_source`) and the wording follows. Shown in More, Optics and under a plate solve's result, so there is one way to correct the optics.
 */
export function MeasuredScale({ status }: { status: Status | null }) {
  const o = status?.optics
  const { err, run } = useAction()
  if (!o) return null
  const body = BODY[profileOf(status)] ?? 'target'
  const apply = (focal: number | null, mult: number) => run(async () => { await api('PUT', '/optics', { focal_length_mm: focal, focal_multiplier: mult, pixel_size_um: o.pixel_size_override_um, binning: o.binning }) })
  const stars = o.measured_source === 'stars'
  const what = stars ? 'the stars in the plate solve' : `the measured size of the ${body}`
  const sm = o.suggested_multiplier
  const eff = o.suggested_effective_focal_mm
  let out = null
  if (o.focal_length_mm == null) {
    out = eff != null ? (
      <div className="measure">
        <p className="hint-text">No focal length entered, but {what} implies an effective focal length of about {eff.toFixed(0)} mm.</p>
        <button type="button" className="wide" onClick={() => apply(Math.round(eff), 1)}>Set effective focal length to {eff.toFixed(0)} mm</button>
      </div>
    ) : null
  } else if (sm == null) {
    out = null
  } else if (!differs(o)) {
    out = <p className="hint-text measure ok-line">Barlow/reducer matches {what} ({o.focal_multiplier}×).</p>
  } else {
    const rough = !stars && o.expected_radius_px != null && o.expected_radius_px > 1400
    out = (
      <div className="measure">
        {stars ? (
          <p className="measure-line">Size check: the stars say this picture is <b>{o.measured_scale_arcsec_px?.toFixed(3)}″ per pixel</b>, but this setup ({o.focal_length_mm} mm × {o.focal_multiplier}) predicts <b>{o.scale_arcsec_per_px?.toFixed(3)}″</b>. That would mean a Barlow/reducer factor of <b>{sm.toFixed(2)}×</b>, an effective focal length of <b>{eff?.toFixed(0)} mm</b>.</p>
        ) : (
          <p className="measure-line">Size check: the edge of the {body} in the picture fits a radius of <b>{o.measured_radius_px?.toFixed(0)} px</b>, but this setup ({o.focal_length_mm} mm × {o.focal_multiplier}) predicts <b>{o.expected_radius_px?.toFixed(0)} px</b>. That would mean a Barlow/reducer factor of <b>{sm.toFixed(2)}×</b>.</p>
        )}
        {rough && <p className="hint-text">The {body} is bigger than the picture here, so only a short arc of its edge is seen and the radius from it is rough. Trust it only after checking on a whole disc, or with a longer arc.</p>}
        <p className="hint-text">A Barlow's real factor depends on the spacing between the lens and the sensor: extension tubes raise it, and a reducer gives its stated factor only at its specified back-focus distance. The measured value is the one to trust.</p>
        <div className="btnrow tight wrap">
          <button type="button" className="primary grow" onClick={() => apply(o.focal_length_mm, Math.round(sm * 1000) / 1000)}>Use measured {sm.toFixed(2)}×</button>
          {eff != null && <button type="button" className="grow" onClick={() => apply(Math.round(eff), 1)}>Or set the focal length to {eff.toFixed(0)} mm</button>}
        </div>
      </div>
    )
  }
  return <>{out}<ErrorLine error={err} /></>
}
