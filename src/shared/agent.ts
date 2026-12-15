// Pure helpers for the MCP agent interface. No Cloudflare imports, so they run under plain Vitest.
import { ROUND_MS } from './constants'
import { TOTAL_ROUNDS } from './modifiers'
import type { GameView, Modifier, Move, Phase } from '../types/game'

const SEAT_PATTERN = /^([A-Z0-9]{4})\.([A-Za-z0-9-]{36})\.([0-9a-f]{64})$/

/** One opaque string that carries room code, player id and token; the agent keeps it and passes it to every tool. */
export function encodeSeat(code: string, playerId: string, token: string): string {
  return `${code}.${playerId}.${token}`
}

/** Strict parse of a seat handle; null for anything that is not exactly code.id.token. */
export function parseSeat(handle: unknown): { code: string; playerId: string; token: string } | null {
  if (typeof handle !== 'string' || handle.length > 200) return null
  const match = SEAT_PATTERN.exec(handle)
  return match ? { code: match[1], playerId: match[2], token: match[3] } : null
}

export type AgentPlayerKind = 'human' | 'bot' | 'agent'

/** What an agent sees. Players are identified by name only: no ids of others, no tokens, no unrevealed moves. */
export type AgentState = {
  roomCode: string
  roomName: string
  phase: Phase
  round: number
  totalRounds: number
  modifier: Modifier | null
  /** Whole seconds left on the round timer, from the server clock; null when no timer runs. */
  secondsLeft: number | null
  you: { name: string; total: number; lockedMove: Move | null }
  players: { name: string; kind: AgentPlayerKind; total: number; hasLocked: boolean; connected: boolean }[]
  /** Finished rounds; moves and points are keyed by player name, a null move means no move. */
  history: { round: number; modifier: Modifier; moves: Record<string, Move | null>; points: Record<string, number> }[]
  /** Names of the winners; empty until the game is finished. */
  winners: string[]
}

export type AgentResult = { ok: true; view: GameView; serverNow: number } | { ok: false; error: string }

function kindOf(p: { isBot: boolean; isAgent: boolean }): AgentPlayerKind {
  return p.isBot ? 'bot' : p.isAgent ? 'agent' : 'human'
}

/** Compact, name-based projection of the view the engine already limits to what this player may see. */
export function toAgentState(view: GameView, serverNow: number): AgentState {
  const names = new Map(view.players.map((p) => [p.id, p.name]))
  const nameOf = (id: string) => names.get(id) ?? 'unknown'
  const byName = <T>(record: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(record).map(([id, value]) => [nameOf(id), value]))
  const me = view.players.find((p) => p.id === view.youId)
  return {
    roomCode: view.roomCode,
    roomName: view.roomName,
    phase: view.phase,
    round: view.round,
    totalRounds: view.totalRounds,
    modifier: view.modifier,
    secondsLeft: view.endsAt === null ? null : Math.max(0, Math.ceil((view.endsAt - serverNow) / 1000)),
    you: { name: me?.name ?? '', total: me?.total ?? 0, lockedMove: view.myMove },
    players: view.players.map((p) => ({ name: p.name, kind: kindOf(p), total: p.total, hasLocked: p.hasLocked, connected: p.connected })),
    history: view.history.map((r) => ({ round: r.round, modifier: r.modifier, moves: byName(r.moves), points: byName(r.points) })),
    winners: view.winnerIds.map(nameOf),
  }
}

/** True when the agent can do something now: pick a move this round, or the game is over. */
export function isActionable(view: GameView): boolean {
  return view.phase === 'finished' || (view.phase === 'choosing' && view.myMove === null)
}

export const RULES_TEXT = [
  'Rock Paper Scissors Arena: rock beats scissors, scissors beats paper, paper beats rock.',
  'Everyone picks at once. Your score for a round is b / n, where n = players who picked the same move as you',
  'and b = players who picked the move yours beats. One move also carries a modifier, +0.5 or -0.5, added if you picked it.',
  'So the minority wins: a move few others pick scores more.',
  `The game has ${TOTAL_ROUNDS} rounds, ${ROUND_MS / 1000} s per round. No move in time means 0 points that round.`,
  'Tools: join_game joins or creates a room and returns your seat handle; get_state shows the game;',
  'submit_move locks rock, paper or scissors; wait_for_next_round blocks until you can act (or the game ends).',
  'Keep your seat handle (write it to a file): every tool needs it and a lost handle cannot be recovered.',
].join('\n')
