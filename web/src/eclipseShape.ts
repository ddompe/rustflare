/**
 * The Sun's silhouette in an eclipse: the lit part is the Sun's disc with the Moon's disc cut out of it. The outline is drawn as the Sun's own
 * arc outside the Moon and the Moon's arc inside the Sun, which is what is left of the disc's edge in the picture.
 */
export interface Disc { x: number; y: number; r: number }

export type EclipseShape =
  | { kind: 'none' } // the Moon is not on the Sun
  | { kind: 'cut'; lit: string } // part of the disc is lit: the path of its edge
  | { kind: 'covered' } // the Sun is entirely behind the Moon (totality)
  | { kind: 'annular' } // the Moon is entirely inside the Sun's disc (a ring is left)

const f = (n: number) => n.toFixed(1)

export function eclipseShape(sun: Disc, moon: Disc): EclipseShape {
  const dx = moon.x - sun.x
  const dy = moon.y - sun.y
  const d = Math.hypot(dx, dy)
  if (d >= sun.r + moon.r) return { kind: 'none' }
  if (moon.r >= sun.r && d <= moon.r - sun.r) return { kind: 'covered' }
  if (d <= sun.r - moon.r) return { kind: 'annular' }
  const ux = dx / d
  const uy = dy / d
  // the chord where the two edges cross: `a` along the line of centres from the Sun's centre, `h` either side of it
  const a = (sun.r * sun.r - moon.r * moon.r + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, sun.r * sun.r - a * a))
  const [px, py] = [-uy, ux] // perpendicular, a quarter turn on the screen (y down)
  const bx = sun.x + a * ux
  const by = sun.y + a * uy
  const p1 = [bx + h * px, by + h * py] // the crossing at +, then round the far side of the Sun to the one at -
  const p2 = [bx - h * px, by - h * py]
  const sunLarge = a > 0 ? 1 : 0 // the Sun's arc away from the Moon is the long way round when the chord is on the Moon's side of the centre
  const moonLarge = d - a < 0 ? 1 : 0
  const lit = `M${f(p1[0])} ${f(p1[1])}A${f(sun.r)} ${f(sun.r)} 0 ${sunLarge} 1 ${f(p2[0])} ${f(p2[1])}A${f(moon.r)} ${f(moon.r)} 0 ${moonLarge} 0 ${f(p1[0])} ${f(p1[1])}Z`
  return { kind: 'cut', lit }
}
