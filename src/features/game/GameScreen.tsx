import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BottomSheet } from '../../components/motion/bottom-sheet'
import { Button } from '../../components/ui/Button'
import { useGame } from '../../hooks/useGame'
import { useCountdown } from '../../hooks/useNow'
import type { Move } from '../../types/game'
import { ModifierBanner } from './ModifierBanner'
import { MovePicker } from './MoveButton'
import { PlayerDots } from './PlayerDots'
import { SidePanel } from './SidePanel'
import { TimerBar } from './TimerBar'
import { MOVE_META } from './moves'

const DESKTOP_QUERY = '(min-width: 1024px)'

function subscribeDesktop(listener: () => void): () => void {
  const mql = window.matchMedia(DESKTOP_QUERY)
  mql.addEventListener('change', listener)
  return () => mql.removeEventListener('change', listener)
}

function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  )
}

export function GameScreen() {
  const { state } = useGame()
  const isDesktop = useIsDesktop()
  const [scoresOpen, setScoresOpen] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  // The pressed button (Start game / Next round) has just unmounted; land on the round heading.
  // Runs once per round, so later re-renders (timer, lock-in) never steal focus.
  useEffect(() => {
    headingRef.current?.focus()
  }, [state.round])

  const panel = <SidePanel players={state.players} youId={state.youId} history={state.history} />

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-6xl content-start gap-8 bg-bg px-4 py-6 text-text lg:grid-cols-[minmax(0,1fr)_22rem] lg:py-10">
      <div className="flex min-w-0 flex-col gap-6">
        <header className="flex items-center justify-between gap-3">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-text"
          >
            Round {state.round} <span className="text-muted">of {state.totalRounds}</span>
          </h1>
          <Button variant="ghost" className="lg:hidden" onClick={() => setScoresOpen(true)}>
            Scores
          </Button>
        </header>
        {/* Keyed by round so the draft, errors and timer length reset every round. */}
        <RoundView key={state.round} />
      </div>

      <aside aria-labelledby="panel-heading" className="hidden lg:flex lg:flex-col lg:gap-4">
        <h2 id="panel-heading" className="text-lg font-semibold">
          Scores
        </h2>
        {panel}
      </aside>

      <BottomSheet
        open={scoresOpen && !isDesktop}
        onOpenChange={setScoresOpen}
        snapPoints={[0.85]}
        title="Scores"
        labels={{ close: 'Close scores' }}
        className="border-muted/30 bg-surface"
      >
        <div className="flex flex-col gap-4 pt-2">
          {panel}
          <Button variant="ghost" onClick={() => setScoresOpen(false)}>
            Close
          </Button>
        </div>
      </BottomSheet>
    </main>
  )
}

function RoundView() {
  const { state, client } = useGame()
  const seconds = useCountdown(state.endsAt)
  const [draft, setDraft] = useState<Move | null>(null)
  const [error, setError] = useState('')
  const lockedRef = useRef<HTMLDivElement>(null)

  const locked = state.myMove
  const timeUp = state.endsAt !== null && seconds === 0
  const waiting = state.players.filter((p) => !p.hasLocked).length

  function select(move: Move) {
    setDraft(move)
    setError('')
  }

  function lockIn() {
    if (draft === null) return
    const result = client.submitMove(draft)
    if (!result.ok) {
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
          <MovePicker labelledBy="choose-heading" value={draft} disabled={timeUp} onChange={select} />
          <Button onClick={lockIn} disabled={draft === null || timeUp} aria-describedby="lock-hint">
            Lock in{draft && ` ${MOVE_META[draft].label}`}
          </Button>
          <p id="lock-hint" className="text-sm text-muted">
            {timeUp
              ? 'You did not lock in this round, so it scores 0.'
              : draft === null
                ? 'Pick a move, then lock it in. You can change your pick until you lock in.'
                : 'Locking in is final for this round.'}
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
          className="flex items-center gap-4 rounded-xl border-2 border-accent bg-surface p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
        >
          <span aria-hidden="true" className="text-4xl">
            {MOVE_META[locked].icon}
          </span>
          <div className="min-w-0">
            <p className="text-lg font-semibold">Locked in: {MOVE_META[locked].label}</p>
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
