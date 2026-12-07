export const MOVES = ['rock', 'paper', 'scissors'] as const
export type Move = (typeof MOVES)[number]

export type Modifier = { move: Move; value: number }

export type Phase = 'lobby' | 'choosing' | 'reveal' | 'finished'

export type PlayerView = {
  id: string
  name: string
  isBot: boolean
  hasLocked: boolean
  total: number
}

export type RoundResult = {
  round: number
  modifier: Modifier
  counts: Record<Move, number>
  moves: Record<string, Move | null>
  points: Record<string, number>
}

export type GameState = {
  roomCode: string
  phase: Phase
  round: number
  totalRounds: number
  modifier: Modifier | null
  endsAt: number | null
  players: PlayerView[]
  youId: string
  /** Locked move only; null before lock-in. */
  myMove: Move | null
  history: RoundResult[]
  lastResult: RoundResult | null
  /** Empty until phase === 'finished'. */
  winnerIds: string[]
}
