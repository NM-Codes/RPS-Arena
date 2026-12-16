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

/** Index of the Remove button to focus after one at `removedIndex` went away; null when none are left. */
export function nextRemoveIndex(remaining: number, removedIndex: number): number | null {
  if (remaining <= 0) return null
  return Math.min(removedIndex, remaining - 1)
}

/** The player present in `players` but not in `prevIds` (the one just added), if any. */
export function addedPlayer<P extends { id: string }>(prevIds: ReadonlySet<string>, players: P[]): P | undefined {
  return players.find((p) => !prevIds.has(p.id))
}

/** An outside AI agent takes a normal seat, so it needs a free one. (Bot names do not matter here.) */
export function canAddAgent(players: unknown[]): boolean {
  return players.length < MAX_PLAYERS
}

/** The AI agent present in `players` but not in `prevIds` (one that joined since), if any. */
export function addedAgent<P extends { id: string; isAgent: boolean }>(
  prevIds: ReadonlySet<string>,
  players: P[],
): P | undefined {
  return players.find((p) => p.isAgent && !prevIds.has(p.id))
}
