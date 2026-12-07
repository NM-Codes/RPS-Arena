import type { PlayerView } from '../../types/game'
import { formatPoints } from '../game/moves'

/** Same tolerance as the mock's tie rule, so display ranks agree with winnerIds. */
const EPSILON = 1e-9

export type RankedPlayer = { player: PlayerView; rank: number }

/** Highest total first; players within EPSILON share a rank (1, 1, 3). Stable for ties. */
export function rankStandings(players: PlayerView[]): RankedPlayer[] {
  const sorted = [...players].sort((a, b) => b.total - a.total)
  const ranked: RankedPlayer[] = []
  sorted.forEach((player, index) => {
    const prev = ranked[index - 1]
    const tied = prev !== undefined && Math.abs(prev.player.total - player.total) <= EPSILON
    ranked.push({ player, rank: tied ? prev.rank : index + 1 })
  })
  return ranked
}

export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'
  return `${n}${suffix}`
}

/** formatPoints with a real minus sign instead of a hyphen. */
export function displayPoints(value: number): string {
  return formatPoints(value).replace('-', '−')
}

/** Headline from winnerIds (never recomputed from totals). */
export function resultsHeadline(players: PlayerView[], winnerIds: string[], youId: string): string {
  if (winnerIds.length === 0) return 'Game over'
  if (winnerIds.length > 1) return winnerIds.includes(youId) ? 'You win (shared)' : 'Shared win'
  if (winnerIds[0] === youId) return 'You win'
  const winner = players.find((p) => p.id === winnerIds[0])
  return winner ? `${winner.name} wins` : 'Game over'
}

export function resultsAnnouncement(players: PlayerView[], youId: string): string {
  const mine = rankStandings(players).find((r) => r.player.id === youId)
  if (!mine) return ''
  return `You finished ${ordinal(mine.rank)} of ${players.length} with ${displayPoints(mine.player.total)} points.`
}
