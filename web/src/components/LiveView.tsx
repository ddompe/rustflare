import { eclipseShape } from '../eclipseShape'
import React, { useEffect, useRef, useState } from 'react'
import { useStretch } from '../stretch'
import { api, Status, reportError } from '../api'
import { Display, cssFilter } from '../display'
import { HudLayer, WidgetsPanel, TransparencySlider, useHudLayout } from './Hud'
import { noun, profileOf, why } from '../profile'
import { closeCard, openCard, useCard } from '../pictureCard'
import { PictureCard } from './PictureCard'
import { RegionSelect } from './RegionSelect'
import { RegionApi, regionWhy } from './RegionPanel'
import { regionLabel } from '../region'
import { SolveOverlay } from './SolveOverlay'
import { GotoCard } from './GotoCard'
import { SlewPad } from './SlewPad'
import { FocusCard } from './FocusCard'
import { Rail } from './Rail'
import { Stage } from './Stage'

/** Live image (MJPEG) with display filters, zoom/pan and a measurement overlay in frame-pixel coordinates. */
function WidgetsCard({ hud }: { hud: ReturnType<typeof useHudLayout> }) {
  const [open, , closeIt] = useCard('widgets')
  if (!open) return null
  return <PictureCard id="widgets" title="Widgets" label="Overlay widgets" testId="widgets-card" home="right" onClose={closeIt}><WidgetsPanel api={hud} onClose={closeIt} /></PictureCard>
}

export function LiveView({ status, display, setDisplay, anchorPick, onPicked, onDisplay, region }: { status: Status | null; display: Display; setDisplay: (p: Partial<Display>) => void; anchorPick: boolean; onPicked: () => void; onDisplay: () => void; region: RegionApi }) {
  const [stretch, setStretch] = useStretch()
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null)
  const [, force] = useState(0)
  const cam = status?.camera
  const t = status?.tracking
  const g = status?.guiding
  const sun = status?.sun
  const occ = status?.occluder ?? null
  const shape = sun && occ ? eclipseShape({ x: sun.pos.x, y: sun.pos.y, r: sun.radius }, occ) : ({ kind: 'none' } as const)
  const d = display
  const hud = useHudLayout()
  const [toolsOpen] = useCard('tools')
  const toolsButton = useRef<HTMLButtonElement>(null)
  const tools = { open: toolsOpen, setOpen: (o: boolean) => (o ? openCard('tools') : closeCard('tools')), button: toolsButton }
  const selecting = region.active
  // choosing a region needs the picture as it is: no zoom or pan to move the sensor under the selection
  useEffect(() => { if (selecting) setDisplay({ zoom: 1, panX: 0, panY: 0 }) }, [selecting]) // eslint-disable-line react-hooks/exhaustive-deps

  const clampPan = (zoom: number, px: number, py: number) => {
    const r = box.current!.getBoundingClientRect()
    const mx = (r.width * (zoom - 1)) / 2, my = (r.height * (zoom - 1)) / 2
    return { panX: Math.max(-mx, Math.min(mx, px)), panY: Math.max(-my, Math.min(my, py)) }
  }
  const onWheel = (e: React.WheelEvent) => {
    if (selecting) return
    const zoom = Math.max(1, Math.min(8, d.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    setDisplay({ zoom, ...clampPan(zoom, d.panX, d.panY) })
  }
  const onDown = (e: React.PointerEvent) => { if (selecting) return; drag.current = { x: e.clientX, y: e.clientY, px: d.panX, py: d.panY, moved: false } }
  const onMove = (e: React.PointerEvent) => {
    const s = drag.current
    if (!s || d.zoom <= 1 || selecting) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (Math.abs(dx) + Math.abs(dy) > 3) s.moved = true
    setDisplay(clampPan(d.zoom, s.px + dx, s.py + dy))
  }
  const onUp = async (e: React.PointerEvent) => {
    const s = drag.current
    drag.current = null
    if (!s || s.moved || !anchorPick || !cam) return
    const r = inner.current!.getBoundingClientRect() // already includes zoom/pan
    const x = ((e.clientX - r.left) / r.width) * cam.width
    const y = ((e.clientY - r.top) / r.height) * cam.height
    onPicked()
    try { await api('POST', '/tracking/start', { mode: 'anchor', x, y }) } catch (err) { reportError(err, 'Tracking the feature') }
  }

  const rail = (
    <Rail status={status} zoom={d.zoom} zoomIn={() => { const zoom = Math.min(8, d.zoom * 1.5); setDisplay({ zoom, ...(box.current ? clampPan(zoom, d.panX, d.panY) : {}) }) }} zoomOut={() => { const zoom = Math.max(1, d.zoom / 1.5); setDisplay({ zoom, ...(box.current ? clampPan(zoom, d.panX, d.panY) : {}) }) }} stretch={stretch} toggleStretch={() => setStretch(!stretch)} tools={tools} />
  )
  const toolsCard = toolsOpen && (
    <PictureCard id="tools" title="Tools" label="Picture tools" testId="tools-card" home="right" onClose={() => closeCard('tools')}>
  <div className="tools-sheet" id="tools-sheet" role="group" aria-label="Picture tools">
    <button type="button" onClick={() => { const zoom = Math.min(8, d.zoom * 1.5); setDisplay({ zoom, ...clampPan(zoom, d.panX, d.panY) }) }}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg><span>Zoom in</span>
    </button>
    <button type="button" disabled={d.zoom <= 1} aria-describedby={d.zoom <= 1 ? 'why-zoomout' : undefined} onClick={() => { const zoom = Math.max(1, d.zoom / 1.5); setDisplay({ zoom, ...clampPan(zoom, d.panX, d.panY) }) }}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 10h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg><span>Zoom out</span>
    </button>
    <button type="button" aria-pressed={!!status?.coronagraph?.enabled} className={status?.coronagraph?.enabled ? 'tool-on' : ''} disabled={(!status?.sun && !status?.coronagraph?.enabled) || !!why(profileOf(status), 'corona')} aria-describedby={(!status?.sun && !status?.coronagraph?.enabled) || why(profileOf(status), 'corona') ? 'why-prom' : undefined} title={why(profileOf(status), 'corona') ?? "Black out the Sun's disc to judge the exposure for prominences"} onClick={() => api('PUT', '/coronagraph', { enabled: !status?.coronagraph?.enabled, scale: status?.coronagraph?.scale ?? 1.03 }).catch((e) => reportError(e, 'Prominence view'))}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="10" cy="10" r="4.5" fill="currentColor" /></svg><span>Prominence</span>
    </button>
    <button type="button" aria-pressed={stretch} className={stretch ? 'tool-on' : ''} title="Brighten a dim picture for everyone watching (the recording is not changed)" onClick={() => setStretch(!stretch)}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M2 17L8 16 12 4 18 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /><path d="M2 17.5h16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".6" /></svg><span>Stretch</span>
    </button>
    <button type="button" aria-pressed={d.overlays} className={d.overlays ? 'tool-on' : ''} title="Crosshair, rings and Sun marks on the picture. Off shows the bare image." onClick={() => setDisplay({ overlays: !d.overlays })}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M1.5 10S5 4.5 10 4.5 18.5 10 18.5 10 15 15.5 10 15.5 1.5 10 1.5 10z" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="10" cy="10" r="2.5" fill="currentColor" />{!d.overlays && <path d="M3 17L17 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}</svg><span>Overlays</span>
    </button>
    <button type="button" aria-haspopup="dialog" onClick={() => { closeCard('tools'); openCard('widgets') }}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><rect x="2.5" y="2.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" /><rect x="11.5" y="2.5" width="6" height="7" rx="1.5" fill="currentColor" /><rect x="2.5" y="11.5" width="7" height="6" rx="1.5" fill="currentColor" /><rect x="11.5" y="11.5" width="6" height="6" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg><span>Widgets</span>
    </button>
    <button type="button" onClick={() => { closeCard('tools'); onDisplay() }}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 5h8M15 5h2M3 10h2M9 10h8M3 15h8M15 15h2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /><circle cx="13" cy="5" r="2" fill="currentColor" /><circle cx="7" cy="10" r="2" fill="currentColor" /><circle cx="13" cy="15" r="2" fill="currentColor" /></svg><span>Display</span>
    </button>
    <button type="button" disabled={!!regionWhy(status)} aria-describedby={regionWhy(status) ? 'why-region' : undefined} onClick={() => { closeCard('tools'); region.start() }}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M2.5 6V2.5H6M14 2.5h3.5V6M17.5 14v3.5H14M6 17.5H2.5V14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /><rect x="6.5" y="6.5" width="7" height="7" rx="1" fill="currentColor" /></svg><span>Region…</span>
    </button>
    {regionWhy(status) && <p className="gate-why hint-text tools-why" id="why-region">Region is off: {regionWhy(status)}</p>}
    {d.zoom <= 1 && <p className="gate-why hint-text tools-why" id="why-zoomout">Zoom out is off: the picture is not zoomed in.</p>}
    {!status?.sun && !status?.coronagraph?.enabled && <p className="gate-why hint-text tools-why" id="why-prom">Prominence is off: {why(profileOf(status), 'corona') ?? 'it needs the Sun in view.'}</p>}
  </div>
      <TransparencySlider api={hud} />
    </PictureCard>
  )
  const widgetsCard = <WidgetsCard hud={hud} />
  const cards = <Stage opacity={hud.opacity}>{!!cam && !selecting && <HudLayer status={status} api={hud} previewFps={d.fps} />}<SolveOverlay status={status} /><GotoCard status={status} /><SlewPad status={status} /><FocusCard status={status} />{toolsCard}{widgetsCard}</Stage>
  if (!cam) return <div className="live-row">{rail}<div className="live-main"><div className="placeholder"><div><b>No camera open</b><br />Open a camera to see the {noun(profileOf(status))}.</div></div>{cards}</div></div>
  const W = cam.width, H = cam.height
  const stroke = Math.max(1.5, W / 500) / d.zoom
  const cx = W / 2, cy = H / 2


  const matrix = (r: number, gc: number, b: number) => `${r} 0 0 0 0  ${gc} 0 0 0 0  ${b} 0 0 0 0  0 0 0 1 0`
  const hint = d.zoom > 1 ? `${d.zoom.toFixed(1)}×` : ''

  return (
    <div className="live-row">
    {!selecting && rail}
    <div className="live-main">
    <div className="live-wrap" style={{ '--ar': W / H } as React.CSSProperties}>
    <div ref={box} className={`live ${anchorPick ? 'pick' : ''}`}
      onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onDoubleClick={() => { if (!selecting) setDisplay({ zoom: 1, panX: 0, panY: 0 }) }}>
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <filter id="rf-gamma" colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="gamma" exponent={1 / d.gamma} /><feFuncG type="gamma" exponent={1 / d.gamma} /><feFuncB type="gamma" exponent={1 / d.gamma} />
          </feComponentTransfer>
        </filter>
        <filter id="rf-tint-none"><feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" /></filter>
        <filter id="rf-tint-orange" colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={matrix(1, 0.5, 0.08)} /></filter>
        <filter id="rf-tint-red" colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={matrix(1, 0.12, 0.05)} /></filter>
      </svg>
      <div ref={inner} className="zoomed" style={{ transform: `translate(${d.panX}px, ${d.panY}px) scale(${d.zoom})` }}>
        <img src={`/stream.mjpg?fps=${d.fps}`} alt="live view" draggable={false} style={{ filter: cssFilter(d) }} onLoad={() => force((n) => n + 1)} />
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" style={d.overlays ? undefined : { display: 'none' }}>
          <g fill="none" strokeWidth={stroke}>
            {d.grid && <path stroke="#ff3b30" opacity={0.4} d={`M${W / 3} 0V${H}M${(2 * W) / 3} 0V${H}M0 ${H / 3}H${W}M0 ${(2 * H) / 3}H${W}`} />}
            {d.rings > 0 && (
              <g stroke="#ff3b30" opacity={0.9}>
                {Array.from({ length: d.rings }, (_, i) => <circle key={i} cx={cx} cy={cy} r={((i + 1) / d.rings) * (d.ringSize / 100) * H} />)}
              </g>
            )}
            {d.crosshair && <path stroke="#ff3b30" opacity={0.7} d={`M0 ${cy}H${W}M${cx} 0V${H}`} />}
            {(d.sunOutline || d.sunCentre) && sun && (
              <g stroke="#22d3ee" strokeWidth={stroke * 1.6}>
                {d.sunOutline && (shape.kind === 'none' || shape.kind === 'annular'
                  ? <circle cx={sun.pos.x} cy={sun.pos.y} r={sun.radius} strokeDasharray={sun.partial ? `${stroke * 4} ${stroke * 4}` : undefined} />
                  // an eclipse: the whole disc dashed (where the Sun is, hidden part included), the lit part solid (its edge is the Sun's arc and the Moon's)
                  : <circle cx={sun.pos.x} cy={sun.pos.y} r={sun.radius} strokeDasharray={`${stroke * 2} ${stroke * 5}`} opacity={0.7} data-eclipse={shape.kind} />)}
                {d.sunOutline && shape.kind === 'cut' && <path d={shape.lit} data-lit="" />}
                {d.sunOutline && occ && shape.kind !== 'none' && <circle cx={occ.x} cy={occ.y} r={occ.r} stroke="#fb923c" strokeDasharray={occ.predicted ? `${stroke * 3} ${stroke * 3}` : undefined} data-moon={occ.predicted ? 'predicted' : 'measured'} />}
                {d.sunCentre && <circle cx={sun.pos.x} cy={sun.pos.y} r={stroke * 3} fill="#22d3ee" />}
                {d.sunCentre && Math.hypot(sun.pos.x - cx, sun.pos.y - cy) > H * 0.02 && (
                  <>
                    <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#fb923c" /></marker></defs>
                    <line x1={sun.pos.x} y1={sun.pos.y} x2={cx} y2={cy} stroke="#fb923c" strokeWidth={stroke * 2} markerEnd="url(#arrow)" />
                  </>
                )}
              </g>
            )}
            {g?.target && (
              <g stroke="#4ade80" strokeWidth={stroke * 1.6}>
                <circle cx={g.target[0]} cy={g.target[1]} r={W / 60} />
                <path d={`M${g.target[0] - W / 40} ${g.target[1]}h${W / 20}M${g.target[0]} ${g.target[1] - W / 40}v${W / 20}`} />
              </g>
            )}
            {t && (
              <g stroke={t.lost ? '#f87171' : '#fbbf24'} strokeWidth={stroke * 1.6}>
                {/* the tracked circle is the Sun outline (one model), so only the centre mark is drawn here */}
                {t.mode === 'anchor' && <rect x={t.x - 32} y={t.y - 32} width={64} height={64} />}
                <path d={`M${t.x - W / 50} ${t.y}h${W / 25}M${t.x} ${t.y - W / 50}v${W / 25}`} />
              </g>
            )}
          </g>
        </svg>
      </div>
      {selecting && region.ready && region.sel && region.limits && region.sensor && (
        <RegionSelect rect={region.sel.rect} limits={region.limits} sensor={region.sensor} ratio={region.sel.ratio} onChange={region.update} onConfirm={region.apply} onCancel={region.cancel} />
      )}
      <div className="hud" data-testid="size-label">{status?.roi ? regionLabel({ x: status.roi.x, y: status.roi.y, w: status.roi.width, h: status.roi.height }, { w: status.roi.sensor_width, h: status.roi.sensor_height }, status.roi.limits) : `${W}×${H}`}{hint && ` · ${hint}`}</div>
      {anchorPick && <div className="hint" role="status">Tap a feature (sunspot, filament, plage) to track it</div>}
    </div>
    </div>
    {!selecting && cards}
    </div>
    </div>
  )
}
