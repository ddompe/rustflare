import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/** The picture's slot beside the rail: where a card opens (it can then be dragged over the whole page, see PictureCard), and the one transparency every widget and card shares. */
export const StageCtx = createContext<{ el: HTMLElement | null; compact: boolean; opacity?: number }>({ el: null, compact: false })
export const useStage = () => useContext(StageCtx)

/** Below this height (a phone in portrait) the cards use their compact form. */
const COMPACT_BELOW = 360

export function Stage({ children, opacity, full }: { children: ReactNode; /** Hide controls: the stage is the whole screen above the status line (a portal, because the picture's slot contains fixed positioning) */ full?: boolean; /** one transparency for every widget and card on the stage (0.25 to 1) */ opacity?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ el: HTMLElement | null; compact: boolean }>({ el: null, compact: false })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setState((s) => { const compact = el.clientHeight < COMPACT_BELOW; return s.el === el && s.compact === compact ? s : { el, compact } })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [full])
  const ctx = useMemo(() => ({ ...state, opacity }), [state, opacity])
  const node = <div className={`stage${full ? ' stage-full' : ''}`} ref={ref} style={opacity != null ? ({ '--hud-a': opacity } as React.CSSProperties) : undefined} data-compact={state.compact ? '1' : undefined}><StageCtx.Provider value={ctx}>{children}</StageCtx.Provider></div>
  return full ? createPortal(node, document.body) : node
}
