import { useState } from 'react'
import { useCountdown } from '../../hooks/useNow'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { REVEAL_MS } from '../../shared/constants'
import type { RevealPause } from '../../types/game'
import { BIG_COUNT_FROM, pausedByLabel, revealAnnouncement, revealCountdownLabel } from './summary'

/**
 * Countdown to the next round, driven by the server's `revealUntil`. The bar and text tick visually but are not
 * live; one polite region speaks once, at 3 s. The big 3-2-1 is decorative (aria-hidden) for the same reason.
 * Render with `key={revealUntil}` so the full length is measured once per reveal.
 */
export function RevealCountdown({ revealUntil, round, totalRounds }: { revealUntil: number; round: number; totalRounds: number }) {
  const seconds = useCountdown(revealUntil)
  const reduceMotion = usePrefersReducedMotion()
  const [totalSeconds] = useState(() => Math.max(1, Math.ceil((revealUntil - Date.now()) / 1000)))
  const fraction = Math.min(1, seconds / totalSeconds)
  const big = seconds > 0 && seconds <= BIG_COUNT_FROM

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-lg font-bold tabular-nums text-text">
          {revealCountdownLabel(seconds, round, totalRounds)}
        </span>
        {big && (
          <span
            key={seconds}
            aria-hidden="true"
            className={`font-mono text-5xl leading-none font-bold text-neon tabular-nums ${reduceMotion ? '' : 'motion-safe:animate-pulse'}`}
          >
            {seconds}
          </span>
        )}
      </div>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className={`h-full w-full origin-left rounded-full bg-neon ${reduceMotion ? '' : 'transition-transform duration-1000 ease-linear'}`}
          style={{ transform: `scaleX(${fraction})` }}
        />
      </div>
      <p role="status" className="sr-only">
        {revealAnnouncement(seconds, round, totalRounds)}
      </p>
    </div>
  )
}

/**
 * The countdown while a player holds the reveal: frozen bar, who paused, how long was left, and when it resumes by
 * itself. Nothing here is live; the pause and the resume are announced once by RevealControls.
 */
export function PausedCountdown({
  pause,
  byName,
  byYou,
  round,
  totalRounds,
}: {
  pause: RevealPause
  byName: string
  byYou: boolean
  round: number
  totalRounds: number
}) {
  const resumeIn = useCountdown(pause.resumesAt)
  const seconds = Math.ceil(pause.leftMs / 1000)
  const fraction = Math.min(1, Math.max(0, pause.leftMs / REVEAL_MS))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-mono text-lg font-bold text-text">
          <span aria-hidden="true">⏸ </span>
          {pausedByLabel(byName, byYou)}
        </span>
        <span className="text-sm text-muted">{revealCountdownLabel(seconds, round, totalRounds)} once resumed</span>
      </div>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface">
        <div className="h-full w-full origin-left rounded-full bg-neon/50" style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <p className="text-sm text-muted">Resumes by itself in {resumeIn} s.</p>
    </div>
  )
}
