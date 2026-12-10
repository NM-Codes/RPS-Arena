import { useCountdown } from '../../hooks/useNow'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { LOBBY_COUNTDOWN_MS } from '../../shared/constants'
import { countdownFraction, countdownLabel, shouldAnnounce } from './countdown'

// Same height in both states, so nothing below jumps when the countdown appears.
const BOX = 'flex min-h-[5.5rem] flex-col glass rounded-2xl px-5 py-3'

type Props = {
  /** Local-clock time the game starts at, or null when no countdown runs. */
  startsAt: number | null
  /** Status text shown while no countdown runs. */
  idleLabel: string
}

/**
 * Auto-start countdown. The visible number ticks every second but is not live; a separate polite region
 * speaks only every 10 s and the last 5, so screen readers are not told every second.
 */
export function LobbyCountdown({ startsAt, idleLabel }: Props) {
  const seconds = useCountdown(startsAt)
  const reduceMotion = usePrefersReducedMotion()

  const running = startsAt !== null
  const urgent = seconds <= 5
  // The live region is always mounted: text that appears inside an existing region is announced,
  // a region that is created already holding text often is not.
  const live = (
    <p aria-live="polite" className="sr-only">
      {running && shouldAnnounce(seconds) ? countdownLabel(seconds) : ''}
    </p>
  )

  if (!running) {
    return (
      <div className={`${BOX} justify-center`}>
        <p className="text-xl font-semibold text-text">{idleLabel}</p>
        {live}
      </div>
    )
  }

  return (
    <div className={`${BOX} justify-center gap-2`}>
      <p className={`font-mono text-xl font-bold tabular-nums ${urgent ? 'text-danger' : 'text-text'}`}>
        {countdownLabel(seconds)}
      </p>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className={`h-full w-full origin-left rounded-full ${urgent ? 'bg-danger' : 'bg-neon'} ${reduceMotion ? '' : 'transition-transform duration-1000 ease-linear'}`}
          style={{ transform: `scaleX(${countdownFraction(seconds, LOBBY_COUNTDOWN_MS)})` }}
        />
      </div>
      {live}
    </div>
  )
}
