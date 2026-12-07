import { MOVES, type Modifier } from '../types/game'

export const TOTAL_ROUNDS = 10

/** Draws one modifier (+0.5 or -0.5 on one move) per round. */
export function drawModifiers(rng: () => number = Math.random): Modifier[] {
  return Array.from({ length: TOTAL_ROUNDS }, () => ({
    move: MOVES[Math.min(MOVES.length - 1, Math.floor(rng() * MOVES.length))],
    value: rng() < 0.5 ? 0.5 : -0.5,
  }))
}
