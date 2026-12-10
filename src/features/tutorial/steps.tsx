import { motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { MOVES, type Move } from '../../types/game'
import { MOVE_META } from '../game/moves'
import { BEATS, beatenBy, miniScore } from './tutorialLogic'

const HEADING_CLASS =
  'text-2xl font-bold text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon'

type StepFrameProps = {
  title: string
  /** Focus the step heading on mount (set after the first step, so the page h1 keeps focus on arrival). */
  focusHeading: boolean
  children: ReactNode
}

function StepFrame({ title, focusHeading, children }: StepFrameProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Once on mount. An inline ref callback would re-run on every render and pull focus off the pressed button.
  useEffect(() => {
    if (focusHeading) headingRef.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <section aria-label={title} className="flex flex-col gap-5">
      <h2
        tabIndex={-1}
        ref={headingRef}
        className={HEADING_CLASS}
      >
        {title}
      </h2>
      {children}
    </section>
  )
}

type StepProps = { focusHeading: boolean }

const ONE_LINERS: Record<Move, string> = {
  rock: 'Solid and blunt. Crushes Scissors.',
  paper: 'Quiet and sneaky. Covers Rock.',
  scissors: 'Sharp and quick. Cuts Paper.',
}

export function BasicsStep({ focusHeading }: StepProps) {
  const reduced = usePrefersReducedMotion()
  return (
    <StepFrame title="The Basics" focusHeading={focusHeading}>
      <p className="text-muted">Three moves. Everyone picks one in secret, then all picks are revealed together.</p>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {MOVES.map((move) => (
          <motion.li
            key={move}
            whileHover={reduced ? undefined : { y: -4, rotate: [0, -3, 3, 0], transition: { duration: 0.4 } }}
            whileTap={reduced ? undefined : { scale: 0.96, rotate: [0, -5, 5, 0], transition: { duration: 0.3 } }}
            className="glass flex min-h-24 items-center gap-4 rounded-2xl p-4 transition-shadow duration-200 hover:border-neon hover:shadow-[0_0_24px_-6px_var(--color-neon)] sm:flex-col sm:justify-center sm:gap-2 sm:text-center"
          >
            <span aria-hidden="true" className="text-5xl">
              {MOVE_META[move].icon}
            </span>
            <div className="flex flex-col">
              <h3 className="text-lg font-semibold text-white">{MOVE_META[move].label}</h3>
              <p className="text-sm text-muted">{ONE_LINERS[move]}</p>
            </div>
          </motion.li>
        ))}
      </ul>
    </StepFrame>
  )
}

function Glyph({ move }: { move: Move }) {
  return (
    <>
      <span aria-hidden="true">{MOVE_META[move].icon}</span> {MOVE_META[move].label}
    </>
  )
}

export function WinStep({ focusHeading }: StepProps) {
  const reduced = usePrefersReducedMotion()
  const [selected, setSelected] = useState<Move | null>(null)
  const target = selected ? BEATS[selected] : null
  const beater = selected ? beatenBy(selected) : null
  const example = { rock: 5, paper: 2 }
  const points = miniScore(example.rock, example.paper)

  return (
    <StepFrame title="How to Win" focusHeading={focusHeading}>
      <div role="group" aria-label="Pick a move to see what it beats" className="grid grid-cols-3 gap-3">
        {MOVES.map((move) => {
          const isSelected = move === selected
          const isTarget = move === target
          const isBeater = move === beater
          return (
            <button
              key={move}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelected(isSelected ? null : move)}
              className={`glass flex min-h-28 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-1 py-3 text-base font-semibold text-text transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon motion-reduce:transition-none ${
                isSelected
                  ? 'border-neon bg-neon/15 shadow-[0_0_24px_-6px_var(--color-neon)]'
                  : isTarget
                    ? 'border-win shadow-[0_0_20px_-6px_var(--color-win)]'
                    : isBeater
                      ? 'border-danger shadow-[0_0_20px_-6px_var(--color-danger)]'
                      : 'hover:border-neon'
              }`}
            >
              <span aria-hidden="true" className="text-4xl">
                {MOVE_META[move].icon}
              </span>
              {MOVE_META[move].label}
              <span className="min-h-5 text-xs font-semibold">
                {isSelected && <span className="text-neon">Your pick</span>}
                {isTarget && (
                  <motion.span
                    initial={reduced ? false : { opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-win"
                  >
                    <span aria-hidden="true">← </span>
                    Beaten
                  </motion.span>
                )}
                {isBeater && (
                  <motion.span
                    initial={reduced ? false : { opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-danger"
                  >
                    <span aria-hidden="true">→ </span>
                    Beats it
                  </motion.span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      <p aria-live="polite" className="min-h-6 text-sm text-neon">
        {selected && target && beater ? (
          <>
            {MOVE_META[selected].label} beats {MOVE_META[target].label}, and {MOVE_META[beater].label} beats{' '}
            {MOVE_META[selected].label}.
          </>
        ) : (
          'Tap a move to see what it beats.'
        )}
      </p>

      <ul className="glass flex flex-col gap-1 rounded-2xl p-4 text-lg font-semibold text-white">
        {MOVES.map((move) => (
          <li key={move} className={move === selected ? 'text-neon' : undefined}>
            <Glyph move={move} /> beats <Glyph move={BEATS[move]} />
          </li>
        ))}
      </ul>

      <div className="glass flex flex-col gap-2 rounded-2xl p-4">
        <p className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">This game is different</p>
        <p className="text-text">
          The smallest crowd scores the most. Being in the minority wins.
        </p>
        <p className="text-muted">
          Example: {example.rock} pick Rock, {example.paper} pick Paper. Paper beats {example.rock} players and is shared by{' '}
          {example.paper}, so each Paper player gets {example.rock} ÷ {example.paper} ={' '}
          <span className="font-bold text-win">{points}</span> points. Rock gets 0.
        </p>
      </div>
    </StepFrame>
  )
}

function CreateIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="24" height="24" rx="7" />
      <path d="M16 10v12M10 16h12" />
    </svg>
  )
}

function JoinIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="24" height="24" rx="7" />
      <path d="M10 11h12M10 16h12M10 21h7" />
    </svg>
  )
}

export function FriendsStep({ focusHeading }: StepProps) {
  return (
    <StepFrame title="Play with Friends" focusHeading={focusHeading}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="glass flex flex-col gap-2 rounded-2xl p-4">
          <span className="text-neon">
            <CreateIcon />
          </span>
          <h3 className="text-lg font-semibold text-white">Create a room</h3>
          <p className="text-muted">You get a 4-letter code and an invite link. Share either one with your friends.</p>
          <p aria-hidden="true" className="flex gap-1.5 font-mono text-lg font-bold text-white">
            {['K', 'T', 'W', 'R'].map((c) => (
              <span key={c} className="grid size-9 place-items-center rounded-lg border border-neon/60 bg-neon/10">
                {c}
              </span>
            ))}
          </p>
        </div>
        <div className="glass flex flex-col gap-2 rounded-2xl p-4">
          <span className="text-neon">
            <JoinIcon />
          </span>
          <h3 className="text-lg font-semibold text-white">Join a room</h3>
          <p className="text-muted">Pick an open room from the list, or type a friend&apos;s code. The game starts when enough players are in.</p>
        </div>
      </div>
    </StepFrame>
  )
}

export function ReadyStep({ focusHeading }: StepProps) {
  return (
    <StepFrame title="Ready to Play?" focusHeading={focusHeading}>
      <p className="text-lg text-text">
        Pick in secret, reveal together, and be in the minority. Ten rounds, highest total wins.
      </p>
      <p aria-hidden="true" className="text-5xl tracking-widest">
        🪨 📄 ✂️
      </p>
    </StepFrame>
  )
}
