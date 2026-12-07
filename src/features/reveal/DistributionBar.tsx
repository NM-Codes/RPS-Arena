import { useEffect, useState } from 'react'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { MOVES, type Move } from '../../types/game'
import { MOVE_META } from '../game/moves'

type DistributionBarProps = {
  counts: Record<Move, number>
  /** The move you locked in, or null when you did not play. */
  myMove: Move | null
}

export function DistributionBar({ counts, myMove }: DistributionBarProps) {
  const reduced = usePrefersReducedMotion()
  // Grow the bar in once on mount; skipped entirely with reduced motion.
  const [shown, setShown] = useState(reduced)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  const total = MOVES.reduce((sum, m) => sum + counts[m], 0)

  return (
    <div className="flex flex-col gap-3">
      {/* Visual only: the list below carries the same numbers as text. */}
      <div aria-hidden="true" className="flex h-6 w-full gap-0.5 overflow-hidden rounded-full bg-surface">
        {MOVES.filter((m) => counts[m] > 0).map((m) => (
          <div
            key={m}
            className={`h-full ${m === myMove ? 'bg-accent' : 'bg-muted/40'} ${reduced ? '' : 'transition-[flex-grow] duration-500 ease-out'}`}
            style={{ flexGrow: shown ? counts[m] : 0, flexBasis: 0 }}
          />
        ))}
      </div>

      <ul className="grid grid-cols-3 gap-2" aria-label="Players per move">
        {MOVES.map((m) => {
          const mine = m === myMove
          return (
            <li
              key={m}
              className={`flex min-w-0 flex-col items-center gap-1 rounded-lg border-2 px-2 py-3 text-center ${
                mine ? 'border-accent bg-accent/10' : 'border-transparent bg-surface'
              }`}
            >
              <span aria-hidden="true" className="text-2xl">
                {MOVE_META[m].icon}
              </span>
              <span className="text-sm font-medium break-words">{MOVE_META[m].label}</span>
              <span className="text-2xl font-bold tabular-nums">
                {counts[m]}
                <span className="sr-only"> {counts[m] === 1 ? 'player' : 'players'} of {total}</span>
              </span>
              {mine && <span className="text-xs font-semibold text-accent">Your pick</span>}
            </li>
          )
        })}
      </ul>

      {myMove === null && <p className="text-sm font-semibold text-danger">You didn&apos;t lock in</p>}
    </div>
  )
}
