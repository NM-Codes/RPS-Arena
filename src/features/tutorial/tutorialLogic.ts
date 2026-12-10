import { MOVES, type Move } from '../../types/game'

export const STEP_COUNT = 4

/** Keeps a step index inside 0..STEP_COUNT-1; non-finite input falls back to the first step. */
export function clampStep(index: number, count: number = STEP_COUNT): number {
  if (!Number.isFinite(index)) return 0
  return Math.min(Math.max(Math.trunc(index), 0), count - 1)
}

export function nextStep(index: number, count: number = STEP_COUNT): number {
  return clampStep(index + 1, count)
}

export function prevStep(index: number, count: number = STEP_COUNT): number {
  return clampStep(index - 1, count)
}

/** What each move beats. Display only: the server is the only judge of a round. */
export const BEATS: Record<Move, Move> = { rock: 'scissors', scissors: 'paper', paper: 'rock' }

/** The move that beats `move`. */
export function beatenBy(move: Move): Move {
  const found = MOVES.find((m) => BEATS[m] === move)
  if (!found) throw new Error(`No move beats ${move}`)
  return found
}

const SWIPE_DISTANCE = 60
const SWIPE_VELOCITY = 400

/** Maps a finished drag to a step change: -1 (previous), 1 (next) or 0 (ignore). Swipe left goes forward. */
export function swipeDirection(offsetX: number, velocityX: number): -1 | 0 | 1 {
  const strong = Math.abs(offsetX) >= SWIPE_DISTANCE || Math.abs(velocityX) >= SWIPE_VELOCITY
  if (!strong || offsetX === 0) return 0
  return offsetX < 0 ? 1 : -1
}

/**
 * Illustration of the scoring for the mini example (b ÷ n, before any round modifier): `winners` players beat
 * `beaten` players, so each of them gets beaten ÷ winners.
 */
export function miniScore(beaten: number, winners: number): number {
  return winners > 0 ? beaten / winners : 0
}
