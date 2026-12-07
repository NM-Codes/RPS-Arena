import { useId } from 'react'
import { MOVES, type PlayerView, type RoundResult } from '../../types/game'
import { formatPoints, formatSigned } from '../../lib/format'
import { rankStandings } from '../results/standings'
import { MOVE_META } from './moves'

type SidePanelProps = {
  players: PlayerView[]
  youId: string
  history: RoundResult[]
}

/** Standings and per-round move distribution. Used beside the game and in the mobile sheet. */
export function SidePanel({ players, youId, history }: SidePanelProps) {
  // Rendered twice (aside + mobile sheet), so ids must be unique per instance.
  const id = useId()
  const standings = rankStandings(players)
  const rounds = [...history].reverse()

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby={`${id}-standings`} className="flex flex-col gap-2">
        <h3 id={`${id}-standings`} className="text-sm font-semibold tracking-[0.2em] text-muted uppercase">
          Standings
        </h3>
        <ol className="flex flex-col gap-1">
          {standings.map(({ player: p, rank }) => {
            const you = p.id === youId
            return (
              <li
                key={p.id}
                className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 ${
                  you ? 'border-win bg-win/10' : 'border-transparent bg-surface'
                }`}
              >
                <span className="w-5 shrink-0 text-muted tabular-nums">{rank}.</span>
                <span className="min-w-0 flex-1 font-medium break-words">
                  {p.name}
                  {you && <span className="ml-2 text-xs font-semibold text-win">You</span>}
                </span>
                <span className="font-mono tabular-nums">{formatPoints(p.total)}</span>
              </li>
            )
          })}
        </ol>
      </section>

      <section aria-labelledby={`${id}-history`} className="flex flex-col gap-2">
        <h3 id={`${id}-history`} className="text-sm font-semibold tracking-[0.2em] text-muted uppercase">
          Past rounds
        </h3>
        {rounds.length === 0 ? (
          <p className="text-sm text-muted">No rounds played yet.</p>
        ) : (
          <table className="w-full text-sm tabular-nums">
            <caption className="sr-only">How many players picked each move, newest round first</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-1 text-left font-medium">
                  Round
                </th>
                {MOVES.map((m) => (
                  <th key={m} scope="col" className="py-1 text-right font-medium">
                    <span aria-hidden="true" className="mr-1">
                      {MOVE_META[m].icon}
                    </span>
                    {MOVE_META[m].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rounds.map((r) => (
                <tr key={r.round} className="border-t border-muted/20">
                  <th scope="row" className="py-2 text-left font-medium">
                    {r.round}
                    <span className="block text-xs font-normal text-modifier">
                      ({MOVE_META[r.modifier.move].label} {formatSigned(r.modifier.value)})
                    </span>
                  </th>
                  {MOVES.map((m) => (
                    <td key={m} className="py-2 text-right">
                      {r.counts[m]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
