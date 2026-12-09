import type { GameState, Move } from '../types/game'

export type ClientResult = { ok: true } | { ok: false; error: string }

/**
 * Contract between the UI and a game backend. Implemented today by the
 * in-memory MockGameClient and later by a WebSocket client.
 */
export interface GameClient {
  createRoom(name: string): Promise<ClientResult>
  joinRoom(code: string, name: string): Promise<ClientResult>
  startGame(): Promise<ClientResult>
  addBot(): Promise<ClientResult>
  removeBot(playerId: string): Promise<ClientResult>
  submitMove(move: Move): Promise<ClientResult>
  continueToNextRound(): void
  playAgain(): void
  /** Leaves the current room and returns to the empty state. */
  leave(): void
  /** Returns the same reference until the state changes. */
  getState(): GameState
  subscribe(listener: () => void): () => void
}
