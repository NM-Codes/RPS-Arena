import { MOVES } from '../types/game'
import type { GameView, Move, RoomSummary } from '../types/game'

export type ClientMessage = { reqId: number } & (
  | { type: 'join'; name: string }
  | { type: 'resume'; playerId: string; token: string }
  | { type: 'start' }
  | { type: 'addBot' }
  | { type: 'removeBot'; playerId: string }
  | { type: 'submitMove'; move: Move }
  | { type: 'next' }
  | { type: 'pauseReveal' }
  | { type: 'resumeReveal' }
  | { type: 'playAgain' }
  | { type: 'leave' }
  /** No-op that makes the room apply any overdue timer (the alarm can arrive late). */
  | { type: 'sync' }
)

export type ServerMessage =
  | { type: 'joined'; playerId: string; token: string }
  | { type: 'state'; state: GameView; serverNow: number }
  | { type: 'ack'; reqId: number; error?: string }
  /** Fatal; the server closes the socket right after. */
  | { type: 'error'; message: string }

/** Sent by /ws/rooms on connect and after every change of the open-room list (newest first). */
export type DirectoryMessage = { type: 'rooms'; rooms: RoomSummary[] }

const MAX_RAW_LENGTH = 1024

function isMove(value: unknown): value is Move {
  return typeof value === 'string' && (MOVES as readonly string[]).includes(value)
}

/** Validates an incoming frame (raw JSON string or parsed value). Never throws. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  try {
    let value = raw
    if (typeof raw === 'string') {
      if (raw.length > MAX_RAW_LENGTH) return null
      value = JSON.parse(raw)
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const m = value as Record<string, unknown>
    const reqId = m.reqId
    if (typeof reqId !== 'number' || !Number.isInteger(reqId)) return null

    switch (m.type) {
      case 'join':
        return typeof m.name === 'string' ? { reqId, type: 'join', name: m.name } : null
      case 'resume':
        return typeof m.playerId === 'string' && typeof m.token === 'string'
          ? { reqId, type: 'resume', playerId: m.playerId, token: m.token }
          : null
      case 'removeBot':
        return typeof m.playerId === 'string'
          ? { reqId, type: 'removeBot', playerId: m.playerId }
          : null
      case 'submitMove':
        return isMove(m.move) ? { reqId, type: 'submitMove', move: m.move } : null
      case 'start':
      case 'addBot':
      case 'next':
      case 'pauseReveal':
      case 'resumeReveal':
      case 'playAgain':
      case 'leave':
      case 'sync':
        return { reqId, type: m.type }
      default:
        return null
    }
  } catch {
    return null
  }
}
