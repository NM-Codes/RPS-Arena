import { MIN_PLAYERS } from '../../shared/constants'
import type { PlayerView } from '../../types/game'
import { presenceLabel } from '../../lib/presence'

export type SeatSlot =
  | { kind: 'filled'; key: string; player: PlayerView; index: number }
  | { kind: 'open'; key: string }

/** Exactly `max` slots: every player first (in join order), then open seats. Never more than `max`. */
export function buildSeatSlots(players: readonly PlayerView[], max: number): SeatSlot[] {
  const filled = players.slice(0, max)
  const slots: SeatSlot[] = filled.map((player, index) => ({ kind: 'filled', key: player.id, player, index }))
  // Open keys count open seats from 0, so when someone joins the last open seat is the one that goes away.
  for (let i = 0; i < max - filled.length; i++) slots.push({ kind: 'open', key: `open-${i}` })
  return slots
}

export function seatSummary(filled: number, max: number): string {
  const f = Math.min(filled, max)
  return `${f} of ${max} seats filled · ${max - f} open`
}

/** Link that opens the Join page with the code filled in. */
export function buildInviteUrl(origin: string, code: string): string {
  return `${origin}/?room=${encodeURIComponent(code)}`
}

export function buildShareText(roomName: string, code: string): string {
  const name = roomName.trim()
  return name ? `Join my Rock Paper Scissors room "${name}". Code: ${code}` : `Join my Rock Paper Scissors room. Code: ${code}`
}

/** Header status line while no countdown is running. */
export function idleStatus(seats: number, host: boolean): string {
  if (seats < MIN_PLAYERS) return 'Waiting for players'
  return host ? 'Ready when you are' : 'Waiting for the host to start'
}

/** Seat kind for the "AI" tag: the visible text is "AI", the hidden suffix says which kind (null for humans). */
export function aiMarker(p: Pick<PlayerView, 'isBot' | 'isAgent'>): { srText: string } | null {
  if (p.isAgent) return { srText: ' agent' }
  if (p.isBot) return { srText: ' bot' }
  return null
}

export function presenceText(p: Pick<PlayerView, 'connected' | 'left'>): string | null {
  const label = presenceLabel(p)
  if (label === 'left') return 'Left'
  if (label === 'away') return 'Disconnected'
  return null
}
