import type { PlayerView } from '../types/game'

/** Text marker for a player who is not actively playing. `left` wins over `away`. */
export function presenceLabel(p: Pick<PlayerView, 'connected' | 'left'>): 'left' | 'away' | null {
  if (p.left) return 'left'
  if (!p.connected) return 'away'
  return null
}
