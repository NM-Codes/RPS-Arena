import { Button } from '../../components/ui/Button'

/** Placeholder cards while the first list is loading. Hidden from screen readers (the status says "Looking for rooms"). */
export function RoomSkeletons({ count = 2 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className="grid gap-4 md:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="glass flex flex-col gap-4 rounded-2xl p-5 motion-safe:animate-pulse">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-1 flex-col gap-2">
              <span className="h-5 w-2/3 rounded bg-muted/20" />
              <span className="h-4 w-1/3 rounded bg-muted/15" />
            </div>
            <span className="h-7 w-28 rounded-full bg-muted/15" />
          </div>
          <span className="h-2 w-full rounded-full bg-muted/15" />
          <div className="flex items-center justify-between gap-3 border-t border-muted/20 pt-4">
            <span className="h-8 w-28 rounded bg-muted/20" />
            <span className="h-11 w-32 rounded-lg bg-muted/15" />
          </div>
        </li>
      ))}
    </ul>
  )
}

type EmptyProps = {
  onCreate: () => void
  onRefresh: () => void
  refreshing: boolean
}

/** Designed empty state: the yellow button is the next step (create your own room). */
export function EmptyRooms({ onCreate, onRefresh, refreshing }: EmptyProps) {
  return (
    <div className="glass flex flex-col items-center gap-5 rounded-2xl px-6 py-10 text-center">
      <EmptyIllustration />
      <div className="flex max-w-md flex-col gap-2">
        <h3 className="text-2xl font-bold text-white">No rooms available yet!</h3>
        <p className="text-muted">
          Looks like nobody is playing right now. Why not start your own game and invite some friends?
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button size="lg" onClick={onCreate} className="tracking-wide uppercase">
          Create a room
        </Button>
        <RefreshButton onRefresh={onRefresh} refreshing={refreshing} size="lg" />
      </div>
    </div>
  )
}

export function RefreshButton({
  onRefresh,
  refreshing,
  size = 'md',
}: {
  onRefresh: () => void
  refreshing: boolean
  size?: 'md' | 'lg'
}) {
  return (
    <Button
      variant="ghost"
      size={size}
      onClick={onRefresh}
      aria-busy={refreshing}
      aria-disabled={refreshing}
      className="gap-2"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={refreshing ? 'motion-safe:animate-spin' : ''}
      >
        <path d="M16 10a6 6 0 1 1-1.8-4.3" />
        <path d="M16 3.5v3.2h-3.2" />
      </svg>
      {refreshing ? 'Refreshing…' : 'Refresh'}
    </Button>
  )
}

/** Three empty seats around a table; decorative. */
function EmptyIllustration() {
  return (
    <svg aria-hidden="true" viewBox="0 0 96 64" width="96" height="64" fill="none" strokeLinecap="round">
      <rect x="20" y="24" width="56" height="20" rx="10" stroke="#00f0ff" strokeOpacity="0.7" strokeWidth="2" />
      <circle cx="30" cy="12" r="6" stroke="#a7b0c3" strokeWidth="2" strokeDasharray="3 4" />
      <circle cx="48" cy="10" r="6" stroke="#a7b0c3" strokeWidth="2" strokeDasharray="3 4" />
      <circle cx="66" cy="12" r="6" stroke="#a7b0c3" strokeWidth="2" strokeDasharray="3 4" />
      <path d="M30 56h36" stroke="#e8689a" strokeWidth="2" strokeOpacity="0.8" />
    </svg>
  )
}
