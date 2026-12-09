import { useGame } from '../hooks/useGame'
import { leaveAndFocusHome } from './leave'

/**
 * Sits in the page flow above every room screen while the socket is down, so it pushes content
 * down instead of covering it (nothing focused or read can be obscured). The status region is
 * always mounted and empty, so its text is announced when it appears. The Leave button is the
 * escape hatch when the connection never comes back.
 */
export function ConnectionBanner() {
  const { state, client } = useGame()
  const visible = state.connection === 'reconnecting' && state.roomCode !== ''

  return (
    <div
      role="status"
      className={
        visible ? 'flex justify-center px-4 pt-[max(0.75rem,env(safe-area-inset-top))]' : undefined
      }
    >
      {visible && (
        <div className="flex max-w-full items-center gap-3 glass rounded-full py-1 pr-1 pl-4 text-sm text-text">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-neon motion-safe:animate-pulse" />
          <span className="font-medium">Reconnecting…</span>
          <button
            type="button"
            onClick={() => leaveAndFocusHome(client)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-4 font-semibold hover:bg-neon/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
          >
            Leave room
          </button>
        </div>
      )}
    </div>
  )
}
