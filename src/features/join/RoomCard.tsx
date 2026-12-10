import { Button } from '../../components/ui/Button'
import { useNow } from '../../hooks/useNow'
import type { RoomSummary } from '../../types/game'
import { displayRoomName, roomCardId, roomStatus, seatBar, seatLabel, type RoomStatus } from '../home/joinForm'

type Props = {
  room: RoomSummary
  /** The room from the invite link: neon ring, "Your invite" label, and the screen's yellow Join button. */
  highlighted: boolean
  /** Disables Join while a join or create is running. */
  busy: boolean
  onJoin: (code: string) => void
  onCopy: (code: string) => void
}

/** One open room. The list is advisory: the room itself decides on the join. */
export function RoomCard({ room, highlighted, busy, onJoin, onCopy }: Props) {
  const name = displayRoomName(room.name)
  const host = room.hostName.trim()

  return (
    <article
      id={roomCardId(room.code)}
      aria-label={name}
      className={`glass flex h-full flex-col gap-4 rounded-2xl p-5 transition-colors duration-200 hover:border-neon ${highlighted ? 'border-2 border-neon bg-neon/10 shadow-[0_0_32px_-10px_var(--color-neon)]' : ''}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          {highlighted && (
            <span className="text-xs font-semibold tracking-[0.2em] text-neon uppercase">Your invite</span>
          )}
          <h3 className="text-lg font-semibold break-words text-white">{name}</h3>
          {host && <p className="text-sm text-muted">Hosted by {host}</p>}
        </div>
        <StatusChip room={room} />
      </div>

      <SeatBar players={room.players} maxPlayers={room.maxPlayers} />

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-muted/20 pt-4">
        <p className="font-mono text-3xl font-bold tracking-[0.3em] text-white tabular-nums">
          <span className="sr-only">Room code </span>
          {room.code}
        </p>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            className="px-4 text-sm"
            aria-label={`Copy code ${room.code} for ${name}`}
            onClick={() => onCopy(room.code)}
          >
            Copy
          </Button>
          <Button
            variant={highlighted ? 'primary' : 'ghost'}
            className="px-5 text-sm"
            aria-label={`Join ${name}`}
            disabled={busy}
            onClick={() => onJoin(room.code)}
          >
            Join
          </Button>
        </div>
      </div>
    </article>
  )
}

const chipClass: Record<RoomStatus['kind'], string> = {
  waiting: 'border-muted/40 text-muted',
  starting: 'border-neon/60 bg-neon/10 text-neon',
  full: 'border-pop text-pop-text',
}

function Chip({ status }: { status: RoomStatus }) {
  return (
    <span
      className={`inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap tabular-nums ${chipClass[status.kind]}`}
    >
      {status.kind === 'starting' && (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-neon motion-safe:animate-pulse" />
      )}
      {status.label}
    </span>
  )
}

/** Static unless a countdown runs; only then it ticks (not a live region, so it is never read out every second). */
function StatusChip({ room }: { room: RoomSummary }) {
  if (room.startsAt === null || room.players >= room.maxPlayers) return <Chip status={roomStatus(room, 0)} />
  return <TickingChip room={room} />
}

function TickingChip({ room }: { room: RoomSummary }) {
  const now = useNow(500)
  return <Chip status={roomStatus(room, now)} />
}

function SeatBar({ players, maxPlayers }: { players: number; maxPlayers: number }) {
  const { taken, free } = seatBar(players, maxPlayers)
  return (
    <div className="flex items-center gap-3">
      <div role="img" aria-label={seatLabel(players, maxPlayers)} className="flex flex-1 gap-1">
        {Array.from({ length: taken + free }, (_, i) => (
          <span
            key={i}
            className={`h-2 flex-1 rounded-full ${i < taken ? 'bg-neon shadow-[0_0_6px_var(--color-neon)]' : 'bg-muted/25'}`}
          />
        ))}
      </div>
      <span aria-hidden="true" className="text-sm whitespace-nowrap text-text tabular-nums">
        {taken}/{taken + free}
      </span>
    </div>
  )
}
