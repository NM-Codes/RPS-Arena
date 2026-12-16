import type { GameState, Move } from '../types/game'

export type ClientResult = { ok: true } | { ok: false; error: string }

/**
 * Contract between the UI and a game backend. Implemented today by the
 * in-memory MockGameClient and later by a WebSocket client.
 */
export interface GameClient {
  /** `roomName` may be empty: the server then uses the default "{Name}'s room". */
  createRoom(name: string, roomName: string): Promise<ClientResult>
  joinRoom(code: string, name: string): Promise<ClientResult>
  startGame(): Promise<ClientResult>
  addBot(): Promise<ClientResult>
  removeBot(playerId: string): Promise<ClientResult>
  submitMove(move: Move): Promise<ClientResult>
  continueToNextRound(): void
  /** Holds the reveal countdown for everyone (any player); it resumes by itself after a while. */
  pauseReveal(): void
  resumeReveal(): void
  playAgain(): void
  /** Leaves the current room and returns to the empty state. */
  leave(): void
  /** Returns the same reference until the state changes. */
  getState(): GameState
  subscribe(listener: () => void): () => void
}

export const CONNECTION_ERROR = 'Connection problem, try again'

/**
 * Awaits a client call and turns a rejection (e.g. a closed socket) into an
 * error result, so screens never get stuck in a pending state.
 */
export async function settle(call: () => Promise<ClientResult>): Promise<ClientResult> {
  try {
    return await call()
  } catch {
    return { ok: false, error: CONNECTION_ERROR }
  }
}
