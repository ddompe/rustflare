import { ReactNode, useEffect } from 'react'

/**
 * A card over the picture. Every one closes the same way: a labelled Close button in a header that stays put, Escape, or the chip that opened it.
 * Pointer events stop here so that touching a card never pans or picks on the picture under it.
 */
export function PictureCard({ title, label, testId, onClose, children, side = 'right', escape = true }: { title: string; label?: string; testId?: string; onClose: () => void; children: ReactNode; side?: 'left' | 'right'; escape?: boolean }) {
  useEffect(() => {
    if (!escape) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [escape, onClose])
  return (
    <div className={`solve-card pcard-${side}`} role="dialog" aria-label={label ?? title} data-testid={testId} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="solve-head">
        <b>{title}</b>
        <button type="button" className="solve-x" aria-label="Close" onClick={onClose}>Close ✕</button>
      </div>
      {children}
    </div>
  )
}
