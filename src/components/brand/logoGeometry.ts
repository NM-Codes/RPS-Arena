/**
 * Geometry of the RPS emblem (viewBox 0 0 100 100). Three move glyphs sit on a ring at 120 degree steps, joined by
 * clockwise arcs with arrowheads that read as the "beats" cycle: Rock -> Scissors -> Paper -> Rock. A small yellow
 * triangle in the centre points at the three moves.
 */

export const CENTER = 50
export const RING_RADIUS = 37

/** Angle 0 points right; angles grow clockwise on screen (SVG y grows downwards). */
export function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const a = (angleDeg * Math.PI) / 180
  return { x: round(CENTER + radius * Math.cos(a)), y: round(CENTER + radius * Math.sin(a)) }
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

export type MoveId = 'rock' | 'scissors' | 'paper'

/** Clockwise order is the beats order: each move beats the next one. */
export const SLOTS: readonly { move: MoveId; angle: number }[] = [
  { move: 'rock', angle: -90 },
  { move: 'scissors', angle: 30 },
  { move: 'paper', angle: 150 },
]

/** Room each glyph keeps free on the ring, in degrees on each side. */
const GAP_DEG = 25
const ARROW_LEN = 5.2
const ARROW_HALF = 3.6

export type Arc = { d: string; head: string }

/** Arc from one glyph to the next (clockwise), with a chevron arrowhead at its end. */
export function arcBetween(fromAngle: number, toAngle: number): Arc {
  const start = polar(fromAngle + GAP_DEG, RING_RADIUS)
  const endAngle = toAngle - GAP_DEG
  const end = polar(endAngle, RING_RADIUS)
  const d = `M${start.x} ${start.y}A${RING_RADIUS} ${RING_RADIUS} 0 0 1 ${end.x} ${end.y}`

  // Clockwise tangent at the end of the arc, and the outward normal.
  const t = ((endAngle + 90) * Math.PI) / 180
  const n = (endAngle * Math.PI) / 180
  const tip = { x: round(end.x + Math.cos(t) * 1.2), y: round(end.y + Math.sin(t) * 1.2) }
  const baseX = tip.x - Math.cos(t) * ARROW_LEN
  const baseY = tip.y - Math.sin(t) * ARROW_LEN
  const wingA = { x: round(baseX + Math.cos(n) * ARROW_HALF), y: round(baseY + Math.sin(n) * ARROW_HALF) }
  const wingB = { x: round(baseX - Math.cos(n) * ARROW_HALF), y: round(baseY - Math.sin(n) * ARROW_HALF) }
  const head = `M${wingA.x} ${wingA.y}L${tip.x} ${tip.y}L${wingB.x} ${wingB.y}`
  return { d, head }
}

export const ARCS: readonly Arc[] = SLOTS.map((slot, i) => arcBetween(slot.angle, SLOTS[(i + 1) % SLOTS.length].angle + (i === SLOTS.length - 1 ? 360 : 0)))

/** Centre triangle, vertices pointing at the three glyphs. */
export const CORE_TRIANGLE = SLOTS.map((s) => polar(s.angle, 10))
  .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
  .join('')
  .concat('Z')

/**
 * Glyphs in local coordinates around (0, 0), about 24 units across, drawn with round white strokes.
 * `detail` paths are the small pink accents.
 */
export const GLYPHS: Record<MoveId, { strokes: readonly string[]; circles: readonly { cx: number; cy: number; r: number }[]; detail: readonly string[]; dots: readonly { cx: number; cy: number; r: number }[] }> = {
  // A boulder: an irregular rounded polygon with one facet line.
  rock: {
    strokes: ['M-11.5 6L-9 -4.5L-2 -10L7.5 -8.5L11.5 1.5L8 9.5L-5 10.5Z', 'M-2 -10L-0.5 -1.5L11.5 1.5'],
    circles: [],
    detail: [],
    dots: [],
  },
  // Open scissors: two finger loops, crossed blades, a pink pivot.
  scissors: {
    strokes: ['M-2.6 3.6L7.5 -11', 'M2.6 3.6L-7.5 -11'],
    circles: [
      { cx: -5, cy: 7.2, r: 4.1 },
      { cx: 5, cy: 7.2, r: 4.1 },
    ],
    detail: [],
    dots: [{ cx: 0, cy: -0.2, r: 1.7 }],
  },
  // A sheet with a folded corner and two pink lines of "text".
  paper: {
    strokes: ['M-8 -11H3.5L9 -5.5V11H-8Z', 'M3.5 -11V-5.5H9'],
    circles: [],
    detail: ['M-4 0.5H5M-4 5.5H2'],
    dots: [],
  },
}
