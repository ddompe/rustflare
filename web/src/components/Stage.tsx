import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react'

/** The area the cards float in: the picture's slot beside the rail (the tab panel, the tab bar and the status line are outside it). */
export const StageCtx = createContext<{ el: HTMLElement | null; compact: boolean }>({ el: null, compact: false })
export const useStage = () => useContext(StageCtx)

/** Below this height (a phone in portrait) the cards use their compact form. */
const COMPACT_BELOW = 360

export function Stage({ children }: { children: ReactNode }) {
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
  }, [])
  return <div className="stage" ref={ref} data-compact={state.compact ? '1' : undefined}><StageCtx.Provider value={state}>{children}</StageCtx.Provider></div>
}
