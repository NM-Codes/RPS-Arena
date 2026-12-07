import type { GameState, Move } from '../types/game'

export type ClientResult = { ok: true } | { ok: false; error: string }

/**
 * Contract between the UI and a game backend. Implemented today by the
 * in-memory MockGameClient and later by a WebSocket client.
 */
export interface GameClient {
  createRoom(name: string, botCount?: number): ClientResult
  joinRoom(code: string, name: string): ClientResult
  startGame(): ClientResult
  submitMove(move: Move): ClientResult
  continueToNextRound(): void
  playAgain(): void
  /** Returns the same reference until the state changes. */
  getState(): GameState
  subscribe(listener: () => void): () => void
}
