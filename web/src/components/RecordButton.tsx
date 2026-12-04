/**
 * The round record control. Idle: a red filled circle. While something runs, a ring around it fills with the share done (the whole sequence, or the
 * long exposure in progress) and a stop square takes the place of the circle. The shape says the state, not the colour alone, and the ring is a
 * track plus an arc, so it also reads in sunlight.
 */
export function RecordGlyph({ stop, fraction, pulse }: { stop?: boolean; fraction?: number | null; pulse?: boolean }) {
  const R = 22, C = 2 * Math.PI * R
  const f = fraction == null ? null : Math.min(1, Math.max(0, fraction))
  return (
    <svg className={`rec-glyph ${pulse && f == null ? 'pulse' : ''}`} viewBox="0 0 52 52" width="52" height="52" aria-hidden="true">
      <circle cx="26" cy="26" r={R} fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="3.5" />
      {f != null && f > 0 && <circle cx="26" cy="26" r={R} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${C * f} ${C}`} transform="rotate(-90 26 26)" />}
      {stop ? <rect x="17.5" y="17.5" width="17" height="17" rx="3" fill="currentColor" /> : <circle cx="26" cy="26" r="15" fill="#e5322d" stroke="#fff" strokeWidth="1.5" />}
    </svg>
  )
}
