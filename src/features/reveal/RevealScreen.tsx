import { useEffect, useRef, useState } from 'react'
import { Screen } from '../../app/Screen'
import { Button } from '../../components/ui/Button'
import { useGame } from '../../hooks/useGame'
import type { RoundResult } from '../../types/game'
import { formatPoints, formatSigned } from '../../lib/format'
import { presenceLabel } from '../../lib/presence'
import { SeatTag } from '../lobby/SeatTag'
import { MOVE_META } from '../game/moves'
import { DistributionBar } from './DistributionBar'
import { RevealCountdown } from './RevealCountdown'
import { ScoresPanel } from './ScoresPanel'
import { announcement, calculationLine, headline, nextRoundLabel } from './summary'

export function RevealScreen() {
  const { state } = useGame()
  if (!state.lastResult) {
    return (
      <Screen title="Round results">
        <p role="status" className="text-muted">
          Waiting for results…
        </p>
      </Screen>
    )
  }
  // Mounted only once a result exists, so the focus effect below always finds its heading.
  return <RevealContent result={state.lastResult} />
}

function RevealContent({ result }: { result: RoundResult }) {
  const { state, client } = useGame()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [message, setMessage] = useState('')

  // Land on the result: the game screen that held focus has just unmounted.
  // The live region starts empty and is filled after mount so screen readers
  // see a change and announce it.
  useEffect(() => {
    headingRef.current?.focus()
    // Deferred a frame so the empty region is in the DOM before its text changes.
    const frame = requestAnimationFrame(() => setMessage(announcement(result, state.youId)))
    return () => cancelAnimationFrame(frame)
  }, [result, state.youId])

  const myMove = result.moves[state.youId] ?? null

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-6xl content-start gap-6 px-4 py-8 text-text lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-x-8">
      <div className="flex min-w-0 flex-col gap-6 lg:col-start-1">
        <p className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">
          Round {result.round} of {state.totalRounds}
        </p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-3xl font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon"
        >
          {headline(result)}
        </h1>
        <p role="status" aria-live="polite" className="sr-only">
          {message}
        </p>

        <p className="text-sm text-pop-text">
          Modifier: {MOVE_META[result.modifier.move].label} {formatSigned(result.modifier.value)}
        </p>

        <DistributionBar counts={result.counts} myMove={myMove} />

        <p className="glass rounded-lg px-4 py-3 break-words">{calculationLine(result, state.youId)}</p>

        <section aria-labelledby="round-points" className="flex flex-col gap-2">
          <h2 id="round-points" className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">
            Points this round
          </h2>
          <ul className="flex flex-col gap-2">
            {state.players.map((p) => {
              const move = result.moves[p.id] ?? null
              const you = p.id === state.youId
              const presence = presenceLabel(p)
              return (
                <li
                  key={p.id}
                  className={`flex min-h-11 items-center gap-3 rounded-lg border px-4 py-2 ${
                    you ? 'border-neon bg-neon/10' : 'glass'
                  }`}
                >
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium break-words">{p.name}</span>
                    {you && (
                      <span className="rounded-full border border-neon px-2 text-xs font-semibold text-neon">You</span>
                    )}
                    <SeatTag player={p} />
                    {presence && <span className="text-sm text-muted">{presence}</span>}
                    <span className="text-sm text-muted">{move ? MOVE_META[move].label : 'Did not play'}</span>
                  </span>
                  <span className="font-mono tabular-nums">{formatPoints(result.points[p.id] ?? 0)}</span>
                </li>
              )
            })}
          </ul>
        </section>

        <p className="text-sm text-muted">
          Each point score is the number of players who picked the move you beat, divided by the number who picked the
          same move as you, plus the modifier if it applies.
        </p>
      </div>

      {/* Below the result on mobile, beside it on desktop. Shown only here, never while choosing. */}
      <aside aria-labelledby="scores-heading" className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 id="scores-heading" className="text-lg font-semibold">
          Scores
        </h2>
        <ScoresPanel players={state.players} youId={state.youId} history={state.history} />
      </aside>

      {/* On narrow screens the result is taller than the viewport, so the countdown and skip button stick to the bottom. */}
      <div className="flex flex-col gap-3 max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:-mx-4 max-lg:border-t max-lg:border-border max-lg:bg-surface/95 max-lg:px-4 max-lg:pt-3 max-lg:pb-4 max-lg:backdrop-blur lg:col-start-1">
        {state.revealUntil !== null && (
          <RevealCountdown
            key={state.revealUntil}
            revealUntil={state.revealUntil}
            round={state.round}
            totalRounds={state.totalRounds}
          />
        )}
        {/* The countdown moves on by itself; this only skips the wait, so it is no longer the yellow call to action. */}
        <Button variant="ghost" onClick={() => client.continueToNextRound()}>
          {nextRoundLabel(state.round, state.totalRounds)} now
        </Button>
      </div>
    </main>
  )
}
