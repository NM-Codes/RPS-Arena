import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useGame } from '../../hooks/useGame'
import { formatPoints } from '../../lib/format'
import { ordinal, rankStandings, resultsAnnouncement, resultsHeadline } from './standings'

export function ResultsScreen() {
  const { state, client } = useGame()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [message, setMessage] = useState('')

  const { players, youId } = state
  const ranked = rankStandings(players)
  const headline = resultsHeadline(players, state.winnerIds, youId)
  const mine = ranked.find((r) => r.player.id === youId)
  const summary = mine
    ? `You finished ${ordinal(mine.rank)} of ${players.length} with ${formatPoints(mine.player.total)} points.`
    : ''
  const shared = state.winnerIds.length > 1

  // Focus the heading (the reveal screen that held focus has unmounted). The live
  // region starts empty and is filled a frame later so screen readers announce it.
  useEffect(() => {
    headingRef.current?.focus()
    const frame = requestAnimationFrame(() => setMessage(`${headline}. ${resultsAnnouncement(players, youId)}`))
    return () => cancelAnimationFrame(frame)
  }, [headline, players, youId])

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 bg-bg px-4 py-8 text-text">
      <p className="text-sm font-semibold tracking-[0.2em] text-muted uppercase">
        Game over · {state.totalRounds} rounds
      </p>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="text-3xl font-bold break-words text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-text"
      >
        {headline}
      </h1>
      <p role="status" aria-live="polite" className="sr-only">
        {message}
      </p>

      {summary && <p className="text-lg">{summary}</p>}

      <section aria-labelledby="standings-heading" className="flex flex-col gap-2">
        <h2 id="standings-heading" className="text-sm font-semibold tracking-[0.2em] text-muted uppercase">
          Final standings
        </h2>
        <ol className="flex flex-col gap-2">
          {ranked.map(({ player, rank }) => {
            const you = player.id === youId
            const winner = state.winnerIds.includes(player.id)
            return (
              <li
                key={player.id}
                className={`flex min-h-11 items-center gap-3 rounded-lg border px-4 py-2 ${
                  winner ? 'border-win bg-win/10' : 'border-muted/20 bg-surface'
                }`}
              >
                <span className="w-8 shrink-0 font-mono text-lg font-bold tabular-nums">
                  <span className="sr-only">Rank </span>
                  {rank}
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium break-words">{player.name}</span>
                  {you && (
                    <span className="rounded-full border border-win px-2 text-xs font-semibold text-win">You</span>
                  )}
                  {player.isBot && (
                    <span className="rounded-full border border-modifier px-2 text-xs font-semibold text-modifier">
                      AI
                    </span>
                  )}
                  {winner && (
                    <span className="rounded-full bg-win px-2 text-xs font-semibold text-bg">
                      {shared ? 'Shared win' : 'Winner'}
                    </span>
                  )}
                </span>
                <span className="font-mono tabular-nums">
                  {formatPoints(player.total)}
                  <span className="sr-only"> points</span>
                </span>
              </li>
            )
          })}
        </ol>
      </section>

      <Button onClick={() => client.playAgain()}>Play again</Button>
    </main>
  )
}
