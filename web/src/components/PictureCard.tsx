import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStage } from './Stage'

const KEY = 'rf.cardpos.'
const load = (id: string): { x: number; y: number } | null => { try { const v = JSON.parse(localStorage.getItem(KEY + id) ?? 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null } catch { return null } }

/**
 * A card that floats on the stage. Drag it by its header anywhere on the stage (it is kept inside, and pulled back when the window changes);
 * its place is remembered per card. Every card closes the same way: a labelled Close button in the header, Escape, or its rail icon. A card
 * can be collapsed to its header, which keeps anything in `extra` (a STOP) reachable. Closing never stops what runs behind it.
 */
export function PictureCard({ id, title, label, testId, onClose, children, extra, home = 'left', escape = true }: { id: string; title: string; label?: string; testId?: string; onClose: () => void; children: ReactNode; /** stays in the header when collapsed */ extra?: ReactNode; home?: 'left' | 'right'; escape?: boolean }) {
  const { el: stage, compact } = useStage()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => load(id))
  const [collapsed, setCollapsed] = useState(false)
  const drag = useRef<{ dx: number; dy: number } | null>(null)

  useEffect(() => {
    if (!escape) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [escape, onClose])

  const clamp = useCallback((x: number, y: number) => {
    const s = stage?.getBoundingClientRect(), c = ref.current?.getBoundingClientRect()
    if (!s || !c) return { x, y }
    return { x: Math.min(Math.max(0, s.width - c.width), Math.max(0, x)), y: Math.min(Math.max(0, s.height - c.height), Math.max(0, y)) }
  }, [stage])

  // pulled back inside when the stage or the card changes size (rotating the phone, collapsing, a longer result)
  useLayoutEffect(() => {
    if (!stage || !ref.current) return
    const fit = () => setPos((p) => { if (!p) return p; const q = clamp(p.x, p.y); return q.x === p.x && q.y === p.y ? p : q })
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(stage); ro.observe(ref.current)
    return () => ro.disconnect()
  }, [stage, clamp, collapsed])

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    const s = stage?.getBoundingClientRect(), c = ref.current?.getBoundingClientRect()
    if (!s || !c) return
    drag.current = { dx: e.clientX - c.left, dy: e.clientY - c.top }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* synthetic pointer */ }
    setPos({ x: c.left - s.left, y: c.top - s.top })
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current, s = stage?.getBoundingClientRect()
    if (!d || !s) return
    setPos(clamp(e.clientX - s.left - d.dx, e.clientY - s.top - d.dy))
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    setPos((p) => { if (p) localStorage.setItem(KEY + id, JSON.stringify(p)); return p })
  }

  return (
    <div ref={ref} className={`solve-card pcard-${home}${compact ? ' compact' : ''}${collapsed ? ' collapsed' : ''}`} style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined} role="dialog" aria-label={label ?? title} data-testid={testId} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="solve-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} title="Drag to move">
        <span className="grip" aria-hidden="true">⋮⋮</span>
        <b>{title}</b>
        {collapsed && extra}
        <button type="button" className="solve-fold" aria-expanded={!collapsed} aria-label={collapsed ? 'Expand' : 'Collapse'} onClick={() => setCollapsed(!collapsed)}>{collapsed ? '▾' : '▴'}</button>
        <button type="button" className="solve-x" aria-label="Close" onClick={onClose}>Close ✕</button>
      </div>
      <div hidden={collapsed}>{children}</div>
    </div>
  )
}
