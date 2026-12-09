import type { PlayerView } from '../../types/game'
import { presenceLabel } from '../../lib/presence'

/** Who has locked in (never which move). */
export function PlayerDots({ players, youId }: { players: PlayerView[]; youId: string }) {
  return (
    <ul aria-label="Lock-in status" className="flex flex-wrap gap-2">
      {players.map((p) => {
        const presence = presenceLabel(p)
        return (
        <li
          key={p.id}
          className="flex min-w-0 items-center gap-2 glass rounded-full px-3 py-1 text-sm"
        >
          <span
            aria-hidden="true"
            className={`size-2.5 shrink-0 rounded-full ${p.hasLocked ? 'bg-win' : 'border border-muted'}`}
          />
          <span className="min-w-0 break-words">
            {p.name}
            {p.id === youId && <span className="text-muted"> (you)</span>}
            {presence && <span className="text-muted"> · {presence}</span>}
          </span>
          <span className="sr-only">{p.hasLocked ? ', locked in' : ', still choosing'}</span>
        </li>
        )
      })}
    </ul>
  )
}
