/** Whole seconds until `startsAt` (ceil, never negative). `startsAt` is already on the local clock. */
export function secondsUntil(startsAt: number, now: number): number {
  return Math.max(0, Math.ceil((startsAt - now) / 1000))
}

export function countdownLabel(seconds: number): string {
  return seconds <= 0 ? 'Game is starting' : `Game starts in ${seconds} s`
}

/**
 * Whether a screen reader should hear this second. Sparse on purpose (every 10 s, then the last 5),
 * so the live region is never a once-a-second chatter.
 */
export function shouldAnnounce(seconds: number): boolean {
  return seconds <= 5 || seconds % 10 === 0
}

/** Share of the countdown that is left, 0 to 1. */
export function countdownFraction(seconds: number, totalMs: number): number {
  const total = Math.max(1, totalMs / 1000)
  return Math.min(1, Math.max(0, seconds / total))
}
