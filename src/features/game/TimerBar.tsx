import { useState } from 'react'
import { useCountdown } from '../../hooks/useNow'

const URGENT_SECONDS = 5

/** Sparse screen reader cue for key moments only; the visible countdown is not live. */
function announcement(seconds: number): string {
  if (seconds === 0) return 'Time is up.'
  if (seconds <= 5) return '5 seconds left.'
  if (seconds <= 10) return '10 seconds left.'
  return ''
}

/**
 * Countdown bar plus text. Render with `key={endsAt}` so the full length is
 * measured once per round.
 */
export function TimerBar({ endsAt, announce }: { endsAt: number; announce: boolean }) {
  const seconds = useCountdown(endsAt)
  const [totalSeconds] = useState(() => Math.max(1, Math.ceil((endsAt - Date.now()) / 1000)))
  const urgent = seconds <= URGENT_SECONDS
  const fraction = Math.min(1, seconds / totalSeconds)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-muted">Time left</span>
        <span
          role="timer"
          aria-live="off"
          className={`font-mono text-2xl font-bold tabular-nums ${urgent ? 'text-danger' : 'text-text'}`}
        >
          {seconds}
          <span className="text-base"> s</span>
        </span>
      </div>
      <div aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-surface">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform duration-1000 ease-linear ${urgent ? 'bg-danger' : 'bg-accent'}`}
          style={{ transform: `scaleX(${fraction})` }}
        />
      </div>
      <p role="status" className="sr-only">
        {announce ? announcement(seconds) : ''}
      </p>
    </div>
  )
}
