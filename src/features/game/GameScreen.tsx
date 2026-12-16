import { useEffect, useRef, useState } from 'react'
import { useGame } from '../../hooks/useGame'
import { settle } from '../../lib/gameClient'
import { useCountdown } from '../../hooks/useNow'
import type { Move } from '../../types/game'
import { ModifierBanner } from './ModifierBanner'
import { MovePicker } from './MoveButton'
import { PlayerDots } from './PlayerDots'
import { TimerBar } from './TimerBar'
import { MOVE_META } from './moves'

export function GameScreen() {
  const { state } = useGame()
  const headingRef = useRef<HTMLHeadingElement>(null)

  // The pressed button (Start game / Next round) has just unmounted; land on the round heading.
  // Runs once per round, so later re-renders (timer, move sent) never steal focus.
  useEffect(() => {
    headingRef.current?.focus()
  }, [state.round])

  // Deliberately nothing but the choice here: scores and history are shown on the reveal screen.
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-6 text-text lg:py-10">
      <header>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon"
        >
          Round {state.round} <span className="text-muted">of {state.totalRounds}</span>
        </h1>
      </header>
      {/* Keyed by round so the draft, errors and timer length reset every round. */}
      <RoundView key={state.round} />
    </main>
  )
}

function RoundView() {
  const { state, client } = useGame()
  const seconds = useCountdown(state.endsAt)
  const [pending, setPending] = useState<Move | null>(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const lockedRef = useRef<HTMLDivElement>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const locked = state.myMove
  const timeUp = state.endsAt !== null && seconds === 0
  const waiting = state.players.filter((p) => !p.hasLocked).length

  async function play(move: Move) {
    if (submitting) return
    setPending(move)
    setError('')
    setSubmitting(true)
    const result = await settle(() => client.submitMove(move))
    if (!mounted.current) return
    setSubmitting(false)
    if (!result.ok) {
      setPending(null)
      setError(result.error)
      return
    }
    setError('')
    // The picker unmounts; keep focus on the confirmation instead of <body>.
    requestAnimationFrame(() => lockedRef.current?.focus())
  }

  return (
    <>
      {state.modifier && <ModifierBanner modifier={state.modifier} />}
      {state.endsAt !== null && <TimerBar key={state.endsAt} endsAt={state.endsAt} announce={locked === null} />}

      {locked === null ? (
        <section aria-labelledby="choose-heading" className="flex flex-col gap-4">
          <h2 id="choose-heading" className="text-lg font-semibold">
            {timeUp ? 'Time is up' : 'Choose your move'}
          </h2>
          <MovePicker labelledBy="choose-heading" pending={pending} disabled={timeUp || submitting} onPick={play} />
          <p id="lock-hint" className="text-sm text-muted">
            {timeUp ? 'You did not play this round, so it scores 0.' : 'Tap a move to play it. It is final for this round.'}
          </p>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </section>
      ) : (
        <div
          ref={lockedRef}
          tabIndex={-1}
          className="flex items-center gap-4 glass rounded-2xl border-2 border-neon p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
        >
          <span aria-hidden="true" className="text-4xl">
            {MOVE_META[locked].icon}
          </span>
          <div className="min-w-0">
            <p className="text-lg font-semibold">You played: {MOVE_META[locked].label}</p>
            <p className="text-muted" role="status">
              {waiting === 0
                ? 'Everyone is in. Revealing…'
                : `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}…`}
            </p>
          </div>
        </div>
      )}

      <PlayerDots players={state.players} youId={state.youId} />
    </>
  )
}
