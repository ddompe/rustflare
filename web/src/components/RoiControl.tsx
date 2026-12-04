import { api, Status } from '../api'
import { isCentred, isFull } from '../region'
import { RegionApi, regionWhy } from './RegionPanel'
import { ErrorLine, Segmented, useAction } from './ui'

/** Region of interest: read out only part of the sensor for a higher frame rate. The presets are centred and instant; Region... chooses any window by dragging. */
export function RoiControl({ status, region }: { status: Status | null; region: RegionApi }) {
  const { err, busy, run } = useAction()
  const r = status?.roi
  if (!r) return <p className="hint-text">This camera cannot report its sensor size, so a region of interest is not available.</p>
  const rect = { x: r.x, y: r.y, w: r.width, h: r.height }
  const sensor = { w: r.sensor_width, h: r.sensor_height }
  const centred = isCentred(rect, sensor, r.limits)
  const frac = isFull(rect, sensor, r.limits) ? '1' : String(Math.round((r.width / r.sensor_width) * 100) / 100)
  const known = ['1', '0.75', '0.5', '0.25']
  const bin0 = Math.max(1, status?.camera?.binning ?? 1)
  const [pw, ph, px, py] = [r.width, r.height, r.x, r.y].map((v) => Math.round(v / bin0))
  const idle = status?.capture.state === 'idle'
  const why = regionWhy(status)
  const modes = status?.camera?.binning_modes ?? [1]
  const bin = status?.camera?.binning ?? 1
  return (
    <div>
      {modes.length > 1 && (
        <>
          <div className="sub-h" aria-hidden="true">Binning</div>
          <Segmented label="Binning" value={String(bin)} onChange={(v) => { if (idle && !busy) run(() => api('PUT', '/camera/binning', { bin: parseInt(v, 10) })) }} disabled={!idle}
            options={modes.map((m) => ({ id: String(m), label: m === 1 ? 'None' : `${m}×${m}` }))} />
          <div className="hint-text">The camera adds up {bin > 1 ? `${bin}×${bin}` : 'neighbouring'} pixels: smaller pictures, more signal in each pixel, a higher frame rate. A ZWO colour camera keeps its colour when binned. Changing it reads the whole sensor again, restarts tracking, and darks and flats must be retaken. The picture scale in the optical setup follows.{!idle ? ' Not while recording.' : ''}</div>
        </>
      )}
      <div className="sub-h" aria-hidden="true">Region size</div>
      <Segmented label="Frame size" value={centred && known.includes(frac) ? frac : ''} onChange={(v) => { if (idle && !busy) run(() => api('PUT', '/camera/roi', { fraction: parseFloat(v) })) }}
        options={[{ id: '1', label: 'Full' }, { id: '0.75', label: '75 %' }, { id: '0.5', label: '50 %' }, { id: '0.25', label: '25 %' }]} />
      <div className="btnrow">
        <button type="button" className="grow" disabled={!!why} aria-describedby={why ? 'why-region-cam' : undefined} onClick={region.start}>Region…</button>
      </div>
      {why && <div className="gate-why hint-text" id="why-region-cam" role="note"><b>Region…</b> is off: {why}</div>}
      <div className="hint-text">Now {pw}×{ph}{isFull(rect, sensor, r.limits) ? '' : centred ? ', centred' : ` at ${px}, ${py}`} of {Math.floor(r.sensor_width / bin)}×{Math.floor(r.sensor_height / bin)} pixels{bin > 1 ? ` (${bin}×${bin} binned: sizes and offsets here are picture pixels)` : ''}. The presets are centred. Region… lets you drag any window over the whole picture, with a size, an offset and an aspect lock. A smaller region reads out faster (higher fps over the same USB link) and makes smaller files. Changing it restarts tracking, and flats and darks must be retaken for the new size.{!idle ? ' Not while recording.' : ''}</div>
      <ErrorLine error={err} />
    </div>
  )
}
