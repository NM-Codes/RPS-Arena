import type { Move } from '../../types/game'

export const MOVE_META: Record<Move, { label: string; icon: string }> = {
  rock: { label: 'Rock', icon: '🪨' },
  paper: { label: 'Paper', icon: '📄' },
  scissors: { label: 'Scissors', icon: '✂️' },
}
