import { ReactNode, useLayoutEffect, useRef, useState } from 'react'
import glossary from '../content/glossary.json'
import { usePopover } from './ui'

export interface GlossaryEntry { id: string; term: string; short: string }
export const GLOSSARY = glossary as GlossaryEntry[]
const BY_ID = new Map(GLOSSARY.map((g) => [g.id, g]))

/**
 * A word the app uses that a newcomer may not know, with a small i after it: tap it for a one-sentence meaning. The words come from
 * one list (content/glossary.json), the same one the guided tour and the manual's glossary page use.
 */
export function Term({ id, children }: { id: string; children?: ReactNode }) {
  const e = BY_ID.get(id)
  const pop = usePopover()
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const bubble = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!pop.open || !pop.button.current) { setPos(null); return }
    const r = pop.button.current.getBoundingClientRect()
    const w = Math.min(320, window.innerWidth - 16)
    const h = bubble.current?.offsetHeight ?? 110
    const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8))
    const below = r.bottom + 8 + h < window.innerHeight
    setPos({ left, top: below ? r.bottom + 8 : Math.max(8, r.top - 8 - h) })
  }, [pop.open, pop.button])
  if (!e) return <>{children}</>
  return (
    <span className="term" ref={pop.box}>
      {children ?? e.term}
      <button ref={pop.button} type="button" className="term-i" aria-label={`What is ${e.term}?`} aria-expanded={pop.open} onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); pop.setOpen(!pop.open) }}><span aria-hidden="true">i</span></button>
      {pop.open && (
        <div ref={bubble} className="term-bubble" role="dialog" aria-label={e.term} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}>
          <b>{e.term}</b>
          <p>{e.short}</p>
        </div>
      )}
    </span>
  )
}

/** Text with `[[id]]` or `[[id|words shown]]` marks turned into Terms. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(\[\[[a-z0-9-]+(?:\|[^\]]+)?\]\])/g)
  return <>{parts.map((p, i) => {
    const m = /^\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]$/.exec(p)
    if (!m) return p
    return <Term key={i} id={m[1]}>{m[2] ?? BY_ID.get(m[1])?.term.toLowerCase() ?? m[1]}</Term>
  })}</>
}
