import { useEffect, useState } from 'react'

/** Current time in ms, refreshed every `intervalMs`. */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/** Whole seconds left until `endsAt` (ceil, never negative; 0 when null). */
export function useCountdown(endsAt: number | null): number {
  const now = useNow(250)
  if (endsAt === null) return 0
  return Math.max(0, Math.ceil((endsAt - Math.max(now, Date.now() - 250)) / 1000))
}
