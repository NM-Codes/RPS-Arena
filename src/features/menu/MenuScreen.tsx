import { PageShell } from '../../components/ui/PageShell'
import { useGame } from '../../hooks/useGame'
import { useNav } from '../../hooks/useNav'
import { useRoomList } from '../../hooks/useRoomList'
import { roomCountMessage } from '../home/createForm'
import { StatusRegion } from '../home/fields'
import { MenuCard } from './MenuCard'

/**
 * Main lobby outside a room: two large cards (Join, Create) and a quiet "How to play" link. The Create card carries
 * the screen's one yellow element. A notice from the client (e.g. a room that closed, a resume that failed) shows
 * here, because the menu is where the app lands after leaving or losing a room.
 */
export function MenuScreen() {
  const { go } = useNav()
  const { state } = useGame()
  const { rooms, loaded } = useRoomList()
  const connecting = state.connection === 'connecting' && state.roomCode === ''
  const roomHint = loaded && rooms.length > 0 ? roomCountMessage(rooms.length) : ''

  return (
    <PageShell title="Ready to play?" eyebrow="Main menu" width="xl">
      <p className="-mt-4 max-w-xl text-lg text-muted">
        Rock, paper, scissors for up to ten players. Everyone picks in secret, and the smallest crowd scores the most.
      </p>

      <StatusRegion connecting={connecting} notice={state.notice} />

      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        <MenuCard
          variant="join"
          title="Join room"
          description="Join a game that's already open and challenge other players."
          hint={roomHint}
          onSelect={() => go('join')}
        />
        <MenuCard
          variant="create"
          title="Create room"
          description="Start your own room and invite friends with a code."
          onSelect={() => go('create')}
        />
        <MenuCard
          variant="ai"
          title="Play with your own AI"
          description="Create a room, then copy a ready-made prompt into Claude or another AI that can use MCP tools. It joins as a player."
          onSelect={() => go('create')}
          compact
          className="md:col-span-2"
        />
      </div>

      <button
        type="button"
        onClick={() => go('tutorial')}
        className="inline-flex min-h-11 items-center gap-2 self-center rounded-lg px-3 font-medium text-muted underline-offset-4 transition-colors duration-150 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none">
          <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M7.8 7.6a2.3 2.3 0 0 1 4.4.9c0 1.5-2.2 1.9-2.2 3.2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="10" cy="14.4" r="1" fill="currentColor" />
        </svg>
        How to play
      </button>
      <button
        type="button"
        onClick={() => go('rules')}
        className="-mt-6 inline-flex min-h-11 items-center self-center rounded-lg px-3 text-sm font-medium text-muted underline-offset-4 transition-colors duration-150 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
      >
        Full rules and scoring
      </button>
    </PageShell>
  )
}
