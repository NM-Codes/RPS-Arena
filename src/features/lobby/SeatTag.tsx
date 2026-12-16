import type { PlayerView } from '../../types/game'
import { aiMarker } from './seats'

// Bot: dashed neutral outline (plain, mechanical). AI agent: filled rosewood with a pink edge (the special guest).
const STYLE = {
  bot: 'border-dashed border-muted text-muted',
  agent: 'border-pop bg-rosewood text-white',
} as const

/** "Bot" or "AI" tag next to a player name; renders nothing for humans. */
export function SeatTag({ player }: { player: Pick<PlayerView, 'isBot' | 'isAgent'> }) {
  const marker = aiMarker(player)
  if (!marker) return null
  return (
    <span className={`shrink-0 rounded-full border px-2 text-xs font-semibold whitespace-nowrap ${STYLE[marker.kind]}`}>
      {marker.label}
      {marker.srText && <span className="sr-only">{marker.srText}</span>}
    </span>
  )
}
