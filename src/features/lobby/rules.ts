import { BOT_NAMES, MAX_PLAYERS, MIN_PLAYERS } from '../../shared/constants'
import type { GameState } from '../../types/game'

export function isHost(state: Pick<GameState, 'hostId' | 'youId'>): boolean {
  return state.hostId !== '' && state.hostId === state.youId
}

/** Bots count toward the minimum. */
export function canStart(players: unknown[]): boolean {
  return players.length >= MIN_PLAYERS
}

/** Room not full and the built-in bot names are not used up. */
export function canAddBot(players: { isBot: boolean }[]): boolean {
  return players.length < MAX_PLAYERS && players.filter((p) => p.isBot).length < BOT_NAMES.length
}
