import { useGame } from '../hooks/useGame'

/**
 * Shown over every room screen while the socket is down. The status region is
 * always mounted (empty) so its text is announced when it appears. The Leave
 * button is the escape hatch when the connection never comes back.
 */
export function ConnectionBanner() {
  const { state, client } = useGame()
  const visible = state.connection === 'reconnecting' && state.roomCode !== ''

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex justify-center px-4"
    >
      {visible && (
        <div className="flex max-w-full items-center gap-3 glass rounded-full py-1 pr-1 pl-4 text-sm text-text">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-neon motion-safe:animate-pulse" />
          <span className="font-medium">Reconnecting…</span>
          <button
            type="button"
            onClick={() => client.leave()}
            className="pointer-events-auto inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-4 font-semibold hover:bg-neon/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
          >
            Leave room
          </button>
        </div>
      )}
    </div>
  )
}
