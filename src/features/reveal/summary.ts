import { MOVES, type Move, type RoundResult } from '../../types/game'
import { MOVE_META, formatSigned } from '../game/moves'

const BEATEN_BY: Record<Move, Move> = { rock: 'scissors', paper: 'rock', scissors: 'paper' }
const EPSILON = 1e-9

/** At least one decimal, at most two: 3 -> "3.0", 2.5 -> "2.5", 1/3 -> "0.33". */
export function formatValue(value: number): string {
  const two = value.toFixed(2)
  return two.endsWith('0') ? value.toFixed(1) : two
}

export function beatenMove(move: Move): Move {
  return BEATEN_BY[move]
}

function played(result: RoundResult): Move[] {
  return MOVES.filter((m) => result.counts[m] > 0)
}

/** The move picked by the fewest players, or null when that is not unique. */
export function minorityMove(result: RoundResult): Move | null {
  const groups = played(result)
  if (groups.length < 2) return null
  const min = Math.min(...groups.map((m) => result.counts[m]))
  const lowest = groups.filter((m) => result.counts[m] === min)
  return lowest.length === 1 ? lowest[0] : null
}

function topScore(result: RoundResult): number {
  return Math.max(0, ...Object.values(result.points))
}

/** True when the unique smallest group beat someone and took the top round score. */
export function minorityWon(result: RoundResult): boolean {
  const minority = minorityMove(result)
  if (minority === null || result.counts[BEATEN_BY[minority]] === 0) return false
  const top = topScore(result)
  if (top <= 0) return false
  return Object.entries(result.moves).some(
    ([id, move]) => move === minority && top - (result.points[id] ?? 0) < EPSILON,
  )
}

export function headline(result: RoundResult): string {
  const groups = played(result)
  if (groups.length === 1) return `Everyone played ${MOVE_META[groups[0]].label} — nobody beat anyone`
  return minorityWon(result) ? 'The minority won this round' : `Round ${result.round} results`
}

export function calculationLine(result: RoundResult, youId: string): string {
  const move = result.moves[youId] ?? null
  if (move === null) return "You didn't play this round: 0 points"

  const n = result.counts[move]
  const beaten = BEATEN_BY[move]
  const b = result.counts[beaten]
  const base = b / n
  const verb = b === 0 ? `${MOVE_META[move].label} beat nobody` : `${MOVE_META[move].label} beats ${b} ${MOVE_META[beaten].label}`
  const division = `${b} ÷ ${n} = ${formatValue(base)}`
  if (result.modifier.move !== move) return `${verb} · ${division} points`
  const total = formatValue(result.points[youId] ?? 0)
  return `${verb} · ${division} · ${formatSigned(result.modifier.value)} modifier = ${total} points`
}

export function announcement(result: RoundResult, youId: string): string {
  const prefix = `Round ${result.round} revealed.`
  if ((result.moves[youId] ?? null) === null) return `${prefix} You didn't play, so you scored 0 points.`
  return `${prefix} You scored ${formatValue(result.points[youId] ?? 0)} points.`
}

export function nextRoundLabel(round: number, totalRounds: number): string {
  return round >= totalRounds ? 'See results' : 'Next round'
}
