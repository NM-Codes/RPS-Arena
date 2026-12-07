import type { Modifier, Move } from '../types/game'

const BEATS: Record<Move, Move> = {
  rock: 'scissors',
  scissors: 'paper',
  paper: 'rock',
}

/** True when `a` beats `b`. */
export function beats(a: Move, b: Move): boolean {
  return BEATS[a] === b
}

/**
 * points = b / n (+ modifier.value if the player picked modifier.move),
 * where n = players who picked the same move and b = players who picked
 * the move it beats. Non-submitters (null) score 0, count in neither
 * b nor n, and get no modifier.
 */
export function scoreRound(
  moves: Record<string, Move | null>,
  modifier: Modifier,
): Record<string, number> {
  const counts: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 }
  for (const move of Object.values(moves)) {
    if (move !== null) counts[move]++
  }

  const points: Record<string, number> = {}
  for (const [id, move] of Object.entries(moves)) {
    if (move === null) {
      points[id] = 0
      continue
    }
    const base = counts[BEATS[move]] / counts[move]
    points[id] = base + (move === modifier.move ? modifier.value : 0)
  }
  return points
}

const EPSILON = 1e-9

/** Ids with the highest total (within float tolerance); ties share the win. */
export function getWinners(totals: Record<string, number>): string[] {
  const entries = Object.entries(totals)
  if (entries.length === 0) return []
  const max = Math.max(...entries.map(([, total]) => total))
  return entries.filter(([, total]) => max - total < EPSILON).map(([id]) => id)
}
