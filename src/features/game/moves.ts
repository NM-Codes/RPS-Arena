import type { Move } from '../../types/game'

export const MOVE_META: Record<Move, { label: string; icon: string }> = {
  rock: { label: 'Rock', icon: '🪨' },
  paper: { label: 'Paper', icon: '📄' },
  scissors: { label: 'Scissors', icon: '✂️' },
}

/** Signed one-decimal value with a real minus sign: "+0.5", "−0.5". */
export function formatSigned(value: number): string {
  const abs = Math.abs(value).toFixed(1)
  return value < 0 ? `−${abs}` : `+${abs}`
}

/** Score totals with two decimals (b ÷ n is often fractional). */
export function formatPoints(value: number): string {
  return value.toFixed(2)
}
