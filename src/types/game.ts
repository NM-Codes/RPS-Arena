export const MOVES = ['rock', 'paper', 'scissors'] as const
export type Move = (typeof MOVES)[number]

export type Modifier = { move: Move; value: number }

export type Phase = 'lobby' | 'choosing' | 'reveal' | 'finished'

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting'

export type PlayerView = {
  id: string
  name: string
  isBot: boolean
  isAgent: boolean
  hasLocked: boolean
  total: number
  connected: boolean
  left: boolean
}

export type RoundResult = {
  round: number
  modifier: Modifier
  counts: Record<Move, number>
  moves: Record<string, Move | null>
  points: Record<string, number>
}

export type RevealPause = { byId: string; leftMs: number; resumesAt: number }

export type GameState = {
  roomCode: string
  roomName: string
  /** Server epoch ms when the lobby countdown ends; null when none runs. */
  lobbyStartsAt: number | null
  phase: Phase
  round: number
  totalRounds: number
  modifier: Modifier | null
  endsAt: number | null
  /** Server epoch ms (client: local clock) when the reveal ends and the next round opens; null outside a reveal. */
  revealUntil: number | null
  /** While a player holds the reveal: who, the time that was left, and when it resumes by itself (client: local clock). */
  revealPause: RevealPause | null
  players: PlayerView[]
  youId: string
  hostId: string
  connection: ConnectionStatus
  notice: string
  /** Locked move only; null before lock-in. */
  myMove: Move | null
  history: RoundResult[]
  lastResult: RoundResult | null
  /** Empty until phase === 'finished'. */
  winnerIds: string[]
}

/** What the server sends; the client adds `connection` and `notice`. */
export type GameView = Omit<GameState, 'connection' | 'notice'>

export type RoomSummary = {
  code: string
  name: string
  players: number
  maxPlayers: number
  /** Name of the host seat ('' if none). */
  hostName: string
  /** End of the lobby countdown (server epoch ms); null while waiting for a 2nd player. */
  startsAt: number | null
}
